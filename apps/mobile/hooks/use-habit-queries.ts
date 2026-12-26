import { useCallback, useEffect, useMemo, useState } from 'react'
import { createUseDelayedLoading } from '@orbit/shared/hooks'
import { getAccountGeneration } from '@/lib/session-epoch'
import { CancelledError, hashKey, keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { habitListQueryOptions, adjacentHabitDayFilters, dropStaleHabitDeletion, isCachedHabitDeleted, habitKeys, pickQueryFields, readHabitPage, waitForHabitListWrites, QUERY_STALE_TIMES, type HabitListOptions } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import {
  buildHabitQueryString,
  buildUrlWithQuery,
  normalizeHabitQueryData,
  createHabitQueryNormalizer,
  EMPTY_CHILDREN_BY_PARENT,
  EMPTY_HABITS_BY_ID,
  EMPTY_NORMALIZED_HABITS,
  sortNormalizedHabits,
  type NormalizedHabitQueryData,
} from '@orbit/shared/utils'
import type {
  HabitsFilter,
  HabitScheduleItem,
  NormalizedHabit,
  PaginatedResponse,
} from '@orbit/shared/types/habit'
import {
  habitDetailSchema,
  habitMetricsSchema,
} from '@orbit/shared/types/habit'
import { habitLogSchema } from '@orbit/shared/types/calendar'
import { apiClient } from '@/lib/api-client'
import { useAuthStore } from '@/stores/auth-store'

const useDelayedLoading = createUseDelayedLoading({ useState, useEffect })
const habitListAdapters = {
  getAccountGeneration,
  readPage: async (filters: HabitsFilter) => readHabitPage(await apiClient<unknown>(
    buildUrlWithQuery(API.habits.list, buildHabitQueryString(filters)),
  )),
}

interface HabitReaderOptions extends HabitListOptions {
  closed?: boolean
}

const CLOSED_LIST: NormalizedHabitQueryData = { habitsById: EMPTY_HABITS_BY_ID, childrenByParent: EMPTY_CHILDREN_BY_PARENT, topLevelHabits: EMPTY_NORMALIZED_HABITS, totalCount: 0, totalPages: 1, currentPage: 1 }
const selectClosedList = () => CLOSED_LIST

/** The habits of one list. A `closed` reader belongs to a form that nobody sees: it asks for nothing, builds no habit and does not draw again when the list changes. */
export function useHabits(filters: HabitsFilter, { closed = false, ...options }: HabitReaderOptions = {}) {
  const selectNormalizedHabits = useMemo<(items: HabitScheduleItem[]) => NormalizedHabitQueryData>(() => createHabitQueryNormalizer(), [])
  const queryClient = useQueryClient()
  const scheduleDate = filters.dateFrom || filters.isGeneral ? undefined : options.scheduleDate
  const queryOptions = { ...options, scheduleDate }
  const query = useQuery({
    ...habitListQueryOptions(filters, queryOptions, queryClient, habitListAdapters),
    enabled: closed ? false : options.enabled,
    select: closed ? selectClosedList : selectNormalizedHabits,
    /** https://tanstack.com/query/v5/docs/framework/react/guides/render-optimizations#tracked-properties */
    notifyOnChangeProps: closed ? [] : undefined,
    /** https://tanstack.com/query/v5/docs/framework/react/guides/paginated-queries#better-paginated-queries-with-placeholderdata: the list keeps its rows while the request of a typed filter runs. */
    placeholderData: filters.search ? keepPreviousData : undefined,
    refetchOnReconnect: true,
  })
  const showLoading = useDelayedLoading(query.isLoading, hashKey(habitKeys.list(filters)))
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
      const data = query.data
      if (!data) return []
      const ids = data.childrenByParent.get(parentId) ?? []
      return ids
        .map((id) => data.habitsById.get(id))
        .filter((habit): habit is NormalizedHabit => habit !== undefined)
        .sort(sortNormalizedHabits)
    },
    [query.data],
  )

  const { refetch: refetchQuery } = query
  const refetch = useCallback<typeof refetchQuery>(async (refetchOptions) => {
    await waitForHabitListWrites(queryClient)
    return refetchQuery({ cancelRefetch: false, ...refetchOptions })
  }, [queryClient, refetchQuery])

  return pickQueryFields(query, ['data', 'dataUpdatedAt', 'error', 'errorUpdateCount', 'isError', 'isFetching', 'isLoading', 'isPending', 'isRefetchError', 'isSuccess'], {
    refetch,
    showLoading,
    getChildren,
  })
}

/** The detail read of one habit. The retry drops a stale deleted marker of that habit first: an edit opens for a habit the list shows, the marker disables the read, and a silent cancel would leave a forced read in flight forever. */
export function useHabitDetail(id: string | null) {
  'use no memo' // WHY: React Compiler would cache the deleted check, so a restored habit would stay disabled. https://react.dev/reference/react-compiler/directives/use-no-memo
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: habitKeys.detail(id ?? ''),
    queryFn: async ({ signal }) => {
      if (id && isCachedHabitDeleted(queryClient, id)) throw new CancelledError({ silent: true })
      return habitDetailSchema.parse(await apiClient<unknown>(API.habits.get(id ?? ''), { signal }))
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
      return habitMetricsSchema.parse(await apiClient<unknown>(API.habits.metrics(id ?? ''), { signal }))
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
      return habitLogSchema.array().parse(await apiClient<unknown>(`${API.habits.get(id ?? '')}/logs`, { signal }))
    },
    enabled: !!id && !isCachedHabitDeleted(queryClient, id),
    staleTime: QUERY_STALE_TIMES.habits,
  })
}

function useHabitCountQuery() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return useQuery({
    queryKey: habitKeys.count(),
    queryFn: async () => {
      const data = await apiClient<{ count: number }>(API.habits.count)
      return data.count
    },
    enabled: isAuthenticated,
    staleTime: QUERY_STALE_TIMES.habits,
  })
}

/** Total habit count plus whether the count query has settled, for gating first-run decisions. */
export function useHabitCountLoaded(): { count: number; isLoaded: boolean; isPending: boolean } {
  const query = useHabitCountQuery()
  return { count: query.data ?? 0, isLoaded: query.isSuccess, isPending: query.isPending && query.errorUpdateCount === 0 }
}

export function useSearchHabits(filters: HabitsFilter) {
  'use no memo' // WHY: React Compiler would cache the query select, so it would not run again on a new day. https://react.dev/reference/react-compiler/directives/use-no-memo
  return useQuery({
    queryKey: habitKeys.search(filters as Record<string, unknown>),
    queryFn: () => apiClient<PaginatedResponse<HabitScheduleItem>>(
      buildUrlWithQuery(API.habits.list, buildHabitQueryString(filters)),
    ),
    select: (response): NormalizedHabitQueryData => normalizeHabitQueryData(response.items, response, 'response'),
    staleTime: QUERY_STALE_TIMES.habits,
  })
}
