import { differenceInCalendarDays, isAfter, isSameDay } from 'date-fns'
import { parseAPIDate } from './dates'
import type { CalendarDayEntry, HabitDayStatus, HabitLog } from '../types/calendar'
import type { CalendarMonthResponse, HabitScheduleChild, HabitScheduleItem } from '../types/habit'

interface HabitScheduleMatchSource {
  dueDate?: string | null
  scheduledDates?: string[] | null
  instances?: Array<{ date: string }> | null
}

export function determineHabitDayStatus(
  date: Date,
  wasLogged: boolean,
  now: Date = new Date(),
): HabitDayStatus {
  if (wasLogged) return 'completed'
  if (isSameDay(date, now) || isAfter(date, now)) return 'upcoming'
  return 'missed'
}

interface CalendarDayMapRange {
  from: string
  to: string
}

/**
 * Maps each day of the requested range to its calendar entries. Recurring
 * instances also cover a lookback window before `range.from`; those days
 * belong to another request, so they are dropped here.
 */
export function buildCalendarDayMap(
  calendarMonth: CalendarMonthResponse,
  range: CalendarDayMapRange,
  now: Date = new Date(),
): Map<string, CalendarDayEntry[]> {
  const map = new Map<string, CalendarDayEntry[]>()
  const isInRange = (dateStr: string) => dateStr >= range.from && dateStr <= range.to

  const logsByHabit = new Map(Object.entries(calendarMonth.logs).map(([habitId, habitLogs]) => [
    habitId,
    new Set(habitLogs.filter((log) => log.value > 0).map((log) => log.date)),
  ]))

  const openStatusOf = createOpenStatusReader(now)

  for (const habit of calendarMonth.habits) {
    if (habit.isGeneral) continue
    const dates = plannedDatesOf(habit).filter(isInRange)

    for (const dateStr of dates) {
      const wasLogged = logsByHabit.get(habit.id)?.has(dateStr) ?? false
      appendCalendarEntry(map, dateStr, habit, wasLogged ? 'completed' : openStatusOf(dateStr))
    }

    const ownDates = new Set(dates)
    for (const { descendant, date } of collectDescendantLogs(habit.children, logsByHabit)) {
      if (isInRange(date) && !ownDates.has(date)) {
        appendCalendarEntry(map, date, descendant, 'completed')
      }
    }
  }

  return map
}

const dayMaps = new WeakMap<CalendarMonthResponse, Map<string, Map<string, CalendarDayEntry[]>>>()

/**
 * The calendar entries of one answer of the server for one range and one `today`. The same answer gives the same map, so a person who
 * goes back to a month, a week or the agenda never waits for the days of a large account to be built again. Do not change the map.
 */
export function calendarDayMapOf(calendarMonth: CalendarMonthResponse, range: CalendarDayMapRange, today: string): Map<string, CalendarDayEntry[]> {
  const known = dayMaps.get(calendarMonth) ?? new Map<string, Map<string, CalendarDayEntry[]>>()
  dayMaps.set(calendarMonth, known)
  const key = `${range.from}/${range.to}/${today}`
  const dayMap = known.get(key) ?? buildCalendarDayMap(calendarMonth, range, parseAPIDate(today))
  known.set(key, dayMap)
  return dayMap
}

function plannedDatesOf(habit: HabitScheduleItem): string[] {
  return Array.isArray(habit.instances) && habit.instances.length > 0
    ? habit.instances.map((instance) => instance.date)
    : habit.scheduledDates
}

function createOpenStatusReader(now: Date): (dateStr: string) => HabitDayStatus {
  const known = new Map<string, HabitDayStatus>()
  return (dateStr) => {
    const status = known.get(dateStr) ?? determineHabitDayStatus(parseAPIDate(dateStr), false, now)
    known.set(dateStr, status)
    return status
  }
}

