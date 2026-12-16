'use client'

import { useMemo } from 'react'
import {
  createHabitVisibilityHelpers,
  type HabitVisibilityHelpers,
  type HabitVisibilityOptions,
} from '@orbit/shared/utils/habit-visibility'
export type {
  HabitVisibilityHelpers,
  HabitVisibilityOptions,
} from '@orbit/shared/utils/habit-visibility'

export function useHabitVisibility({
  habitsById,
  childrenByParent,
  selectedDate,
  searchQuery,
  showCompleted,
  recentlyCompletedIds,
}: HabitVisibilityOptions): HabitVisibilityHelpers {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  return useMemo(
    () =>
      createHabitVisibilityHelpers({
        habitsById,
        childrenByParent,
        selectedDate,
        searchQuery,
        showCompleted,
        recentlyCompletedIds,
      }),
    [
      habitsById,
      childrenByParent,
      selectedDate,
      searchQuery,
      showCompleted,
      recentlyCompletedIds,
    ],
  )
}
