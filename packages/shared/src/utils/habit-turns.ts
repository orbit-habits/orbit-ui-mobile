import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  getDaysInMonth,
  isLeapYear,
  max,
  min,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import type { HabitLog } from '../types/calendar'
import { formatAPIDate, parseAPIDate } from './dates'
import { matchesHabitMonthDays } from './month-days'

export interface HabitScheduleSource {
  createdAtUtc: string
  days: string[]
  dueDate: string
  endDate: string | null
  frequencyQuantity: number | null
  frequencyUnit: string | null
  intervalWeeks?: number | null
  monthDays?: number[] | null
  flexibleTarget?: number | null
  isBadHabit: boolean
  isGeneral: boolean
  isFlexible: boolean
  scheduledStartDate?: string | null
  movedOccurrenceDate?: string | null
  setAsideDates?: readonly string[] | null
}

export type HabitTurnState = 'done' | 'missed' | 'open'

export interface HabitTurn { start: string; end: string; state: HabitTurnState }

/** What one turn is called: a day, a chosen day, a calendar week, month or year, or a block of several of them. */
export type HabitTurnUnit = 'day' | 'scheduledDay' | 'week' | 'month' | 'year' | 'dayBlock' | 'weekBlock' | 'monthBlock' | 'yearBlock'

type TurnLog = Pick<HabitLog, 'date' | 'value'>
type Period = readonly [start: Date, end: Date]

export const HABIT_DETAIL_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const DAYS_IN_WEEK = 7
const MONTHS_IN_YEAR = 12
const LONGEST_WALK = 1100

function trueModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor
}

function monthNumber(date: Date): number {
  return date.getFullYear() * MONTHS_IN_YEAR + date.getMonth()
}

function leastCommonMultiple(first: number, second: number): number {
  let [a, b] = [first, second]
  while (b !== 0) [a, b] = [b, a % b]
  return first / a * second
}

function patternAnchor(source: HabitScheduleSource): Date {
  return parseAPIDate(source.scheduledStartDate ?? source.dueDate)
}

function isActiveIntervalWeek(source: HabitScheduleSource, date: Date, weekStartsOn: 0 | 1, anchor = patternAnchor(source)): boolean {
  const intervalWeeks = source.intervalWeeks ?? 1
  if (intervalWeeks === 1) return true
  const days = differenceInCalendarDays(startOfWeek(date, { weekStartsOn }), startOfWeek(anchor, { weekStartsOn }))
  return trueModulo(Math.round(days / DAYS_IN_WEEK), intervalWeeks) === 0
}

function matchesMonth(source: HabitScheduleSource, date: Date, anchor: Date, quantity: number): boolean {
  const monthDays = source.monthDays ?? []
  const dayMatches = monthDays.length > 0
    ? matchesHabitMonthDays(monthDays, date)
    : date.getDate() === Math.min(anchor.getDate(), getDaysInMonth(date))
  return dayMatches && trueModulo(monthNumber(date) - monthNumber(anchor), quantity) === 0
}

function matchesYear(date: Date, anchor: Date, quantity: number): boolean {
  if (trueModulo(date.getFullYear() - anchor.getFullYear(), quantity) !== 0) return false
  if (date.getMonth() === anchor.getMonth() && date.getDate() === anchor.getDate()) return true
  return anchor.getMonth() === 1 && anchor.getDate() === 29 &&
    date.getMonth() === 1 && date.getDate() === 28 && !isLeapYear(date)
}

/** True on a day that the repeat pattern of the habit names. It does not look at the start or the end of the habit. */
export function isHabitPatternDay(source: HabitScheduleSource, date: Date, weekStartsOn: 0 | 1): boolean {
  if (source.days.length > 0 && !source.days.includes(HABIT_DETAIL_WEEKDAYS[date.getDay()] ?? '')) return false
  if (!isActiveIntervalWeek(source, date, weekStartsOn)) return false
  if (source.isFlexible) return true

  const anchor = patternAnchor(source)
  const quantity = source.frequencyQuantity ?? 1
  if (source.frequencyUnit === 'Day') return trueModulo(differenceInCalendarDays(date, anchor), quantity) === 0
  if (source.frequencyUnit === 'Week') return trueModulo(differenceInCalendarDays(date, anchor), DAYS_IN_WEEK * quantity) === 0
  if (source.frequencyUnit === 'Month') return matchesMonth(source, date, anchor, quantity)
  if (source.frequencyUnit === 'Year') return matchesYear(date, anchor, quantity)
  return false
}

function hasChosenDays(source: HabitScheduleSource): boolean {
  return !source.isFlexible
    && ((source.monthDays?.length ?? 0) > 1 || (source.frequencyUnit === 'Day' && (source.frequencyQuantity ?? 1) === 1))
}

function countsByPeriod(source: HabitScheduleSource): boolean {
  return !source.isFlexible && !hasChosenDays(source)
}

function dayBlock(date: Date, anchor: Date, size: number): Period {
  const start = addDays(date, -trueModulo(differenceInCalendarDays(date, anchor), size))
  return [start, addDays(start, size - 1)]
}

