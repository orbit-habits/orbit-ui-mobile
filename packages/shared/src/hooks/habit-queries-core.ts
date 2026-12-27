import { CancelledError, hashKey, type QueryClient } from '@tanstack/query-core'
import { waitForHabitListWrites } from '../query/habit-cache'
import { dropStaleHabitDeletion, isCachedHabitDeleted } from '../query/habit-deletion'
import { adjacentHabitDayFilters, habitListQueryOptions, type HabitListOptions } from '../query/habit-list'
import { habitKeys } from '../query/keys'
import { QUERY_STALE_TIMES } from '../query/options'
import { pickQueryFields } from '../query/pick-query-fields'
import type { HabitDetail, HabitMetrics, HabitsFilter, HabitScheduleItem, NormalizedHabit, PaginatedResponse } from '../types/habit'
import { sortNormalizedHabits, type NormalizedHabitQueryData } from '../utils/habit-normalization'
import { createUseDelayedLoading } from './delayed-loading-core'
import type { StateHook } from './state-adapter'

interface HabitListQuerySlice<TRefetch> {
  data: NormalizedHabitQueryData | undefined
  dataUpdatedAt: number
  isLoading: boolean
  isFetching: boolean
  isSuccess: boolean
  refetch: TRefetch
}

interface HabitListAdapters {
  getAccountGeneration: () => number
  readPage: (filters: HabitsFilter) => Promise<PaginatedResponse<HabitScheduleItem>>
}

interface HabitQueryCoreAdapters {
  useState: StateHook
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  habitListAdapters: HabitListAdapters
  fetchDetail: (id: string, signal: AbortSignal) => Promise<HabitDetail>
  fetchMetrics: (id: string, signal: AbortSignal) => Promise<HabitMetrics>
}

export function createHabitQueryCore({
  useState,
  useEffect,
  useCallback,
  habitListAdapters,
  fetchDetail,
  fetchMetrics,
}: HabitQueryCoreAdapters) {
  const useDelayedLoading = createUseDelayedLoading({ useState, useEffect })

  function useHabitListExtras<TRefetch extends (options?: { cancelRefetch?: boolean }) => Promise<unknown>>(
    filters: HabitsFilter,
    options: HabitListOptions,
    queryClient: QueryClient,
    query: HabitListQuerySlice<TRefetch>,
  ) {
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
    const refetch = useCallback(async (refetchOptions?: Parameters<TRefetch>[0]) => {
      await waitForHabitListWrites(queryClient)
      return refetchQuery({ cancelRefetch: false, ...refetchOptions })
    }, [queryClient, refetchQuery]) as TRefetch

    return { showLoading, getChildren, refetch }
  }

  function habitDetailQueryOptions(queryClient: QueryClient, id: string | null) {
    return {
      queryKey: habitKeys.detail(id ?? ''),
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        if (id && isCachedHabitDeleted(queryClient, id)) throw new CancelledError({ silent: true })
        return fetchDetail(id ?? '', signal)
      },
      enabled: !!id && !isCachedHabitDeleted(queryClient, id),
      staleTime: QUERY_STALE_TIMES.habits,
    }
  }

  function habitMetricsQueryOptions(queryClient: QueryClient, id: string | null) {
    return {
      queryKey: habitKeys.metrics(id ?? ''),
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        if (id && isCachedHabitDeleted(queryClient, id)) throw new CancelledError({ silent: true })
        return fetchMetrics(id ?? '', signal)
      },
      enabled: !!id && !isCachedHabitDeleted(queryClient, id),
      staleTime: QUERY_STALE_TIMES.habits,
    }
  }

  function useHabitDetailResult<
    TRefetch extends (...args: never[]) => Promise<unknown>,
    TQuery extends {
      data: HabitDetail | undefined
      error: Error | null
      fetchStatus: 'fetching' | 'paused' | 'idle'
      isError: boolean
      isFetching: boolean
      isLoading: boolean
      isPending: boolean
      isSuccess: boolean
      refetch: TRefetch
    },
  >(queryClient: QueryClient, id: string | null, query: TQuery) {
    const { refetch } = query
    const retry = useCallback(() => {
      if (id) dropStaleHabitDeletion(queryClient, id)
      return refetch()
    }, [id, queryClient, refetch])
    return pickQueryFields(query, ['data', 'error', 'fetchStatus', 'isError', 'isFetching', 'isLoading', 'isPending', 'isSuccess', 'refetch'], { retry })
  }

  return {
    useHabitListExtras,
    habitDetailQueryOptions,
    habitMetricsQueryOptions,
    useHabitDetailResult,
  }
}
