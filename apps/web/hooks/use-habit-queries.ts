'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createHabitQueryCore } from '@orbit/shared/hooks'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  habitKeys,
  habitListQueryOptions,
  pickQueryFields,
  QUERY_STALE_TIMES,
  readHabitPage,
  type HabitListOptions,
} from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import {
  buildHabitQueryString,
  buildUrlWithQuery,
  createHabitQueryNormalizer,
  normalizeHabitQueryData,
  type NormalizedHabitQueryData,
} from '@orbit/shared/utils'
import type {
  HabitsFilter,
  HabitScheduleItem,
  PaginatedResponse,
} from '@orbit/shared/types/habit'
import { habitDetailSchema, habitMetricsSchema } from '@orbit/shared/types/habit'
import { habitLogSchema } from '@orbit/shared/types/calendar'
import { fetchJson } from '@/lib/api-fetch'

const habitListAdapters = {
  getAccountGeneration,
  readPage: async (filters: HabitsFilter) => readHabitPage(await fetchJson<unknown>(
    buildUrlWithQuery(API.habits.list, buildHabitQueryString(filters)),
  )),
}

const {
  useHabitListExtras,
  useHabitDetail,
  useHabitMetrics,
  useHabitLogs,
} = createHabitQueryCore({
  useState,
  useEffect,
  useCallback,
  useQueryClient,
  useQuery,
  habitListAdapters,
  fetchDetail: async (id, signal) => habitDetailSchema.parse(await fetchJson<unknown>(API.habits.get(id), undefined, undefined, signal)),
  fetchMetrics: async (id, signal) => habitMetricsSchema.parse(await fetchJson<unknown>(API.habits.metrics(id), undefined, undefined, signal)),
  fetchLogs: async (id, signal) => habitLogSchema.array().parse(await fetchJson<unknown>(`${API.habits.get(id)}/logs`, undefined, undefined, signal)),
})

export { useHabitDetail, useHabitMetrics, useHabitLogs }

export function useHabits(filters: HabitsFilter, initialItems?: HabitScheduleItem[], options: HabitListOptions = {}) {
  const selectNormalizedHabits = useMemo<(items: HabitScheduleItem[]) => NormalizedHabitQueryData>(() => createHabitQueryNormalizer(), [])
  const queryClient = useQueryClient()
  const scheduleDate = filters.dateFrom || filters.isGeneral ? undefined : options.scheduleDate
  const queryOptions = { ...options, scheduleDate }
  const query = useQuery({
    ...habitListQueryOptions(filters, queryOptions, queryClient, habitListAdapters),
    enabled: options.enabled,
    select: selectNormalizedHabits,
    initialData: initialItems,
    initialDataUpdatedAt: options.initialDataUpdatedAt,
    refetchOnReconnect: true,
  })
  const extras = useHabitListExtras(filters, options, queryClient, query)
  return pickQueryFields(query, ['data', 'dataUpdatedAt', 'error', 'errorUpdateCount', 'isError', 'isFetching', 'isLoading', 'isPending', 'isRefetchError', 'isSuccess'], extras)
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

/** Total habit count plus whether the count query has settled, for gating first-run decisions. */
export function useHabitCountLoaded(): { count: number; isLoaded: boolean; isPending: boolean } {
  const query = useHabitCountQuery()
  return { count: query.data ?? 0, isLoaded: query.isSuccess, isPending: query.isPending && query.errorUpdateCount === 0 }
}

function selectSearchHabits(response: PaginatedResponse<HabitScheduleItem>): NormalizedHabitQueryData {
  return normalizeHabitQueryData(response.items, response, 'response')
}

export function useSearchHabits(filters: HabitsFilter) {
  'use no memo' // WHY: React Compiler would cache the query select, so it would not run again on a new day. https://react.dev/reference/react-compiler/directives/use-no-memo
  return useQuery({
    queryKey: habitKeys.search(filters as Record<string, unknown>),
    queryFn: () => fetchJson<PaginatedResponse<HabitScheduleItem>>(
      buildUrlWithQuery(API.habits.list, buildHabitQueryString(filters)),
    ),
    select: selectSearchHabits,
    staleTime: QUERY_STALE_TIMES.habits,
  })
}