function monthBlock(date: Date, monthsIntoBlock: number, months: number): Period {
  const start = addMonths(startOfMonth(date), -monthsIntoBlock)
  return [start, endOfMonth(addMonths(start, months - 1))]
}

function periodOf(source: HabitScheduleSource, date: Date, weekStartsOn: 0 | 1): Period {
  const anchor = patternAnchor(source)
  const quantity = source.isFlexible ? 1 : source.frequencyQuantity ?? 1
  if (source.frequencyUnit === 'Week') {
    const weeks = source.isFlexible ? 1 : leastCommonMultiple(quantity, source.intervalWeeks ?? 1)
    return dayBlock(date, startOfWeek(anchor, { weekStartsOn }), DAYS_IN_WEEK * weeks)
  }
  if (source.frequencyUnit === 'Month') return monthBlock(date, trueModulo(monthNumber(date) - monthNumber(anchor), quantity), quantity)
  if (source.frequencyUnit === 'Year') {
    const years = trueModulo(date.getFullYear() - anchor.getFullYear(), quantity)
    return monthBlock(date, years * MONTHS_IN_YEAR + date.getMonth(), quantity * MONTHS_IN_YEAR)
  }
  return dayBlock(date, anchor, quantity)
}

function isMovedTurn(source: HabitScheduleSource, date: Date): boolean {
  const skipsDays = (source.intervalWeeks ?? 1) > 1 || (source.monthDays?.length ?? 0) > 0
  return hasChosenDays(source) && skipsDays && source.movedOccurrenceDate === formatAPIDate(date)
}

function holdsTurn(source: HabitScheduleSource, start: Date, end: Date, habitStart: Date, weekStartsOn: 0 | 1): boolean {
  const chosenDays = hasChosenDays(source)
  if (!chosenDays && (source.intervalWeeks ?? 1) === 1) return true
  if (isMovedTurn(source, start)) return true
  for (let date = start; date <= end; date = addDays(date, 1)) {
    if (source.isFlexible ? isActiveIntervalWeek(source, date, weekStartsOn, habitStart) : isHabitPatternDay(source, date, weekStartsOn)) return true
  }
  return false
}

type Turn = (start: string, end: string) => HabitTurn | null

/**
 * True when a skip or a move set aside each day of the plan in the turn, so the turn is not due, as on the Calendar.
 * The API reads the same days in `HabitTurns.cs`. https://github.com/orbit-habits/orbit-tickets/issues/3215
 */
function isSetAsideTurn(source: HabitScheduleSource, start: string, end: string, weekStartsOn: 0 | 1): boolean {
  const setAside = new Set(source.setAsideDates ?? [])
  if (source.isFlexible || source.isGeneral || source.frequencyUnit === null || setAside.size === 0) return false
  let held = false
  for (let date = parseAPIDate(start); formatAPIDate(date) <= end; date = addDays(date, 1)) {
    const dateStr = formatAPIDate(date)
    if (setAside.has(dateStr)) held = true
    else if (source.movedOccurrenceDate === dateStr || isHabitPatternDay(source, date, weekStartsOn)) return false
  }
  return held
}

function turnJudge(source: HabitScheduleSource, logs: readonly TurnLog[], today: string, habitStart: string, weekStartsOn: 0 | 1): Turn {
  const firstDay = parseAPIDate(habitStart)
  const dates = logs
    .filter((log) => log.date <= today && (!source.isFlexible || isActiveIntervalWeek(source, parseAPIDate(log.date), weekStartsOn, firstDay)))
    .map((log) => log.date)
  const target = source.isFlexible ? source.frequencyQuantity ?? 1 : 1
  const countBetween = (from: string, to: string) => dates.filter((date) => date >= from && date <= to).length
  return (start, end) => {
    const from = (source.isFlexible || source.isBadHabit) && habitStart > start ? habitStart : start
    const reached = countBetween(from, end) >= target
    if (source.isBadHabit) return { start, end, state: reached ? 'missed' : 'done' }
    if (reached) return { start, end, state: 'done' }
    if (isSetAsideTurn(source, start, end, weekStartsOn)) return null
    return { start, end, state: end >= today ? 'open' : 'missed' }
  }
}

function oldestTurnDay(source: HabitScheduleSource, lastDay: Date, firstDay: Date): Date {
  const horizon = addDays(lastDay, 1 - LONGEST_WALK)
  return !countsByPeriod(source) && horizon > firstDay ? horizon : firstDay
}

function periodsNewestFirst(source: HabitScheduleSource, today: Date, firstDay: Date, weekStartsOn: 0 | 1, limit: number): Period[] {
  const chosenDays = hasChosenDays(source)
  const endDate = source.endDate ? parseAPIDate(source.endDate) : today
  const lastDay = min([endDate, today])
  const oldestDay = oldestTurnDay(source, lastDay, firstDay)
  const periods: Period[] = []
  let cursor = lastDay
  while (cursor >= oldestDay && periods.length < limit) {
    const [start, end] = chosenDays ? [cursor, cursor] : periodOf(source, cursor, weekStartsOn)
    const [from, to] = source.isFlexible ? [max([start, oldestDay]), min([end, today])] : [start, end]
    if (holdsTurn(source, from, to, firstDay, weekStartsOn)) periods.push([start, end])
    cursor = addDays(start, -1)
  }
  return periods
}

