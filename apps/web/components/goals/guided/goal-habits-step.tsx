'use client'

import { useHabits } from '@/hooks/use-habit-queries'

/** The names of the habits linked to the goal: the habit it starts from, or the selected habits. */
export function useGoalHabitNames(selectedIds: string[], fromHabit: { title: string } | undefined): string[] {
  const habits = useHabits({})
  if (fromHabit) return [fromHabit.title]
  return selectedIds.map((id) => habits.data?.habitsById.get(id)?.title).filter((title): title is string => Boolean(title))
}
