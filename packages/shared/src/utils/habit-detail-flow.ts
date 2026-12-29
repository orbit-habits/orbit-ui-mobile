import {
  addDays,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  getDate,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import type { HabitLog } from '../types/calendar'
import type { CreateSubHabitRequest, HabitDetail, HabitDetailChild, HabitMetrics, NormalizedHabit, UpdateHabitRequest } from '../types/habit'
import { canLogHabitOnDate } from './habit-card-helpers'
import type { DayCircleState } from './day-circle'
import { formatAPIDate, formatAPIDateInTimeZone } from './dates'
import { normalizeHabitDetailForDrill } from './drill-navigation'
import { formatHabitReminderLabel } from './habit-form-helpers'
import { getTodayBoundary } from './today-date'
import { buildHabitRowDateModel } from './habit-row-status'
import { habitTurnStart, habitTurnUnit, habitTurnsNewestFirst, isHabitPatternDay, type HabitScheduleSource, type HabitTurn, type HabitTurnUnit } from './habit-turns'

export { HABIT_DETAIL_WEEKDAYS } from './habit-turns'

export function habitActivityName(title: string, facts: readonly { label: string; value: string }[]): string {
  return `${title}: ${facts.map(({ label, value }) => `${label.toLowerCase()} ${value}`).join(', ')}`
}

const RING_TURNS = 30
const RECENT_TURNS = { day: 7, scheduledDay: 7, week: 8, month: 6, year: 3, dayBlock: 7, weekBlock: 6, monthBlock: 4, yearBlock: 3 } as const satisfies Record<HabitTurnUnit, number>
const HISTORY_LOOKBACK_DAYS = 365
const HABIT_SLIPPING_RATE_LIMIT = 50

/** The last turns of a habit as the points of its circle. A place before the first known turn is empty. */
export interface HabitRing {
  points: DayCircleState[]
  unit: HabitTurnUnit
  every: number
  count: number
}

/** One true fact about the last turns: how many of them are done. */
export interface HabitRecentTurns {
  unit: HabitTurnUnit
  every: number
  done: number
  total: number
}

export interface HabitHistoryDay {
  date: Date
  dateStr: string
  day: number
  outsideMonth: boolean
  today: boolean
  outcome: 'none' | 'full' | 'not-scheduled' | 'open' | 'done-elsewhere' | 'future' | 'unavailable'
  loggedAt: string | null
}

export interface HabitDetailChildDateModel {
  habit: NormalizedHabit
  completed: boolean
  canLog: boolean
  completionReadOnly: boolean
  dateStatusKey: ReturnType<typeof buildHabitRowDateModel>['dateStatusKey']
}

export function getHabitDetailChildUnavailableReasonKey(
  isError: boolean,
  isLoading: boolean,
  hasData: boolean,
): 'habits.detail.dayHabitsLoadError' | 'habits.detail.dayHabitsLoading' | 'calendar.dayCell.notScheduled' {
  if (isError) return 'habits.detail.dayHabitsLoadError'
  if (isLoading || !hasData) return 'habits.detail.dayHabitsLoading'
  return 'calendar.dayCell.notScheduled'
}

export function getHabitDetailChildCompletionReason(
  scopedChild: NormalizedHabit | undefined,
  boundaryReason: string | undefined,
  unavailableReason: string,
): string | undefined {
  return scopedChild ? boundaryReason : unavailableReason
}

export function getAvailableHabitDetailScopedChild(
  scopedChild: NormalizedHabit | undefined,
  isError: boolean,
  isLoading: boolean,
): NormalizedHabit | undefined {
  return isError || isLoading ? undefined : scopedChild
}

function isScopedHabitDone(scopedHabit: NormalizedHabit, dateStr: string): boolean {
  return scopedHabit.isGeneral
    ? scopedHabit.isCompleted
    : scopedHabit.instances.some((instance) => instance.date === dateStr && instance.status === 'Completed') || scopedHabit.isLoggedInRange
}

/**
 * Whether the habit of the page is done on its date. The activity of the habit decides when it is known. While it fails or loads,
 * the day list decides, as it does for the sub-habits, so a failed activity never turns a done habit into an open one.
 * `known` is false when neither read holds the habit, and the page then keeps its button off.
 */
export function resolveHabitDetailDone(
  logs: readonly HabitLog[] | undefined,
  scopedHabit: NormalizedHabit | undefined,
  dateStr: string,
): { done: boolean; known: boolean } {
  if (logs) return { done: logs.some((entry) => entry.date === dateStr && entry.value > 0), known: true }
  if (scopedHabit) return { done: isScopedHabitDone(scopedHabit, dateStr), known: true }
  return { done: false, known: false }
}

export function buildHabitDetailChildDateModel(
  detailChild: NormalizedHabit,
  scopedChild: NormalizedHabit | undefined,
  dateStr: string,
  todayStr: string,
  source?: HabitDetailChild,
): HabitDetailChildDateModel {
  const completed = scopedChild ? isScopedHabitDone(scopedChild, dateStr) : false
  const habit = {
    ...detailChild,
    ...scopedChild,
    tags: source?.tags ?? scopedChild?.tags ?? detailChild.tags,
    reminderEnabled: source?.reminderEnabled ?? scopedChild?.reminderEnabled ?? detailChild.reminderEnabled,
    reminderTimes: source?.reminderTimes ?? scopedChild?.reminderTimes ?? detailChild.reminderTimes,
    scheduledReminders: source?.scheduledReminders ?? scopedChild?.scheduledReminders ?? detailChild.scheduledReminders,
    relativeReminders: source?.relativeReminders ?? scopedChild?.relativeReminders ?? detailChild.relativeReminders,
    slipAlertEnabled: source?.slipAlertEnabled ?? scopedChild?.slipAlertEnabled ?? detailChild.slipAlertEnabled,
    isCompleted: completed,
    isLoggedInRange: completed,
  }
  const dateModel = buildHabitRowDateModel(habit, dateStr, todayStr)

  return {
    habit,
    completed,
    canLog: scopedChild !== undefined && dateModel.canLog,
    dateStatusKey: scopedChild ? dateModel.dateStatusKey : undefined,
    completionReadOnly: scopedChild === undefined || dateModel.completionReadOnly,
  }
}

function knownTurns(habit: HabitScheduleSource, logs: readonly HabitLog[], today: Date, weekStartsOn: 0 | 1): HabitTurn[] {
  const turns = habitTurnsNewestFirst(habit, logs, today, weekStartsOn, RING_TURNS)
  const cutoff = formatAPIDate(habitHistoryCutoff(today))
  if (habitTurnStart(habit, logs, weekStartsOn) >= cutoff) return turns
  const oldestLog = logs.reduce((oldest, log) => (log.date < oldest ? log.date : oldest), cutoff)
  const settledByLog = habit.isBadHabit ? 'missed' : 'done'
  return turns.filter((turn) => turn.start >= cutoff || turn.state === settledByLog || (oldestLog < cutoff && turn.end >= oldestLog))
}

/**
 * The circle of a habit: its last 30 turns, with the newest one at the place of today.
 * The API sends the logs of the last year, and older ones for a habit that repeats slowly. An older turn has a point only
 * when a log settles it or when the logs reach back past it.
 */
export function buildHabitRing(
  habit: HabitScheduleSource,
  logs: readonly HabitLog[],
  today: Date,
  weekStartsOn: 0 | 1,
): HabitRing {
  const { unit, every } = habitTurnUnit(habit)
  if (habit.isGeneral) {
    const loggedDates = new Set(logs.filter((log) => log.value > 0).map((log) => log.date))
    const points = Array.from({ length: RING_TURNS }, (_, index): DayCircleState => {
      if (loggedDates.has(formatAPIDate(addDays(today, index + 1 - RING_TURNS)))) return 'done'
      return index === RING_TURNS - 1 ? 'open' : 'none'
    })
    return { points, unit, every, count: RING_TURNS }
  }
  const turns = knownTurns(habit, logs, today, weekStartsOn).reverse()
  const points: DayCircleState[] = [
    ...Array.from({ length: RING_TURNS - turns.length }, () => 'none' as const),
    ...turns.map((turn) => (turn.state === 'done' ? 'done' as const : 'open' as const)),
  ]
  return { points, unit, every, count: turns.length }
}

/** How many of the last turns are done. A one-time task, a habit that ended and a habit with nothing done have no such fact. */
export function habitRecentTurns(ring: HabitRing, habit: Pick<HabitScheduleSource, 'endDate' | 'frequencyUnit' | 'isGeneral'>, today: Date): HabitRecentTurns | null {
  const oneTime = habit.frequencyUnit === null && !habit.isGeneral
  if (oneTime || (habit.endDate && habit.endDate < formatAPIDate(today))) return null
  const { unit, every } = ring
  const recent = RECENT_TURNS[unit]
  const done = ring.points.slice(-recent).filter((point) => point === 'done').length
  if (done === 0) return null
  return { unit, every, done, total: unit === 'day' ? recent : Math.min(recent, ring.count) }
}

export function isHabitSlipping(
  habit: HabitScheduleSource,
  metrics: HabitMetrics | null,
  logs: readonly HabitLog[],
  today: Date,
  accountTimeZone: string | null | undefined,
  weekStartsOn: 0 | 1,
): boolean {
  if (metrics?.currentStreak !== 0 || metrics.monthlyCompletionRate >= HABIT_SLIPPING_RATE_LIMIT) return false
  const cutoff = formatAPIDate(addDays(today, -2))
  if (formatAPIDateInTimeZone(new Date(habit.createdAtUtc), accountTimeZone) > cutoff) return false
  const recentlyLogged = logs.some((log) => log.value > 0 && log.date >= cutoff)
  if (habit.isBadHabit) return recentlyLogged
  const lastSettledTurn = habitTurnsNewestFirst(habit, logs, today, weekStartsOn, 2).find((turn) => turn.state !== 'open')
  return !recentlyLogged && lastSettledTurn?.state === 'missed'
}

export function shouldShowHabitMetrics(habit: Pick<HabitDetail, 'frequencyUnit' | 'isGeneral'>): boolean {
  return habit.frequencyUnit !== null || habit.isGeneral
}

export function habitHistoryCutoff(today: Date): Date {
  return addDays(today, -HISTORY_LOOKBACK_DAYS)
}

export function isHabitHistoryMonthLoaded(month: Date, today: Date): boolean {
  return endOfMonth(month) >= habitHistoryCutoff(today)
}

export function canNavigateHabitHistoryBack(month: Date, createdAtUtc: string): boolean {
  return startOfMonth(month) > startOfMonth(new Date(createdAtUtc))
}

export function canNavigateHabitHistoryForward(month: Date, today: Date): boolean {
  return startOfMonth(month) < startOfMonth(today)
}

function historyOutcome(
  habit: HabitScheduleSource,
  turn: HabitTurn | undefined,
  scheduled: boolean,
  logged: boolean,
  loggedInTurn: boolean,
): HabitHistoryDay['outcome'] {
  if (logged && !habit.isBadHabit) return 'full'
  if (!turn) return 'not-scheduled'
  if (logged) return 'none'
  if (!scheduled) return 'not-scheduled'
  if (habit.isBadHabit) return turn.state === 'done' ? 'full' : 'not-scheduled'
  if (turn.state === 'open') return 'open'
  if (turn.state === 'missed') return loggedInTurn ? 'not-scheduled' : 'none'
  return habit.isFlexible ? 'not-scheduled' : 'done-elsewhere'
}

/** A scheduled day is a miss only when its turn is over and holds no log. */
export function buildHabitHistoryMonth(
  habit: HabitScheduleSource,
  logs: readonly HabitLog[],
  month: Date,
  today: Date,
  weekStartsOn: 0 | 1,
): HabitHistoryDay[] {
  const gridStart = startOfWeek(startOfMonth(month), { weekStartsOn })
  const todayStr = formatAPIDate(today)
  const cutoffStr = formatAPIDate(habitHistoryCutoff(today))
  const loggedByDate = new Map(
    logs
      .filter((log) => log.value > 0)
      .map((log) => [log.date, log.createdAtUtc] as const),
  )
  const turns = habitTurnsNewestFirst(habit, logs, today, weekStartsOn)

  const length = differenceInCalendarDays(endOfWeek(endOfMonth(month), { weekStartsOn }), gridStart) + 1
  return Array.from({ length }, (_, index) => {
    const date = addDays(gridStart, index)
    const dateStr = formatAPIDate(date)
    const loggedAt = loggedByDate.get(dateStr) ?? null
    const turn = turns.find((candidate) => candidate.start <= dateStr && dateStr <= candidate.end)
    let outcome: HabitHistoryDay['outcome']
    if (dateStr < cutoffStr) outcome = 'unavailable'
    else if (dateStr > todayStr) outcome = 'future'
    else {
      const scheduled = turn !== undefined && (habit.frequencyUnit === null || isHabitPatternDay(habit, date, weekStartsOn))
      const loggedInTurn = turn !== undefined && [...loggedByDate.keys()].some((logDate) => logDate >= turn.start && logDate <= turn.end)
      outcome = historyOutcome(habit, turn, scheduled, loggedAt !== null, loggedInTurn)
    }

    return {
      date,
      dateStr,
      day: getDate(date),
      outsideMonth: !isSameMonth(date, month),
      today: dateStr === todayStr,
      outcome,
      loggedAt,
    }
  })
}

export function appendHabitDetailChild(
  detail: HabitDetail,
  childId: string,
  request: CreateSubHabitRequest,
): HabitDetail {
  const position = detail.children.reduce(
    (highest, child) => Math.max(highest, child.position ?? -1),
    -1,
  ) + 1
  const child: HabitDetailChild = {
    id: childId,
    title: request.title,
    description: request.description ?? null,
    emoji: request.emoji ?? null,
    frequencyUnit: request.frequencyUnit ?? null,
    frequencyQuantity: request.frequencyQuantity ?? null,
    intervalWeeks: request.intervalWeeks ?? null,
    isBadHabit: request.isBadHabit ?? false,
    isCompleted: false,
    isGeneral: detail.isGeneral,
    isFlexible: request.isFlexible ?? false,
    days: request.days ?? [],
    monthDays: request.monthDays ?? [],
    dueDate: request.dueDate || detail.dueDate,
    dueTime: request.dueTime ?? null,
    dueEndTime: request.dueEndTime ?? null,
    endDate: request.endDate ?? null,
    position,
    checklistItems: request.checklistItems ?? [],
    children: [],
  }
  return { ...detail, children: [...detail.children, child] }
}

export { removeHabitDetailChild } from './habit-detail-children'

export function buildHabitDetailUpdateRequest(
  habit: NormalizedHabit,
  patch: Partial<Pick<UpdateHabitRequest,
    | 'title'
    | 'isBadHabit'
    | 'description'
    | 'emoji'
    | 'frequencyUnit'
    | 'frequencyQuantity'
    | 'days'
    | 'dueTime'
    | 'dueEndTime'
    | 'reminderEnabled'
    | 'reminderTimes'
    | 'scheduledReminders'
    | 'checklistItems'
    | 'endDate'
    | 'slipAlertEnabled'
    | 'goalIds'
  >>,
): UpdateHabitRequest {
  const request: UpdateHabitRequest = {
    title: patch.title ?? habit.title,
    description: patch.description ?? habit.description ?? undefined,
    emoji: patch.emoji === undefined ? habit.emoji : patch.emoji,
    frequencyUnit: patch.frequencyUnit ?? habit.frequencyUnit ?? undefined,
    frequencyQuantity: patch.frequencyQuantity ?? habit.frequencyQuantity ?? undefined,
    days: patch.days ?? habit.days,
    isBadHabit: patch.isBadHabit ?? habit.isBadHabit,
    isGeneral: habit.isGeneral,
    isFlexible: habit.isFlexible,
    dueDate: habit.dueDate,
    dueTime: (patch.dueTime === undefined ? habit.dueTime : patch.dueTime) || null,
    dueEndTime: (patch.dueEndTime === undefined ? habit.dueEndTime : patch.dueEndTime) || null,
    reminderEnabled: patch.reminderEnabled ?? habit.reminderEnabled,
    reminderTimes: patch.reminderTimes ?? habit.reminderTimes,
    scheduledReminders: patch.scheduledReminders ?? habit.scheduledReminders,
    checklistItems: patch.checklistItems ?? habit.checklistItems,
    endDate: patch.endDate === undefined ? habit.endDate || null : patch.endDate,
  }
  if (patch.endDate === null && habit.endDate) request.clearEndDate = true
  if (patch.slipAlertEnabled !== undefined) request.slipAlertEnabled = patch.slipAlertEnabled
  if (patch.goalIds !== undefined) request.goalIds = patch.goalIds
  return request
}

export function isHabitDetailCompletionDisabled(
  habit: NormalizedHabit | null,
  date: string,
  today: string,
): boolean {
  const boundary = getTodayBoundary(date, today)
  return boundary === 'read-only' || (boundary === 'future' && (!habit || !canLogHabitOnDate(habit, date, today)))
}

function minutesOfClock(clock: string): number {
  return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
}

/** The reminders of a habit in the order in which they ring. */
export function buildHabitDetailReminderRows(
  habit: Pick<NormalizedHabit, 'dueTime' | 'reminderEnabled' | 'reminderTimes' | 'scheduledReminders'> & Partial<Pick<NormalizedHabit, 'relativeReminders'>>,
  translate: (key: string) => string,
): { key: string; time: string; label: string }[] {
  if (!habit.reminderEnabled) return []
  const relative = habit.relativeReminders ?? []
  const minutesBefore = [...new Set([...habit.reminderTimes, ...relative.flatMap((reminder) => reminder.minutesBefore == null ? [] : [reminder.minutesBefore])])]
  const clocks = [...habit.scheduledReminders, ...relative.flatMap((reminder) => reminder.when && reminder.time ? [{ when: reminder.when, time: reminder.time }] : [])]
    .filter((reminder, index, all) => all.findIndex((other) => other.when === reminder.when && other.time === reminder.time) === index)
  const dueMinutes = habit.dueTime ? minutesOfClock(habit.dueTime) : null
  const offsets = dueMinutes === null ? [] : minutesBefore.map((minutes) => {
    const clockMinutes = ((dueMinutes - minutes) % 1440 + 1440) % 1440
    return {
      rings: dueMinutes - minutes,
      key: `offset:${minutes}`,
      time: `${String(Math.floor(clockMinutes / 60)).padStart(2, '0')}:${String(clockMinutes % 60).padStart(2, '0')}`,
      label: minutes === 0 ? translate('habits.detail.reminderHabitTime') : formatHabitReminderLabel(minutes, translate),
    }
  })
  return [...offsets, ...clocks.map((reminder) => ({
    rings: minutesOfClock(reminder.time) - (reminder.when === 'day_before' ? 1440 : 0),
    key: `${reminder.when}:${reminder.time}`,
    time: reminder.time,
    label: translate(reminder.when === 'day_before' ? 'habits.detail.reminderDayBefore' : 'habits.detail.reminderSameDay'),
  }))].sort((one, other) => one.rings - other.rings).map(({ key, time, label }) => ({ key, time, label }))
}

function getHabitRelationshipAuthority(
  detail: Pick<HabitDetail, 'isGeneral'>,
  listHabit: NormalizedHabit | undefined,
  scopedHabit: NormalizedHabit | undefined,
): NormalizedHabit | undefined {
  if (listHabit?.parentId === null) return listHabit
  return detail.isGeneral && scopedHabit?.parentId === null ? scopedHabit : undefined
}

function getHabitListEnrichmentSource(
  listHabit: NormalizedHabit | undefined,
  scopedHabit: NormalizedHabit | undefined,
): NormalizedHabit | undefined {
  return listHabit ?? scopedHabit
}

/** Only a list read carries cleanDays, and a habit to avoid that is not due today is absent from the list of today. */
export function needsHabitDetailListFallback(detail: HabitDetail | null | undefined, todayHabits?: ReadonlyMap<string, unknown>): boolean {
  const lacksCleanDays = detail?.isBadHabit === true && todayHabits?.has(detail.id) === false
  return detail != null && (lacksCleanDays || detail.tags == null || detail.linkedGoals == null || detail.slipAlertEnabled == null)
}

export function hasAuthoritativeHabitRelationshipState(
  detail: Pick<HabitDetail, 'isGeneral' | 'linkedGoals' | 'slipAlertEnabled'>,
  listHabit: NormalizedHabit | undefined,
  scopedHabit: NormalizedHabit | undefined,
): boolean {
  return (detail.linkedGoals != null && detail.slipAlertEnabled != null)
    || getHabitRelationshipAuthority(detail, listHabit, scopedHabit) !== undefined
}

export function mergeHabitDetailWithScopedHabit(
  detail: HabitDetail,
  listHabit: NormalizedHabit | undefined,
  date: string,
  scopedHabit = listHabit,
): NormalizedHabit {
  const normalized = normalizeHabitDetailForDrill(detail, date).parent
  const listEnrichmentSource = getHabitListEnrichmentSource(listHabit, scopedHabit)
  const relationshipAuthority = getHabitRelationshipAuthority(detail, listHabit, scopedHabit)
  if (!listEnrichmentSource) return normalized
  return {
    ...listEnrichmentSource,
    ...normalized,
    parentId: detail.parentId === undefined ? listEnrichmentSource.parentId : detail.parentId,
    tags: detail.tags ?? listEnrichmentSource.tags,
    linkedGoals: detail.linkedGoals ?? relationshipAuthority?.linkedGoals ?? normalized.linkedGoals,
    slipAlertEnabled: detail.slipAlertEnabled ?? relationshipAuthority?.slipAlertEnabled ?? normalized.slipAlertEnabled,
    flexibleTarget: scopedHabit?.flexibleTarget ?? listEnrichmentSource.flexibleTarget,
    flexibleCompleted: scopedHabit?.flexibleCompleted ?? listEnrichmentSource.flexibleCompleted,
    instances: scopedHabit?.instances ?? listEnrichmentSource.instances,
  }
}