function turnsFrom(
  source: HabitScheduleSource,
  logs: readonly TurnLog[],
  today: Date,
  habitStart: string,
  weekStartsOn: 0 | 1,
  limit: number,
): HabitTurn[] {
  const todayStr = formatAPIDate(today)
  if (source.isGeneral || habitStart > todayStr) return []
  const turnOf = turnJudge(source, logs, todayStr, habitStart, weekStartsOn)
  if (source.frequencyUnit === null) return [turnOf(habitStart, habitStart)].filter((turn) => turn !== null)

  const { endDate } = source
  return periodsNewestFirst(source, parseAPIDate(todayStr), parseAPIDate(habitStart), weekStartsOn, limit).flatMap(([start, end]) => {
    const endStr = formatAPIDate(end)
    return turnOf(formatAPIDate(start), endDate && endDate < endStr ? endDate : endStr) ?? []
  })
}

function eachChosenDayIsLogged(source: HabitScheduleSource, logs: readonly TurnLog[], created: Date, dueDate: Date): boolean {
  const logged = new Set(logs.map((log) => log.date))
  let held = 0
  for (let date = created; date < dueDate; date = addDays(date, 1)) {
    const dateStr = formatAPIDate(date)
    if (source.endDate && dateStr > source.endDate) break
    const moved = !source.isFlexible && source.movedOccurrenceDate === dateStr
    if (!moved && !isHabitPatternDay(source, date, 1)) continue
    if (!logged.has(dateStr)) return false
    held += 1
  }
  return held > 0
}

/**
 * The day on which the turns begin. A legacy habit has no stored start: it began on its creation day when each turn
 * before its due date holds a log, and on its due date in any other case.
 */
export function habitTurnStart(source: HabitScheduleSource, logs: readonly TurnLog[], weekStartsOn: 0 | 1): string {
  if (source.scheduledStartDate) return source.scheduledStartDate
  if (source.isGeneral || source.isBadHabit || source.frequencyUnit === null) return source.dueDate
  const dueDate = parseAPIDate(source.dueDate)
  const created = formatAPIDate(new Date(source.createdAtUtc))
  const horizon = formatAPIDate(addDays(dueDate, -LONGEST_WALK))
  const firstDay = created < horizon ? horizon : created
  if (!countsByPeriod(source)) return eachChosenDayIsLogged(source, logs, parseAPIDate(firstDay), dueDate) ? created : source.dueDate
  const settled = turnsFrom(source, logs, addDays(dueDate, -1), firstDay, weekStartsOn, LONGEST_WALK)
    .filter((turn) => turn.state === 'done' || turn.end < source.dueDate)
  return settled.length > 0 && settled.every((turn) => turn.state === 'done') ? created : source.dueDate
}

/**
 * The turns of a habit from the turn of today back to its start. One turn is one period of the repeat: a day, a chosen
 * day, or a block of days, calendar weeks, months or years. A turn is done when enough logs fall inside it, or while the
 * slips stay under the target for a habit to avoid. The turn that can still be done is open. A log after today does not count.
 * The API counts the same turns in `HabitTurns.cs`, and both test suites hold the same cases.
 */
export function habitTurnsNewestFirst(
  source: HabitScheduleSource,
  logs: readonly TurnLog[],
  today: Date,
  weekStartsOn: 0 | 1,
  limit = LONGEST_WALK,
): HabitTurn[] {
  const done = logs.filter((log) => log.value > 0)
  return turnsFrom(source, done, today, habitTurnStart(source, logs, weekStartsOn), weekStartsOn, limit)
}

/** The word for one turn, and how many days, weeks, months or years one block holds. */
export function habitTurnUnit(source: HabitScheduleSource): { unit: HabitTurnUnit; every: number } {
  if (source.isGeneral || source.frequencyUnit === null) return { unit: 'day', every: 1 }
  if (hasChosenDays(source)) {
    const everyDay = source.frequencyUnit === 'Day' && source.days.length === 0 && (source.intervalWeeks ?? 1) === 1
    return { unit: everyDay ? 'day' : 'scheduledDay', every: 1 }
  }
  const single = source.frequencyUnit === 'Week' ? 'week' : source.frequencyUnit === 'Month' ? 'month' : source.frequencyUnit === 'Year' ? 'year' : 'day'
  if (source.isFlexible) return { unit: single, every: 1 }
  const quantity = source.frequencyQuantity ?? 1
  const every = single === 'week' ? leastCommonMultiple(quantity, source.intervalWeeks ?? 1) : quantity
  return { unit: every === 1 ? single : `${single}Block`, every }
}
