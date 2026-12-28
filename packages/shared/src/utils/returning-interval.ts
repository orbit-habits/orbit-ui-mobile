import { formatAPIDateInTimeZone, nowDate } from './dates'
import { getDayOffset } from './today-date'
import { isHabitDoneForRange } from './habit-visibility'
import type { NormalizedHabit } from '../types/habit'

export type ReturningInterval = { kind: 'elapsed'; days: number } | { kind: 'bounded' }

/** The one definition of a gap: the days from the last completion to `today`, from 3 days up. Hoje and Progresso read it. */
export function getReturningIntervalBetween(lastCompletionDate: string, today: string): ReturningInterval | null {
  const days = -getDayOffset(lastCompletionDate, today)
  if (days < 3) return null
  if (days > 30) return { kind: 'bounded' }
  return { kind: 'elapsed', days }
}

export function getReturningInterval(
  lastCompletionDate: string | null | undefined,
  timeZone: string | null | undefined,
  now: Date = nowDate(),
): ReturningInterval | null {
  if (!lastCompletionDate) return null
  return getReturningIntervalBetween(lastCompletionDate, formatAPIDateInTimeZone(now, timeZone))
}

/** The gap that the page of a return shows. A person who answered that page sees it again only after 3 more days. */
export function getOpenReturn(
  person: Readonly<{ lastCompletionDate?: string | null; timeZone?: string | null }> | null | undefined,
  answeredOn: string,
  now: Date = nowDate(),
): ReturningInterval | null {
  if (answeredOn && !getReturningInterval(answeredOn, person?.timeZone, now)) return null
  return getReturningInterval(person?.lastCompletionDate, person?.timeZone, now)
}

export interface ReturnBacklog { lateTasks: number; stoppedHabits: number }

const MIN_BACKLOG_TO_REORGANIZE = 3

/** What stayed behind while a person on Pro was away, when it is enough for a plan and Orbit can make one now. */
export function getReturnBacklog(
  habits: Iterable<Pick<NormalizedHabit, 'frequencyUnit' | 'isBadHabit' | 'isOverdue' | 'isCompleted' | 'isLoggedInRange' | 'instances'>>,
  { hasProAccess, resting }: Readonly<{ hasProAccess: boolean; resting: boolean }>,
): ReturnBacklog | null {
  if (!hasProAccess || resting) return null
  const open = [...habits].filter((habit) => !habit.isBadHabit && !isHabitDoneForRange(habit))
  const lateTasks = open.filter((habit) => habit.frequencyUnit === null && habit.isOverdue).length
  const stoppedHabits = open.filter((habit) => habit.frequencyUnit !== null && habit.instances.some((day) => day.status === 'Overdue')).length
  return lateTasks + stoppedHabits >= MIN_BACKLOG_TO_REORGANIZE ? { lateTasks, stoppedHabits } : null
}
