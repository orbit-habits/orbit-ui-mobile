import {
  addDays,
  differenceInCalendarDays,
  endOfMonth,
  getDate,
  getDaysInMonth,
  isLeapYear,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import type { HabitDayValue } from '../contracts/dates'
import type { HabitLog } from '../types/calendar'
import type { CreateSubHabitRequest, HabitDetail, HabitDetailChild, HabitMetrics, NormalizedHabit, UpdateHabitRequest } from '../types/habit'
import { canLogHabitOnDate } from './habit-card-helpers'
import { formatAPIDate, formatAPIDateInTimeZone, parseAPIDate } from './dates'
import { normalizeHabitDetailForDrill } from './drill-navigation'
import { formatHabitReminderLabel } from './habit-form-helpers'
import { getTodayBoundary } from './today-date'
import { buildHabitRowDateModel } from './habit-row-status'
import { matchesHabitMonthDays } from './month-days'

export const HABIT_DETAIL_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
export const HABIT_DETAIL_FREQUENCY_UNITS = ['Day', 'Week', 'Month', 'Year'] as const
const HISTORY_LOOKBACK_DAYS = 365
/** A habit is slipping only while its 30-day completion rate is below this percentage. */
export const HABIT_SLIPPING_RATE_LIMIT = 50
/** The widest stat card value. Its hidden copy sizes the value slot, so the loading skeleton and the loaded value wrap the row the same way. */
export const STAT_VALUE_SIZER = '100%'

interface HabitScheduleSource {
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
}

export interface HabitStripModel {
  days: HabitDayValue[]
  labels: string[]
}

export interface HabitHistoryDay {
  date: Date
  dateStr: string
  day: number
  outsideMonth: boolean
  today: boolean
  outcome: 'none' | 'full' | 'not-scheduled' | 'future' | 'unavailable'
  loggedAt: string | null
}

function trueModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor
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

function monthDifference(date: Date, anchor: Date): number {
  return (date.getFullYear() - anchor.getFullYear()) * 12 + date.getMonth() - anchor.getMonth()
}

function isActiveIntervalWeek(source: HabitScheduleSource, date: Date, weekStartsOn: 0 | 1): boolean {
  const intervalWeeks = source.intervalWeeks ?? 1
  if (intervalWeeks === 1) return true
  const anchor = parseAPIDate(source.scheduledStartDate ?? source.dueDate)
  const targetWeek = startOfWeek(date, { weekStartsOn })
  const anchorWeek = startOfWeek(anchor, { weekStartsOn })
  const weekDifference = Math.trunc(differenceInCalendarDays(targetWeek, anchorWeek) / 7)
  return trueModulo(weekDifference, intervalWeeks) === 0
}

function matchesMonth(monthDays: readonly number[], date: Date, anchor: Date, quantity: number): boolean {
  const dayMatches = monthDays.length > 0
    ? matchesHabitMonthDays(monthDays, date)
    : date.getDate() === Math.min(anchor.getDate(), getDaysInMonth(date))
  return dayMatches && trueModulo(monthDifference(date, anchor), quantity) === 0
}

function matchesFrequency(source: HabitScheduleSource, date: Date, anchor: Date, weekStartsOn: 0 | 1): boolean {
  if (source.days.length > 0 && !source.days.includes(HABIT_DETAIL_WEEKDAYS[date.getDay()] ?? '')) {
    return false
  }
  if (!isActiveIntervalWeek(source, date, weekStartsOn)) return false

  const quantity = source.frequencyQuantity ?? 1
  if (source.frequencyUnit === 'Day') {
    return quantity === 1 || trueModulo(differenceInCalendarDays(date, anchor), quantity) === 0
  }
  if (source.frequencyUnit === 'Week') {
    const weekDifference = Math.trunc(differenceInCalendarDays(date, anchor) / 7)
    return date.getDay() === anchor.getDay() && trueModulo(weekDifference, quantity) === 0
  }
  if (source.frequencyUnit === 'Month') return matchesMonth(source.monthDays ?? [], date, anchor, quantity)
  if (source.frequencyUnit === 'Year') {
    if (trueModulo(date.getFullYear() - anchor.getFullYear(), quantity) !== 0) return false
    if (date.getMonth() === anchor.getMonth() && date.getDate() === anchor.getDate()) return true
    return anchor.getMonth() === 1 && anchor.getDate() === 29 &&
      date.getMonth() === 1 && date.getDate() === 28 && !isLeapYear(date)
  }
  return false
}

function flexibleWindowKey(
  source: HabitScheduleSource,
  date: Date,
  weekStartsOn: 0 | 1,
): string {
  if (source.frequencyUnit === 'Week') {
    return formatAPIDate(startOfWeek(date, { weekStartsOn }))
  }
  if (source.frequencyUnit === 'Month') {
    return `${date.getFullYear()}-${date.getMonth()}`
  }
  if (source.frequencyUnit === 'Year') return String(date.getFullYear())
  return formatAPIDate(date)
}

function isFlexibleTargetMet(
  source: HabitScheduleSource,
  logs: readonly HabitLog[],
  date: Date,
  weekStartsOn: 0 | 1,
): boolean {
  const windowKey = flexibleWindowKey(source, date, weekStartsOn)
  const windowLogs = logs.filter(
    (log) => flexibleWindowKey(source, parseAPIDate(log.date), weekStartsOn) === windowKey,
  )
  const target = source.frequencyQuantity ?? 1
  const adjustedTarget = Math.max(0, target - windowLogs.filter((log) => log.value === 0).length)
  return windowLogs.filter((log) => log.value > 0).length >= adjustedTarget
}

function isScheduled(
  source: HabitScheduleSource,
  date: Date,
  logs: readonly HabitLog[] = [],
  weekStartsOn: 0 | 1 = 0,
): boolean {
  const dateStr = formatAPIDate(date)
  if (source.endDate && dateStr > source.endDate) return false
  if (source.isGeneral) return false
  if (source.frequencyUnit === null) return source.dueDate === dateStr

  const createdDate = new Date(source.createdAtUtc)
  if (dateStr < formatAPIDate(createdDate)) return false
  if (source.isFlexible) {
    if (dateStr < source.dueDate) return false
    return isActiveIntervalWeek(source, date, weekStartsOn) && !isFlexibleTargetMet(source, logs, date, weekStartsOn)
  }
  // WHY: Only Month/Year lose their original day to calendar clamps; Day/Week retain cadence and flexible schedules use the current window. https://github.com/thomasluizon/orbit-tickets/issues/395
  const isCalendarFrequency = source.frequencyUnit === 'Month' || source.frequencyUnit === 'Year'
  const anchor = isCalendarFrequency ? source.scheduledStartDate ?? source.dueDate : source.dueDate
  if (isCalendarFrequency && dateStr < anchor) return false

  return matchesFrequency(source, date, parseAPIDate(anchor), weekStartsOn)
}

function activeLogDates(logs: readonly HabitLog[]): Set<string> {
  return new Set(logs.filter((log) => log.value > 0).map((log) => log.date))
}

function scheduledDayOutcome(
  habit: HabitScheduleSource,
  logged: boolean,
  scheduled: boolean,
): HabitDayValue {
  if (!scheduled) {
    if (habit.isBadHabit) return 'not-scheduled'
    return logged ? 'done' : 'not-scheduled'
  }
  if (habit.isBadHabit) return logged ? 'missed' : 'done'
  return logged ? 'done' : 'missed'
}

export function isHabitCompletedOnDate(
  habit: HabitScheduleSource,
  logs: readonly HabitLog[],
  dateStr: string,
  weekStartsOn: 0 | 1,
): boolean {
  const logged = activeLogDates(logs).has(dateStr)
  if (!habit.isBadHabit) return logged
  return isScheduled(habit, parseAPIDate(dateStr), logs, weekStartsOn) && !logged
}

export function buildHabitDetailChildDateModel(
  detailChild: NormalizedHabit,
  scopedChild: NormalizedHabit | undefined,
  dateStr: string,
  todayStr: string,
  source?: HabitDetailChild,
): HabitDetailChildDateModel {
  let completed = false
  if (scopedChild) {
    completed = scopedChild.isGeneral
      ? scopedChild.isCompleted
      : scopedChild.instances.some(
          (instance) => instance.date === dateStr && instance.status === 'Completed',
        ) || scopedChild.isLoggedInRange
  }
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

export function buildHabitStripModel(
  habit: HabitScheduleSource,
  logs: readonly HabitLog[],
  today: Date,
  locale: string,
  weekStartsOn: 0 | 1 = 0,
): HabitStripModel {
  const loggedDates = activeLogDates(logs)
  const days: HabitDayValue[] = []
  const labels: string[] = []

  for (let offset = 29; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset)
    const dateStr = formatAPIDate(date)
    labels.push(date.toLocaleDateString(locale, { day: 'numeric', month: 'short' }))
    days.push(scheduledDayOutcome(
      habit,
      loggedDates.has(dateStr),
      isScheduled(habit, date, logs, weekStartsOn),
    ))
  }

  return { days, labels }
}

export function isHabitSlipping(
  habit: Pick<HabitScheduleSource, 'isBadHabit' | 'createdAtUtc'>,
  metrics: HabitMetrics | null,
  logs: readonly HabitLog[],
  today: Date,
  accountTimeZone: string | null | undefined,
): boolean {
  if (metrics?.currentStreak !== 0 || metrics.monthlyCompletionRate >= HABIT_SLIPPING_RATE_LIMIT) return false
  const cutoff = formatAPIDate(addDays(today, -2))
  if (formatAPIDateInTimeZone(new Date(habit.createdAtUtc), accountTimeZone) > cutoff) return false
  const recentlyLogged = logs.some((log) => log.value > 0 && log.date >= cutoff)
  return habit.isBadHabit ? recentlyLogged : !recentlyLogged
}

/** Calendar days without a completion up to the account's today: after the last completion, or from the
 *  creation day in the account timezone, both ends included, when there is none. */
export function getHabitDaysWithoutLog(
  metrics: Pick<HabitMetrics, 'lastCompletedDate'>,
  createdAtUtc: string,
  today: Date,
  accountTimeZone: string | null | undefined,
): number {
  if (metrics.lastCompletedDate) return differenceInCalendarDays(today, parseAPIDate(metrics.lastCompletedDate))
  const createdDate = parseAPIDate(formatAPIDateInTimeZone(new Date(createdAtUtc), accountTimeZone))
  return differenceInCalendarDays(today, createdDate) + 1
}

/** The days of the strip on which the habit was done, among its last `window` days. The Orbit line states this one fact. */
export function countDoneInRecentDays(days: readonly HabitDayValue[], window: number): number {
  return days.slice(-window).filter((day) => day === 'done').length
}

export function shouldShowHabitMetrics(habit: Pick<HabitDetail, 'frequencyUnit' | 'isGeneral'>): boolean {
  return habit.frequencyUnit !== null || habit.isGeneral
}

export function shouldResetHabitChecklist(habit: Pick<HabitDetail, 'frequencyUnit' | 'isFlexible'>): boolean {
  return habit.frequencyUnit !== null && !habit.isFlexible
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

export function buildHabitHistoryMonth(
  habit: HabitScheduleSource,
  logs: readonly HabitLog[],
  month: Date,
  today: Date,
  weekStartsOn: 0 | 1,
): HabitHistoryDay[] {
  const monthStart = startOfMonth(month)
  const gridStart = startOfWeek(monthStart, { weekStartsOn })
  const todayStr = formatAPIDate(today)
  const cutoffStr = formatAPIDate(habitHistoryCutoff(today))
  const loggedByDate = new Map(
    logs
      .filter((log) => log.value > 0)
      .map((log) => [log.date, log.createdAtUtc] as const),
  )

  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(gridStart, index)
    const dateStr = formatAPIDate(date)
    const loggedAt = loggedByDate.get(dateStr) ?? null
    const future = dateStr > todayStr
    const scheduled = isScheduled(habit, date, logs, weekStartsOn)
    const stripOutcome = scheduledDayOutcome(habit, loggedAt !== null, scheduled)
    let outcome: HabitHistoryDay['outcome']
    if (dateStr < cutoffStr) outcome = 'unavailable'
    else if (future) outcome = 'future'
    else if (stripOutcome === 'done') outcome = 'full'
    else if (stripOutcome === 'missed') outcome = 'none'
    else outcome = 'not-scheduled'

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

export function getHabitHistoryLog(
  logs: readonly HabitLog[],
  dateStr: string,
): HabitLog | null {
  return logs.find((log) => log.date === dateStr && log.value > 0) ?? null
}

export function getHabitStartDate(createdAtUtc: string): Date {
  return new Date(createdAtUtc)
}

export function parseHabitHistoryDate(dateStr: string): Date {
  return parseAPIDate(dateStr)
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


type HabitDetailUpdatePatch = Parameters<typeof buildHabitDetailUpdateRequest>[1]

export function createHabitDetailWriteQueue(): {
  save: (habit: NormalizedHabit, patch: HabitDetailUpdatePatch, write: (request: UpdateHabitRequest) => Promise<boolean>) => Promise<boolean>
} {
  let savedPatch: HabitDetailUpdatePatch = {}
  let pending: Promise<boolean> | null = null
  const snapshots = new Set<UpdateHabitRequest>()

  const save = (
    habit: NormalizedHabit,
    patch: HabitDetailUpdatePatch,
    write: (request: UpdateHabitRequest) => Promise<boolean>,
  ): Promise<boolean> => {
    const snapshot = buildHabitDetailUpdateRequest(habit, { goalIds: habit.linkedGoals?.map((goal) => goal.id) ?? [], slipAlertEnabled: habit.slipAlertEnabled })
    snapshots.add(snapshot)
    const execute = async () => {
      for (const key of Object.keys(savedPatch) as (keyof HabitDetailUpdatePatch)[]) {
        if ([...snapshots].every((queued) => JSON.stringify(queued[key]) === JSON.stringify(savedPatch[key]))) delete savedPatch[key]
      }
      const nextPatch = { ...savedPatch, ...patch }
      const saved = await write(buildHabitDetailUpdateRequest(habit, nextPatch))
      if (saved) savedPatch = nextPatch
      return saved
    }
    const result = pending ? pending.then(execute) : execute()
    pending = result
    const settled = () => {
      snapshots.delete(snapshot)
      if (pending === result) pending = null
    }
    void result.then(settled, settled)
    return result
  }
  return { save }
}

export function createAccountScopedHabitDetailWriteQueue(
  accountGeneration: number,
  currentGeneration: () => number,
): ReturnType<typeof createHabitDetailWriteQueue> {
  const queue = createHabitDetailWriteQueue()
  return {
    save: (habit, patch, write) => queue.save(habit, patch, async (request) => {
      if (currentGeneration() !== accountGeneration) return false
      const saved = await write(request)
      return saved && currentGeneration() === accountGeneration
    }),
  }
}

export function buildHabitDetailHeaderSummary(
  summary: string | null,
  dueTime: string | null,
  formattedTime: string | null,
): string {
  return summary && formattedTime && !summary.includes(dueTime ?? '')
    ? `${summary} · ${formattedTime}`
    : summary || formattedTime || ''
}

export function isHabitDetailCompletionDisabled(
  habit: NormalizedHabit | null,
  date: string,
  today: string,
): boolean {
  const boundary = getTodayBoundary(date, today)
  return boundary === 'read-only' || (boundary === 'future' && (!habit || !canLogHabitOnDate(habit, date, today)))
}

export function buildHabitDetailTimePatch(
  value: string,
  habit: Pick<NormalizedHabit, 'dueEndTime' | 'dueTime'>,
): Partial<UpdateHabitRequest> | null {
  if (value && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null
  if (!value) {
    return {
      dueTime: null,
      dueEndTime: null,
      reminderEnabled: false,
      reminderTimes: [],
      scheduledReminders: [],
    }
  }
  return {
    dueTime: value,
    dueEndTime: value === habit.dueTime ? habit.dueEndTime : null,
  }
}

export function buildHabitDetailSchedulePatch(
  unit: (typeof HABIT_DETAIL_FREQUENCY_UNITS)[number],
  quantity: number,
  days: string[],
): Partial<UpdateHabitRequest> | null {
  if (!Number.isInteger(quantity) || quantity < 1) return null
  return {
    frequencyUnit: unit,
    frequencyQuantity: quantity,
    days: unit === 'Day' && quantity === 1 ? days : [],
  }
}

export function canInlineEditHabitSchedule(
  habit: Pick<NormalizedHabit, 'frequencyUnit' | 'isFlexible' | 'isGeneral'>,
): boolean {
  return habit.frequencyUnit !== null && !habit.isFlexible && !habit.isGeneral
}

export function buildHabitDetailReminderRows(
  habit: Pick<NormalizedHabit, 'dueTime' | 'reminderEnabled' | 'reminderTimes' | 'scheduledReminders'>,
  translate: (key: string) => string,
): { key: string; time: string; label: string }[] {
  if (!habit.reminderEnabled) return []
  const dueMinutes = habit.dueTime ? Number(habit.dueTime.slice(0, 2)) * 60 + Number(habit.dueTime.slice(3, 5)) : null
  const offsets = dueMinutes === null ? [] : habit.reminderTimes.map((minutes) => {
    const clockMinutes = ((dueMinutes - minutes) % 1440 + 1440) % 1440
    return {
      key: `offset:${minutes}`,
      time: `${String(Math.floor(clockMinutes / 60)).padStart(2, '0')}:${String(clockMinutes % 60).padStart(2, '0')}`,
      label: minutes === 0 ? translate('habits.detail.reminderHabitTime') : formatHabitReminderLabel(minutes, translate),
    }
  })
  return [...offsets, ...habit.scheduledReminders.map((reminder) => ({
    key: `${reminder.when}:${reminder.time}`,
    time: reminder.time,
    label: translate(reminder.when === 'day_before' ? 'habits.detail.reminderDayBefore' : 'habits.detail.reminderSameDay'),
  }))]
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