function appendCalendarEntry(
  map: Map<string, CalendarDayEntry[]>,
  dateStr: string,
  habit: HabitScheduleItem | HabitScheduleChild,
  status: HabitDayStatus,
): void {
  const entries = map.get(dateStr) ?? []
  entries.push({
    habitId: habit.id,
    title: habit.title,
    emoji: habit.emoji,
    status,
    isBadHabit: habit.isBadHabit,
    dueTime: habit.dueTime ?? null,
    isOneTime: !habit.frequencyUnit,
  })
  map.set(dateStr, entries)
}

function collectDescendantLogs(
  children: HabitScheduleChild[],
  logsByHabit: ReadonlyMap<string, ReadonlySet<string>>,
): Array<{ descendant: HabitScheduleChild; date: string }> {
  return children.flatMap((child) => {
    const dates = logsByHabit.get(child.id) ?? new Set(child.instances
      .filter((instance) => instance.logId !== null)
      .map((instance) => instance.date))
    return [
      ...[...dates].map((date) => ({ descendant: child, date })),
      ...collectDescendantLogs(child.children, logsByHabit),
    ]
  })
}

export function optimisticSetHabitLogs(
  currentLogs: HabitLog[],
  date: string,
  logged: boolean,
  optimisticLogId: string,
  createdAtUtc: string,
): HabitLog[] {
  const hasActiveLog = currentLogs.some((log) => log.date === date && log.value > 0)
  if (logged === hasActiveLog) return currentLogs

  return logged
    ? [...currentLogs, { id: optimisticLogId, date, value: 1, createdAtUtc }]
    : currentLogs.filter((log) => log.date !== date || log.value <= 0)
}

export function optimisticSetCalendarHabitLog(
  calendarMonth: CalendarMonthResponse,
  habitId: string,
  date: string,
  logged: boolean,
  optimisticLogId: string,
  createdAtUtc: string,
): CalendarMonthResponse {
  const currentLogs = calendarMonth.logs[habitId] ?? []
  const nextLogs = optimisticSetHabitLogs(currentLogs, date, logged, optimisticLogId, createdAtUtc)
  if (nextLogs === currentLogs) return calendarMonth

  return {
    ...calendarMonth,
    logs: {
      ...calendarMonth.logs,
      [habitId]: nextLogs,
    },
  }
}

export function rollbackOptimisticHabitLogs(
  currentLogs: HabitLog[] | undefined,
  previousLogs: HabitLog[] | undefined,
  date: string,
  optimisticLogId: string,
): HabitLog[] | undefined {
  if (!currentLogs) return currentLogs

  const previousActiveLogs = previousLogs?.filter(
    (log) => log.date === date && log.value > 0,
  ) ?? []
  if (previousActiveLogs.length > 0) {
    const hasLaterActiveLog = currentLogs.some(
      (log) => log.date === date && log.value > 0,
    )
    return hasLaterActiveLog ? currentLogs : [...currentLogs, ...previousActiveLogs]
  }

  const nextLogs = currentLogs.filter((log) => log.id !== optimisticLogId)
  if (nextLogs.length === currentLogs.length) return currentLogs
  return nextLogs.length === 0 && previousLogs === undefined ? undefined : nextLogs
}

export function rollbackOptimisticCalendarHabitLog(
  currentCalendar: CalendarMonthResponse,
  previousCalendar: CalendarMonthResponse,
  habitId: string,
  date: string,
  optimisticLogId: string,
): CalendarMonthResponse {
  const currentLogs = currentCalendar.logs[habitId] ?? []
  const nextLogs = rollbackOptimisticHabitLogs(
    currentLogs,
    previousCalendar.logs[habitId] ?? [],
    date,
    optimisticLogId,
  )
  if (nextLogs === currentLogs) return currentCalendar

  return {
    ...currentCalendar,
    logs: {
      ...currentCalendar.logs,
      [habitId]: nextLogs ?? [],
    },
  }
}

export function hasHabitScheduleOnDate(
  habit: HabitScheduleMatchSource,
  date: string,
): boolean {
  if (Array.isArray(habit.scheduledDates) && habit.scheduledDates.includes(date)) {
    return true
  }

  if (Array.isArray(habit.instances) && habit.instances.some((instance) => instance.date === date)) {
    return true
  }

  return (
    (!habit.scheduledDates || habit.scheduledDates.length === 0) &&
    (!habit.instances || habit.instances.length === 0) &&
    habit.dueDate === date
  )
}

