'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createUseDelayedLoading, isReconcilingAgentQueries } from '@orbit/shared/hooks'
import { getAccountGeneration } from '@/lib/session-epoch'
import { CancelledError, hashKey, useQuery, useQueryClient } from '@tanstack/react-query'
import { habitListQueryOptions, adjacentHabitDayFilters, savedHabitDayQueryOptions, dropStaleHabitDeletion, isCachedHabitDeleted, habitKeys, pickQueryFields, waitForHabitListWrites, QUERY_STALE_TIMES, type HabitListOptions } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import {
  buildHabitQueryString,
  buildUrlWithQuery,
  normalizeHabitQueryData,
  createHabitQueryNormalizer,
  sortNormalizedHabits,
} from '@orbit/shared/utils'
import type {
  HabitsFilter,
  HabitScheduleItem,
  NormalizedHabit,
  PaginatedResponse,
} from '@orbit/shared/types/habit'
import {
  createPaginatedSchema,
  habitDetailSchema,
  habitFullDetailSchema,
  habitMetricsSchema,
  habitScheduleItemSchema,
} from '@orbit/shared/types/habit'
import { habitLogSchema } from '@orbit/shared/types/calendar'
import { fetchJson } from '@/lib/api-fetch'

export interface NormalizedHabitsData {
  habitsById: Map<string, NormalizedHabit>
  childrenByParent: Map<string, string[]>
  topLevelHabits: NormalizedHabit[]
  totalCount: number
  totalPages: number
  currentPage: number
}

const habitPageSchema = createPaginatedSchema(habitScheduleItemSchema)

export const EMPTY_HABITS_BY_ID: Map<string, NormalizedHabit> = new Map()
export const EMPTY_CHILDREN_BY_PARENT: Map<string, string[]> = new Map()
export const EMPTY_NORMALIZED_HABITS: NormalizedHabit[] = []

const habitReadBehavior = () => ({ handlesError: isReconcilingAgentQueries(), handlesMissing: true })

const useDelayedLoading = createUseDelayedLoading({ useState, useEffect })
const habitListAdapters = {
  getAccountGeneration,
  readPage: async (filters: HabitsFilter) => habitPageSchema.parse(await fetchJson<unknown>(
    buildUrlWithQuery(API.habits.list, buildHabitQueryString(filters)),
  )),
}

export function useHabits(filters: HabitsFilter, initialItems?: HabitScheduleItem[], options: HabitListOptions = {}) {
  const selectNormalizedHabits = useMemo<(items: HabitScheduleItem[]) => NormalizedHabitsData>(() => createHabitQueryNormalizer(), [])
  const queryClient = useQueryClient()
  const scheduleDate = filters.dateFrom || filters.isGeneral ? undefined : options.scheduleDate
  const queryOptions = { ...options, scheduleDate }
  const query = useQuery({
    ...habitListQueryOptions(filters, queryOptions, queryClient, habitListAdapters),
    enabled: options.enabled,
    select: selectNormalizedHabits,
    initialData: initialItems,
    refetchOnReconnect: true,
  })
  const savedDay = useQuery<HabitScheduleItem[], Error, NormalizedHabitsData>({
    ...savedHabitDayQueryOptions(filters, query.data === undefined ? options : {}),
    select: selectNormalizedHabits,
  })
  const isSavedDay = (savedDay.data?.topLevelHabits.length ?? 0) > 0
  const shown = isSavedDay ? savedDay : query
  const showLoading = useDelayedLoading(shown.isLoading, hashKey(habitKeys.list(filters)))
  const { completeDay, prefetchAroundToday, enabled } = options
  const prefetchStamp = prefetchAroundToday && enabled !== false && query.isSuccess && !query.isFetching ? query.dataUpdatedAt : null
  useEffect(() => {
    if (!prefetchAroundToday || prefetchStamp === null) return
    for (const neighbour of adjacentHabitDayFilters(filters, prefetchAroundToday)) {
      void queryClient.prefetchQuery({ ...habitListQueryOptions(neighbour, { completeDay }, queryClient, habitListAdapters), staleTime: 'static' })
    }
  }, [completeDay, filters, prefetchAroundToday, prefetchStamp, queryClient])

  const getChildren = useCallback(
    (parentId: string): NormalizedHabit[] => {
      const data = shown.data
      if (!data) return []
      const ids = data.childrenByParent.get(parentId) ?? []
      return ids
        .map((id) => data.habitsById.get(id))
        .filter((habit): habit is NormalizedHabit => habit !== undefined)
        .sort(sortNormalizedHabits)
    },
    [shown.data],
  )

  const { refetch: refetchQuery } = query
  const refetch = useCallback<typeof refetchQuery>(async (refetchOptions) => {
    await waitForHabitListWrites(queryClient)
    return refetchQuery({ cancelRefetch: false, ...refetchOptions })
  }, [queryClient, refetchQuery])

  return pickQueryFields(query, ['error', 'errorUpdateCount', 'isError', 'isFetching', 'isRefetchError', 'isSuccess'],
    pickQueryFields(shown, ['data', 'dataUpdatedAt', 'isLoading', 'isPending'], { refetch, showLoading, getChildren, isSavedDay }))
}

