import { getAccountDay } from './dates'

/** The quick options of the "By when" step. `none` saves the goal with no deadline. */
export type GoalDeadlineChoice = 'none' | 'monthEnd' | 'yearEnd'

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** The last day of the month that holds `now` in the account time zone, as `YYYY-MM-DD`. */
export function resolveMonthEndDeadline(now: Date, timeZone: string | null | undefined): string {
  const [year, month] = getAccountDay(now, timeZone).split('-').map(Number) as [number, number]
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDayOfMonth(year, month)).padStart(2, '0')}`
}

/** The last day of the year that holds `now` in the account time zone, as `YYYY-MM-DD`. */
export function resolveYearEndDeadline(now: Date, timeZone: string | null | undefined): string {
  return `${getAccountDay(now, timeZone).slice(0, 4)}-12-31`
}

/** The deadline a quick option saves, or an empty string for no deadline. */
export function resolveGoalDeadlineChoice(choice: GoalDeadlineChoice, now: Date, timeZone: string | null | undefined): string {
  if (choice === 'monthEnd') return resolveMonthEndDeadline(now, timeZone)
  if (choice === 'yearEnd') return resolveYearEndDeadline(now, timeZone)
  return ''
}

/** The quick deadline options of the goal flow, in order, with the label key of each. */
export const GOAL_DEADLINE_CHOICES: readonly { choice: GoalDeadlineChoice; label: string }[] = [
  { choice: 'none', label: 'goals.flow.deadline.none' },
  { choice: 'monthEnd', label: 'goals.flow.deadline.monthEnd' },
  { choice: 'yearEnd', label: 'goals.flow.deadline.yearEnd' },
]

/**
 * The quick option that shows as chosen for a deadline, or null when none saves it. In December the end of the month and the end of the year are one day,
 * so the option that the person picked wins over the first option with that day.
 */
export function chosenGoalDeadlineChoice(deadline: string, picked: GoalDeadlineChoice | null, valueOf: (choice: GoalDeadlineChoice) => string | null): GoalDeadlineChoice | null {
  if (picked !== null && valueOf(picked) === deadline) return picked
  return GOAL_DEADLINE_CHOICES.find(({ choice }) => valueOf(choice) === deadline)?.choice ?? null
}
