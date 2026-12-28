import type {
  HabitDetail,
  HabitDetailChild,
  NormalizedHabit,
} from '../types/habit'
import { formatAPIDate } from './dates'
import { buildChildrenIndex, fallbackChildOverdue } from './habit-normalization'
import { isHabitLoggedOnDate } from './all-done'
import {
  getChildrenFromIndex,
  isCompletedOneTimeHabit,
  type HabitVisibilityOptions,
} from './habit-visibility'

export interface NormalizedDrillDetail {
  parent: NormalizedHabit
  childrenByParent: Map<string, NormalizedHabit[]>
}

export function getDrillRefreshIds(
  habitId: string | null,
  retainedHabits: ReadonlyMap<string, NormalizedHabit>,
  refreshSettlement: boolean,
): string[] {
  if (!refreshSettlement || retainedHabits.size === 0) return habitId ? [habitId] : []
  const rootIds = [...retainedHabits.values()]
    .filter(habit => !habit.parentId || !retainedHabits.has(habit.parentId))
    .map(habit => habit.id)
  if (habitId && !retainedHabits.has(habitId)) rootIds.push(habitId)
  return rootIds
}

/**
 * Fetches a habit's detail through the injected platform fetcher and
 * normalizes it for drill-down navigation against today's date.
 */
export async function loadDrillChildren(
  habitId: string,
  fetchHabitDetail: (habitId: string) => Promise<HabitDetail>,
  today = formatAPIDate(new Date()),
): Promise<NormalizedDrillDetail> {
  const detail = await fetchHabitDetail(habitId)
  return normalizeHabitDetailForDrill(detail, today)
}

/**
 * Merges freshly fetched drill children into the existing children-by-parent
 * map, returning a new map so state containers can swap by reference.
 */
export function mergeDrillChildrenMap(
  previous: ReadonlyMap<string, NormalizedHabit[]>,
  fetched: ReadonlyMap<string, NormalizedHabit[]>,
): Map<string, NormalizedHabit[]> {
  const next = new Map(previous)
  for (const [parentId, children] of fetched.entries()) {
    next.set(parentId, children)
  }
  return next
}

export function mergeDrillSettlementHabits(
  previous: ReadonlyMap<string, NormalizedHabit>,
  fetched: NormalizedDrillDetail,
): Map<string, NormalizedHabit> {
  const retained = new Map(previous)
  const previousChildren = buildChildrenIndex(retained)
  const replacedIds = [...previousChildren.get(fetched.parent.id) ?? []]
  while (replacedIds.length > 0) {
    const id = replacedIds.pop()!
    retained.delete(id)
    replacedIds.push(...previousChildren.get(id) ?? [])
  }
  return new Map([
    ...retained,
    ...[...fetched.childrenByParent.values()].flat().map(habit => [habit.id, habit] as const),
    [fetched.parent.id, fetched.parent],
  ])
}

function enrichDrillChild(
  child: NormalizedHabit,
  listChild: NormalizedHabit | undefined,
  isSelectedDateToday: boolean,
): NormalizedHabit {
  return {
    ...child,
    ...(!listChild && !isSelectedDateToday ? { isOverdue: false } : {}),
    ...(listChild ? {
      scheduledDates: listChild.scheduledDates,
      isLoggedInRange: listChild.isLoggedInRange,
      instances: listChild.instances,
      searchMatches: listChild.searchMatches,
      isOverdue: listChild.isOverdue,
      ...(listChild.isGeneral ? { isCompleted: listChild.isCompleted } : {}),
    } : {}),
  }
}

export function getDrillParent(
  parentId: string | null,
  habitsById: ReadonlyMap<string, NormalizedHabit>,
  fetchedParents: ReadonlyMap<string, NormalizedHabit>,
  drillChildrenMap: ReadonlyMap<string, NormalizedHabit[]>,
): NormalizedHabit | null {
  if (!parentId) return null
  const parent = habitsById.get(parentId) ?? fetchedParents.get(parentId)
  if (parent) return parent
  for (const children of drillChildrenMap.values()) {
    const child = children.find((habit) => habit.id === parentId)
    if (child) return child
  }
  return null
}

export function getVisibleDrillChildren(
  parentId: string,
  drillChildrenMap: ReadonlyMap<string, NormalizedHabit[]>,
  options: HabitVisibilityOptions,
  today: string,
): NormalizedHabit[] {
  const isSelectedDateToday = !options.selectedDate || options.selectedDate === today
  const habitsById = new Map(options.habitsById)
  const childrenByParent = new Map(options.childrenByParent)

  for (const [id, children] of drillChildrenMap) {
    childrenByParent.set(id, children.map((child) => child.id))
    for (const child of children) {
      const listChild = options.habitsById.get(child.id)
      habitsById.set(child.id, enrichDrillChild(child, listChild, isSelectedDateToday))
    }
  }

  return getChildrenFromIndex(parentId, habitsById, childrenByParent)
    .filter((child) => options.showCompleted || !isCompletedOneTimeHabit(child))
}

