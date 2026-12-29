'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { hashKey, useQueryClient } from '@tanstack/react-query'
import { habitKeys } from '@orbit/shared/query'
import { habitViewQueryOptions, habitListQueryFilters, EMPTY_CHILDREN_BY_PARENT, EMPTY_HABITS_BY_ID } from '@orbit/shared/utils'
import { readShowGeneralOnToday } from '@/lib/show-general-on-today-storage'
import type { ActiveView } from '@orbit/shared/stores'
import type { HabitsFilter, NormalizedHabit } from '@orbit/shared/types/habit'
import { useHabits } from '@/hooks/use-habit-queries'
import { useRevalidateRouterSeed } from '@/hooks/use-router-seed'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { useUIStore } from '@/stores/ui-store'
import { buildTodayFilters } from './today-model'
import type { TodayInitialHabits } from './today-initial-data'

function subscribeToShowGeneral() {
  return () => {}
}

function getShowGeneralClientSnapshot() {
  return readShowGeneralOnToday()
}

function getShowGeneralServerSnapshot() {
  return false
}

interface TodayHabitsDataParams {
  activeView: ActiveView
  dateStr: string
  today: string
  isTodayDate: boolean
  initialHabits: TodayInitialHabits | null
}

export interface TodayHabitsData {
  filters: HabitsFilter
  frequencyUnit?: HabitsFilter['frequencyUnit']
  habitsById: Map<string, NormalizedHabit>
  childrenByParent: Map<string, string[]>
  habitsCount: number
  hasFetched: boolean
  isFetching: boolean
  showLoadError: boolean
  refetch: () => void
}

/**
 * Owns Today's habit query and its filter inputs: builds the {@link HabitsFilter}
 * from the active view and filter selections, runs the habits query, and derives
 * the load/refetch flags and day-progress summary. Pure extraction of TodayPage.
 */
export function useTodayHabitsData({
  activeView,
  dateStr,
  today,
  isTodayDate,
  initialHabits,
}: TodayHabitsDataParams): TodayHabitsData {
  const frequencyUnit = useUIStore((state) => state.activeFilters.frequencyUnit)
  const showGeneralOnToday = useSyncExternalStore(
    subscribeToShowGeneral,
    getShowGeneralClientSnapshot,
    getShowGeneralServerSnapshot,
  )

  const filters = useMemo<HabitsFilter>(
    () =>
      buildTodayFilters({
        view: activeView,
        dateStr,
        isTodayDate,
        selectedTagIds: [],
        showGeneralOnToday,
      }),
    [activeView, dateStr, isTodayDate, showGeneralOnToday],
  )

  const queryOptions = habitViewQueryOptions(activeView, today)
  const queryKey = habitKeys.list(habitListQueryFilters(filters, queryOptions.completeDay, queryOptions.scheduleDate))
  const queryClient = useQueryClient()
  const accountGeneration = useAccountGeneration()
  const [renderedAccountGeneration] = useState(accountGeneration)
  const accountHeldInitialHabits =
    accountGeneration === renderedAccountGeneration ? initialHabits : null
  const matchingInitialHabits =
    accountHeldInitialHabits && hashKey(accountHeldInitialHabits.queryKey) === hashKey(queryKey)
      ? accountHeldInitialHabits
      : null
  const initialItems = matchingInitialHabits?.items
  const initialTotalCount = matchingInitialHabits?.totalCount
  useRevalidateRouterSeed(queryKey, matchingInitialHabits !== null)
  const listKeyHash = hashKey(queryKey)
  useEffect(() => {
    const countKey = habitKeys.listTotalCount(filters)
    const listHasOwnRows = (queryClient.getQueryCache().get(listKeyHash)?.state.dataUpdateCount ?? 0) > 0
    if (initialTotalCount !== undefined && !listHasOwnRows && queryClient.getQueryData<number>(countKey) === undefined) {
      queryClient.setQueryData(countKey, initialTotalCount)
    }
  }, [filters, initialTotalCount, listKeyHash, queryClient])
  const habitsQuery = useHabits(filters, initialItems, {
    ...queryOptions,
    initialDataUpdatedAt: matchingInitialHabits?.updatedAt,
  })
  const habitsById = habitsQuery.data?.habitsById ?? EMPTY_HABITS_BY_ID
  const childrenByParent = habitsQuery.data?.childrenByParent ?? EMPTY_CHILDREN_BY_PARENT
  const habitsCount = habitsById.size
  const hasFetched = habitsQuery.dataUpdatedAt > 0
  const showLoadError = habitsQuery.errorUpdateCount > 0 && !hasFetched

  return {
    filters,
    frequencyUnit,
    habitsById,
    childrenByParent,
    habitsCount,
    hasFetched,
    isFetching: habitsQuery.isFetching,
    showLoadError,
    refetch: () => void habitsQuery.refetch(),
  }
}