export const DEFAULT_OVERDUE_WINDOW_DAYS = 7

/**
 * Whether `date` is recent enough to log, mirroring the backend overdue-window
 * lower bound (`AppConstants.DefaultOverdueWindowDays`): a date passes when it is
 * at most `windowDays` before `today`. Future dates pass — the future guard is
 * enforced separately by callers.
 */
export function isWithinOverdueWindow(
  date: string,
  today: string,
  windowDays: number = DEFAULT_OVERDUE_WINDOW_DAYS,
): boolean {
  return (
    differenceInCalendarDays(parseAPIDate(today), parseAPIDate(date)) <= windowDays
  )
}

export function collectSelectableDescendantIds(
  parentId: string,
  getChildIds: (id: string) => string[],
  selectableIds?: ReadonlySet<string>,
): string[] {
  const descendantIds: string[] = []
  const stack: string[] = [parentId]

  while (stack.length > 0) {
    const currentId = stack.pop()
    if (!currentId) continue

    for (const childId of getChildIds(currentId)) {
      if (selectableIds && !selectableIds.has(childId)) {
        continue
      }

      descendantIds.push(childId)
      stack.push(childId)
    }
  }

  return descendantIds
}

/** True when two sets hold the same habits, so a new set of the same day tells nobody anything. */
export function sameHabitIds(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false
  for (const id of left) if (!right.has(id)) return false
  return true
}

export function collectVisibleHabitTreeIds<T extends { id: string }>(
  habits: Iterable<T>,
  getVisibleChildren: (id: string) => T[],
): Set<string> {
  const ids = new Set<string>()

  const visit = (habit: T) => {
    ids.add(habit.id)
    for (const child of getVisibleChildren(habit.id)) {
      visit(child)
    }
  }

  for (const habit of habits) {
    visit(habit)
  }

  return ids
}

export interface HabitHierarchyNode {
  parentId: string | null
}

export function hasAncestorInSet(
  habitId: string,
  habitsById: Map<string, HabitHierarchyNode>,
  ancestorIds: ReadonlySet<string>,
): boolean {
  const visited = new Set<string>()
  let parentId = habitsById.get(habitId)?.parentId ?? null

  while (parentId) {
    if (ancestorIds.has(parentId)) {
      return true
    }

    if (visited.has(parentId)) {
      return false
    }

    visited.add(parentId)
    parentId = habitsById.get(parentId)?.parentId ?? null
  }

  return false
}

export function buildUnresolvedBulkFailures<TItem, TResult>(
  items: readonly TItem[],
  startIndex: number,
  error: unknown,
  buildFailure: (item: TItem, index: number, message: string) => TResult,
): TResult[] {
  const message = error instanceof Error ? error.message : String(error)
  return items.map((item, offset) => buildFailure(item, startIndex + offset, message))
}

export function rebaseSelectedIds(
  authoritativeIds: readonly string[],
  baselineIds: readonly string[],
  editedIds: readonly string[],
): string[] {
  const baseline = new Set(baselineIds)
  const edited = new Set(editedIds)
  const rebased = authoritativeIds.filter((id) => !baseline.has(id) || edited.has(id))
  const rebasedSet = new Set(rebased)

  for (const id of editedIds) {
    if (!baseline.has(id) && !rebasedSet.has(id)) {
      rebased.push(id)
      rebasedSet.add(id)
    }
  }

  return rebased
}

export interface ReorderableHabitItem {
  id: string
  parentId: string | null
  position?: number | null
  createdAtUtc?: string
}

export interface HabitReorderPosition {
  habitId: string
  position: number
}

function sortSiblingsByPosition<T extends ReorderableHabitItem>(siblings: T[]): T[] {
  return [...siblings].sort((a, b) => {
    const aPos = a.position ?? Number.MAX_SAFE_INTEGER
    const bPos = b.position ?? Number.MAX_SAFE_INTEGER
    if (aPos !== bPos) return aPos - bPos
    if (a.createdAtUtc !== undefined || b.createdAtUtc !== undefined) {
      return (a.createdAtUtc ?? '').localeCompare(b.createdAtUtc ?? '')
    }
    return a.id.localeCompare(b.id)
  })
}