export function canRevealCompletedDrillChildren(
  parentId: string,
  drillChildrenMap: ReadonlyMap<string, NormalizedHabit[]>,
  options: HabitVisibilityOptions,
  today: string,
): boolean {
  if (options.showCompleted) return false
  return getVisibleDrillChildren(parentId, drillChildrenMap, {
    ...options,
    showCompleted: true,
  }, today).length > 0
}

export function countCompletedDrillChildren(
  children: readonly NormalizedHabit[],
  selectedDate: string,
  recentlyCompletedDates?: ReadonlyMap<string, ReadonlySet<string>>,
): number {
  return children.filter((child) =>
    isHabitLoggedOnDate(child, selectedDate) ||
    (child.isGeneral && child.isCompleted) ||
    (recentlyCompletedDates?.get(child.id)?.has(selectedDate) ?? false),
  ).length
}

export function getRecentlyCompletedIdsForDate(
  recentlyCompletedDates: ReadonlyMap<string, ReadonlySet<string>>,
  selectedDate: string,
): Set<string> {
  const ids = new Set<string>()
  for (const [id, dates] of recentlyCompletedDates) {
    if (dates.has(selectedDate)) ids.add(id)
  }
  return ids
}

export function addRecentCompletions(
  previous: ReadonlyMap<string, Set<string>>,
  habitIds: readonly string[],
  date: string,
): Map<string, Set<string>> {
  const next = new Map(previous)
  for (const habitId of habitIds) next.set(habitId, new Set(previous.get(habitId)).add(date))
  return next
}

export function removeRecentCompletions(
  previous: Map<string, Set<string>>,
  habitIds: readonly string[],
  date: string,
): Map<string, Set<string>> {
  const marked = habitIds.filter((habitId) => previous.get(habitId)?.has(date))
  if (marked.length === 0) return previous
  const next = new Map(previous)
  for (const habitId of marked) {
    const remainingDates = new Set(previous.get(habitId))
    remainingDates.delete(date)
    if (remainingDates.size > 0) next.set(habitId, remainingDates)
    else next.delete(habitId)
  }
  return next
}

export function normalizeDrillDetailChild(
  child: HabitDetailChild,
  parentId: string | null,
  today: string,
): NormalizedHabit {
  return {
    id: child.id,
    title: child.title,
    description: child.description,
    emoji: child.emoji ?? null,
    frequencyUnit: child.frequencyUnit,
    frequencyQuantity: child.frequencyQuantity,
    intervalWeeks: child.intervalWeeks,
    monthDays: child.monthDays,
    isBadHabit: child.isBadHabit,
    isCompleted: child.isCompleted,
    isGeneral: child.isGeneral,
    isFlexible: child.isFlexible,
    days: child.days,
    dueDate: child.dueDate,
    dueTime: child.dueTime ?? '',
    dueEndTime: child.dueEndTime ?? '',
    endDate: child.endDate ?? '',
    position: child.position ?? null,
    checklistItems: child.checklistItems,
    startDate: child.startDate,
    schedule: child.schedule,
    createdAtUtc: child.createdAtUtc ?? '',
    createdAtUtcIsInherited: child.createdAtUtc === undefined,
    parentId,
    scheduledDates: [],
    isOverdue: child.isOverdue ?? fallbackChildOverdue(child, today),
    repeatReminder: child.repeatReminder,
    nextReminderAtUtc: child.nextReminderAtUtc,
    reminderEnabled: child.reminderEnabled ?? false,
    reminderTimes: child.reminderTimes ?? [],
    scheduledReminders: child.scheduledReminders ?? [],
    relativeReminders: child.relativeReminders,
    slipAlertEnabled: child.slipAlertEnabled ?? false,
    tags: child.tags ?? [],
    hasSubHabits: child.children.length > 0,
    flexibleTarget: null,
    flexibleCompleted: 0,
    isLoggedInRange: false,
    linkedGoals: [],
    instances: [],
    searchMatches: null,
  }
}

export function normalizeHabitDetailForDrill(
  detail: HabitDetail,
  today: string,
): NormalizedDrillDetail {
  const safeChildren = detail.children
  const parent = normalizeDrillDetailChild(
    { ...detail, children: safeChildren },
    null,
    today,
  )
  parent.parentId = detail.parentId ?? null
  parent.createdAtUtc = detail.createdAtUtc
  parent.position = detail.position ?? 0
  parent.reminderEnabled = detail.reminderEnabled
  parent.reminderTimes = detail.reminderTimes
  parent.scheduledReminders = detail.scheduledReminders
  parent.relativeReminders = detail.relativeReminders
  parent.scheduledStartDate = detail.scheduledStartDate
  parent.movedOccurrenceDate = detail.movedOccurrenceDate
  parent.setAsideDates = detail.setAsideDates
  parent.linkedGoals = detail.linkedGoals ?? []

  const childrenByParent = new Map<string, NormalizedHabit[]>()
  function indexChildren(parentId: string, children: HabitDetailChild[]) {
    childrenByParent.set(parentId, children.map((child) => normalizeDrillDetailChild(child, parentId, today)))
    for (const child of children) {
      if (child.children.length > 0) indexChildren(child.id, child.children)
    }
  }
  indexChildren(detail.id, safeChildren)

  return {
    parent,
    childrenByParent,
  }
}
