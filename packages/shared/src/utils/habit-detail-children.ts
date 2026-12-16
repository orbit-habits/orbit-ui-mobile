import type { HabitDetail, HabitDetailChild } from '../types/habit'

function removeDetailChild(
  children: readonly HabitDetailChild[],
  habitId: string,
): HabitDetailChild[] {
  return children.flatMap((child) => child.id === habitId
    ? []
    : [{ ...child, children: removeDetailChild(child.children, habitId) }])
}

export function removeHabitDetailChild(detail: HabitDetail, habitId: string): HabitDetail {
  return { ...detail, children: removeDetailChild(detail.children, habitId) }
}