/** The detail read of one habit. The retry drops a stale deleted marker of that habit first: an edit opens for a habit the list shows, the marker disables the read, and a silent cancel would leave a forced read in flight forever. */
export function useHabitDetail(id: string | null) {
  'use no memo' // WHY: React Compiler would cache the deleted check, so a restored habit would stay disabled. https://react.dev/reference/react-compiler/directives/use-no-memo
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: habitKeys.detail(id ?? ''),
    queryFn: async ({ signal }) => {
      if (id && isCachedHabitDeleted(queryClient, id)) throw new CancelledError({ silent: true })
      return habitDetailSchema.parse(await fetchJson<unknown>(API.habits.get(id ?? ''), undefined, habitReadBehavior(), signal))
    },
    enabled: !!id && !isCachedHabitDeleted(queryClient, id),
    staleTime: QUERY_STALE_TIMES.habits,
  })
  const { refetch } = query
  const retry = useCallback(() => {
    if (id) dropStaleHabitDeletion(queryClient, id)
    return refetch()
  }, [id, queryClient, refetch])
  return pickQueryFields(query, ['data', 'error', 'fetchStatus', 'isError', 'isFetching', 'isLoading', 'isPending', 'isSuccess', 'refetch'], { retry })
}

export function useHabitMetrics(id: string | null) {
  'use no memo' // WHY: React Compiler would cache the deleted check, so a restored habit would stay disabled. https://react.dev/reference/react-compiler/directives/use-no-memo
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: habitKeys.metrics(id ?? ''),
    queryFn: async ({ signal }) => {
      if (id && isCachedHabitDeleted(queryClient, id)) throw new CancelledError({ silent: true })
      return habitMetricsSchema.parse(await fetchJson<unknown>(API.habits.metrics(id ?? ''), undefined, habitReadBehavior(), signal))
    },
    enabled: !!id && !isCachedHabitDeleted(queryClient, id),
    staleTime: QUERY_STALE_TIMES.habits,
  })

  return pickQueryFields(query, ['data', 'error', 'isError', 'isFetching', 'isLoading', 'isSuccess', 'refetch'], {
    weeklyPercentage: query.data?.weeklyCompletionRate ?? 0,
    monthlyPercentage: query.data?.monthlyCompletionRate ?? 0,
  })
}

export function useHabitLogs(id: string | null) {
  'use no memo' // WHY: React Compiler would cache the deleted check, so a restored habit would stay disabled. https://react.dev/reference/react-compiler/directives/use-no-memo
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: habitKeys.logs(id ?? ''),
    queryFn: async ({ signal }) => {
      if (id && isCachedHabitDeleted(queryClient, id)) throw new CancelledError({ silent: true })
      return habitLogSchema.array().parse(await fetchJson<unknown>(`${API.habits.get(id ?? '')}/logs`, undefined, habitReadBehavior(), signal))
    },
    enabled: !!id && !isCachedHabitDeleted(queryClient, id),
    staleTime: QUERY_STALE_TIMES.habits,
  })
}

export function useHabitFullDetail(id: string | null) {
  'use no memo' // WHY: React Compiler would cache the deleted check, so a restored habit would stay disabled. https://react.dev/reference/react-compiler/directives/use-no-memo
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: habitKeys.fullDetail(id ?? ''),
    queryFn: async ({ signal }) => {
      if (id && isCachedHabitDeleted(queryClient, id)) throw new CancelledError({ silent: true })
      return habitFullDetailSchema.parse(await fetchJson<unknown>(API.habits.detail(id ?? ''), undefined, habitReadBehavior(), signal))
    },
    enabled: !!id && !isCachedHabitDeleted(queryClient, id),
    staleTime: QUERY_STALE_TIMES.habits,
  })
}

function useHabitCountQuery() {
  return useQuery({
    queryKey: habitKeys.count(),
    queryFn: async () => {
      const data = await fetchJson<{ count: number }>(API.habits.count)
      return data.count
    },
    staleTime: QUERY_STALE_TIMES.habits,
  })
}

export function useTotalHabitCount(): number {
  return useHabitCountQuery().data ?? 0
}

/** Total habit count plus whether the count query has settled, for gating first-run decisions. */
export function useHabitCountLoaded(): { count: number; isLoaded: boolean; isPending: boolean } {
  const query = useHabitCountQuery()
  return { count: query.data ?? 0, isLoaded: query.isSuccess, isPending: query.isPending && query.errorUpdateCount === 0 }
}

export {
  normalizeHabits,
  sortNormalizedHabits as sortByPosition,
} from '@orbit/shared/utils'

export function useSearchHabits(filters: HabitsFilter) {
  'use no memo' // WHY: React Compiler would cache the query select, so it would not run again on a new day. https://react.dev/reference/react-compiler/directives/use-no-memo
  return useQuery({
    queryKey: habitKeys.search(filters as Record<string, unknown>),
    queryFn: () => fetchJson<PaginatedResponse<HabitScheduleItem>>(
      buildUrlWithQuery(API.habits.list, buildHabitQueryString(filters)),
    ),
    select: (response): NormalizedHabitsData => normalizeHabitQueryData(response.items, response, 'response'),
    staleTime: QUERY_STALE_TIMES.habits,
  })
}