function findSameLevelAnchor(
  list: ReorderableHabitItem[],
  start: number,
  step: 1 | -1,
  parentId: string | null,
  movedId: string,
  habitsById: Map<string, ReorderableHabitItem>,
): ReorderableHabitItem | undefined {
  for (let i = start; i >= 0 && i < list.length; i += step) {
    const candidate = list[i]
    if (!candidate || candidate.id === movedId) continue
    const candidateParent =
      habitsById.get(candidate.id)?.parentId ?? candidate.parentId ?? null
    if (candidateParent === parentId) return candidate
  }
  return undefined
}

function resolveInsertIndex(
  siblings: ReorderableHabitItem[],
  afterAnchor: ReorderableHabitItem | undefined,
  beforeAnchor: ReorderableHabitItem | undefined,
  movedId: string,
  newIndex: number,
): number {
  if (afterAnchor && afterAnchor.id !== movedId) {
    const idx = siblings.findIndex((s) => s.id === afterAnchor.id)
    if (idx >= 0) return idx
  }
  if (beforeAnchor && beforeAnchor.id !== movedId) {
    const idx = siblings.findIndex((s) => s.id === beforeAnchor.id)
    if (idx >= 0) return idx + 1
  }
  if (newIndex === 0) return 0
  return siblings.length
}

function getAllSiblings(
  parentId: string | null,
  habitsById: Map<string, ReorderableHabitItem>,
  getChildren: (parentId: string) => ReorderableHabitItem[],
): ReorderableHabitItem[] {
  if (parentId === null) {
    return Array.from(habitsById.values()).filter(
      (habit) => (habit.parentId ?? null) === null,
    )
  }
  return getChildren(parentId)
}

function siblingsToPositions(siblings: ReorderableHabitItem[]): HabitReorderPosition[] {
  return siblings.map((sibling, index) => ({ habitId: sibling.id, position: index }))
}

/**
 * Computes the new position list after a drag-and-drop reorder. Drag reorder is
 * **position-only and same-parent**: the payload carries no parentId and the API renumbers
 * by position, so a drag never re-parents (that is a separate "move to parent" flow).
 */
export function computeHabitReorderPositions<T extends ReorderableHabitItem>(
  items: T[],
  oldIndex: number,
  newIndex: number,
  habitsById: Map<string, ReorderableHabitItem>,
  getChildren: (parentId: string) => ReorderableHabitItem[],
): HabitReorderPosition[] {
  if (
    oldIndex < 0 ||
    newIndex < 0 ||
    oldIndex >= items.length ||
    newIndex >= items.length ||
    oldIndex === newIndex
  ) {
    return []
  }

  const movedVisible = items[oldIndex]
  if (!movedVisible) return []

  const movedId = movedVisible.id
  const movedHabit = habitsById.get(movedId) ?? movedVisible
  const parentId = movedHabit.parentId ?? null

  const visibleReordered: ReorderableHabitItem[] = [...items]
  visibleReordered.splice(oldIndex, 1)
  visibleReordered.splice(newIndex, 0, movedVisible)

  const afterAnchor = findSameLevelAnchor(
    visibleReordered, newIndex + 1, 1, parentId, movedId, habitsById,
  )
  const beforeAnchor = findSameLevelAnchor(
    visibleReordered, newIndex - 1, -1, parentId, movedId, habitsById,
  )

  const destinationSiblings = sortSiblingsByPosition(
    getAllSiblings(parentId, habitsById, getChildren)
      .filter((sibling) => sibling.id !== movedId),
  )

  const fullInsertIndex = resolveInsertIndex(
    destinationSiblings, afterAnchor, beforeAnchor, movedId, newIndex,
  )

  const mergedDestination: ReorderableHabitItem[] = [...destinationSiblings]
  mergedDestination.splice(fullInsertIndex, 0, movedHabit)

  return siblingsToPositions(mergedDestination)
}
