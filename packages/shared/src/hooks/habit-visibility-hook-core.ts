import {
  createHabitVisibilityHelpers,
  type HabitVisibilityHelpers,
  type HabitVisibilityOptions,
} from '../utils/habit-visibility'

export function createUseHabitVisibility({
  useMemo,
}: {
  useMemo: <Value>(calculate: () => Value, dependencies: readonly unknown[]) => Value
}) {
  return function useHabitVisibility({
    habitsById,
    childrenByParent,
    selectedDate,
    searchQuery,
    searchMatchesComplete,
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
          searchMatchesComplete,
          showCompleted,
          recentlyCompletedIds,
        }),
      [
        habitsById,
        childrenByParent,
        selectedDate,
        searchQuery,
        searchMatchesComplete,
        showCompleted,
        recentlyCompletedIds,
      ],
    )
  }
}
