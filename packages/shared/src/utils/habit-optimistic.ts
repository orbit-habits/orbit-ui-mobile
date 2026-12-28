import type { HabitScheduleChild, HabitScheduleItem, HabitsFilter } from '../types/habit'
import { formatAPIDate, parseAPIDate } from './dates'

type ChildContainer = {
  children: HabitScheduleChild[]
  hasSubHabits: boolean
}

export type HabitTreeNode = HabitScheduleItem | HabitScheduleChild

export const optimisticSkipMarker = '__optimisticSkip' as const

/** One skip of a habit on one day, optionally moving the occurrence to a chosen future day. `today` is the account day of a move. */
export interface HabitSkip { habitId: string; date: string; toDate?: string; today?: string }

function clearSkipMarkersFromNode<T extends HabitTreeNode>(node: T, skips: ReadonlySet<string>): T {
  const children = mapKeepingSame(node.children, (child) => clearSkipMarkersFromNode(child, skips))
  const marker = (node as T & { [optimisticSkipMarker]?: string })[optimisticSkipMarker]
  const marked = marker !== undefined && skips.has(`${node.id} ${marker}`)
  if (!marked && children === node.children) return node
  const settled = { ...node, children }
  if (marked) delete (settled as T & { [optimisticSkipMarker]?: string })[optimisticSkipMarker]
  return settled
}

/** Clears the markers of all the skips in one walk of the list. */
export function clearOptimisticSkipMarkers(items: HabitScheduleItem[], skips: readonly HabitSkip[]): HabitScheduleItem[] {
  const wanted = new Set(skips.map(({ habitId, date }) => `${habitId} ${date}`))
  return mapKeepingSame(items, (item) => clearSkipMarkersFromNode(item, wanted))
}

export function buildSuccessfulLogPatch(habit: HabitTreeNode): Partial<HabitScheduleItem> {
  return {
    isCompleted: true,
    isLoggedInRange: true,
    ...(habit.isFlexible ? { flexibleCompleted: (habit.flexibleCompleted ?? 0) + 1 } : {}),
  }
}

/** Returns tomorrow's date formatted for the API (used to postpone one-time habits). */
export function getTomorrowDateString(date = formatAPIDate(new Date())): string {
  const tomorrow = parseAPIDate(date)
  tomorrow.setDate(tomorrow.getDate() + 1)
  return formatAPIDate(tomorrow)
}

/** Depth-first search for a habit node within a single tree branch. */
export function findHabitInTree(
  node: HabitTreeNode,
  habitId: string,
): HabitTreeNode | null {
  if (node.id === habitId) return node

  for (const child of node.children) {
    const match = findHabitInTree(child, habitId)
    if (match) return match
  }

  return null
}

/** Depth-first search for a habit node across a list of top-level trees. */
export function findHabitInList(
  items: HabitScheduleItem[],
  habitId: string,
): HabitTreeNode | null {
  for (const item of items) {
    const match = findHabitInTree(item, habitId)
    if (match) return match
  }

  return null
}

/** Finds many habits in one walk of the list, so the cost does not grow with the number of habits that a person selects. */
export function findHabitsInList(items: readonly HabitTreeNode[], habitIds: Iterable<string>): Map<string, HabitTreeNode> {
  const wanted = new Set(habitIds)
  const found = new Map<string, HabitTreeNode>()
  const visit = (nodes: readonly HabitTreeNode[]) => {
    for (const node of nodes) {
      if (found.size === wanted.size) return
      if (wanted.has(node.id) && !found.has(node.id)) found.set(node.id, node)
      visit(node.children)
    }
  }
  visit(items)
  return found
}

/**
 * The days that a move of the turn of `fromDate` to `toDate` takes from a repeating habit, as the API takes them: from a later day,
 * that day and each day up to `toDate`; from an earlier day, only that day. A move from today keeps the result of a plain move.
 * https://github.com/orbit-habits/orbit-tickets/issues/3206
 */
function takenByMoveFrom(fromDate: string, toDate: string, today: string): (date: string) => boolean {
  return fromDate > today ? (date) => date >= fromDate && date < toDate : (date) => date === fromDate
}

function buildOptimisticMovePatch(
  habit: HabitTreeNode,
  fromDate: string,
  toDate: string,
  today: string,
): Partial<HabitScheduleItem> & { [optimisticSkipMarker]: string } {
  if (habit.frequencyUnit === null) {
    return { dueDate: toDate, scheduledDates: [toDate], isOverdue: false, instances: [{ date: toDate, status: 'Pending', logId: null }], [optimisticSkipMarker]: fromDate }
  }
  const keepsOtherDays = !habit.isFlexible && fromDate !== today
  const taken = keepsOtherDays ? takenByMoveFrom(fromDate, toDate, today) : (date: string) => date < toDate
  const scheduledDates = habit.scheduledDates
    ? [...new Set([...habit.scheduledDates.filter((date) => !taken(date)), toDate])].sort((first, second) => first.localeCompare(second))
    : habit.scheduledDates
  const keptInstances = habit.instances.filter((instance) => !taken(instance.date) || instance.logId !== null)
  const instances = keptInstances.some((instance) => instance.date === toDate)
    ? keptInstances
    : [...keptInstances, { date: toDate, status: 'Pending' as const, logId: null }]
      .sort((first, second) => first.date.localeCompare(second.date))
  const dueDate = !keepsOtherDays ? toDate : taken(habit.dueDate) ? scheduledDates?.find((date) => date > fromDate) ?? toDate : habit.dueDate
  return { dueDate, scheduledDates, instances, isOverdue: keepsOtherDays && fromDate > today && habit.isOverdue === true, [optimisticSkipMarker]: fromDate }
}

/**
 * Optimistic patch for skipping a habit: the current occurrence leaves the day
 * without becoming completed; one-time habits are postponed to tomorrow, or
 * every schedule moves its next occurrence to `toDate` when a day is chosen.
 * A repeating habit moved from a day that is not `today` keeps its other turns, today included.
 */
export function buildOptimisticSkipPatch(
  habit: HabitTreeNode,
  skippedDate = formatAPIDate(new Date()),
  toDate?: string,
  today = skippedDate,
): Partial<HabitScheduleItem> & { [optimisticSkipMarker]: string } {
  if (toDate) return buildOptimisticMovePatch(habit, skippedDate, toDate, today)

  if (habit.frequencyUnit !== null) {
    const remainingDates = habit.scheduledDates?.filter((date) => date !== skippedDate)
    return {
      dueDate: habit.dueDate === skippedDate
        ? remainingDates?.filter((date) => date > skippedDate).sort()[0] ?? getTomorrowDateString(skippedDate)
        : habit.dueDate,
      scheduledDates: remainingDates,
      instances: habit.instances.filter((instance) => instance.date !== skippedDate),
      isOverdue: false,
      ...(habit.isFlexible && habit.flexibleTarget != null ? { flexibleTarget: habit.flexibleTarget - 1 } : {}),
      [optimisticSkipMarker]: skippedDate,
    }
  }

  const dueDate = getTomorrowDateString(skippedDate)
  return {
    dueDate,
    scheduledDates: [dueDate],
    isOverdue: false,
    instances: [{ date: dueDate, status: 'Pending', logId: null }],
    [optimisticSkipMarker]: skippedDate,
  }
}

/** Maps a list and returns the same list when no item changed, so React Query compares only what a write touched. https://tanstack.com/query/v5/docs/framework/react/guides/render-optimizations#structural-sharing */
export function mapKeepingSame<T>(items: T[], change: (item: T, index: number) => T): T[] {
  const next = items.map(change)
  return next.every((item, index) => item === items[index]) ? items : next
}

/**
 * Replaces a node's children while keeping `hasSubHabits` consistent: true when
 * children remain, or when the node reported sub-habits the cache never loaded.
 * Returns the same node when nothing changed.
 */
export function withChildren<T extends ChildContainer>(
  node: T,
  children: HabitScheduleChild[],
): T {
  const hasSubHabits = children.length > 0 || (node.hasSubHabits && node.children.length === 0)
  const sameChildren = children.length === node.children.length && children.every((child, index) => child === node.children[index])
  return sameChildren && hasSubHabits === node.hasSubHabits ? node : { ...node, children, hasSubHabits }
}

function removeChildHabits(children: HabitScheduleChild[], habitIds: Set<string>): HabitScheduleChild[] {
  return children
    .filter((child) => !habitIds.has(child.id))
    .map((child) => withChildren(child, removeChildHabits(child.children, habitIds)))
}

export function optimisticRemoveHabits(items: HabitScheduleItem[], habitIds: Iterable<string>): HabitScheduleItem[] {
  const ids = new Set(habitIds)
  return items
    .filter((item) => !ids.has(item.id))
    .map((item) => withChildren(item, removeChildHabits(item.children, ids)))
}

function patchChildHabit(
  child: HabitScheduleChild,
  habitId: string,
  patch: Partial<HabitScheduleChild>,
): HabitScheduleChild {
  if (child.id === habitId) {
    return { ...child, ...patch }
  }

  return withChildren(
    child,
    mapKeepingSame(child.children, (nestedChild) => patchChildHabit(nestedChild, habitId, patch)),
  )
}

/** Optimistically patch a parent or child habit anywhere in the cached tree. Every habit outside its branch keeps its object, so a write costs the one habit. */
export function optimisticPatchHabit(
  items: HabitScheduleItem[],
  habitId: string,
  patch: Partial<HabitScheduleItem>,
): HabitScheduleItem[] {
  return mapKeepingSame(items, (item) => {
    if (item.id === habitId) return { ...item, ...patch }

    return withChildren(
      item,
      mapKeepingSame(item.children, (child) =>
        patchChildHabit(child, habitId, patch as Partial<HabitScheduleChild>),
      ),
    )
  })
}

function patchNodes<T extends HabitTreeNode>(nodes: T[], patches: ReadonlyMap<string, Partial<HabitScheduleItem>>): T[] {
  return mapKeepingSame(nodes, (node) => {
    const next = withChildren(node, patchNodes(node.children, patches))
    const patch = patches.get(node.id)
    return patch ? { ...next, ...patch } : next
  })
}

/** Patches many habits in one walk of the list. A habit that no patch touches keeps its object. */
export function optimisticPatchHabits(items: HabitScheduleItem[], patches: ReadonlyMap<string, Partial<HabitScheduleItem>>): HabitScheduleItem[] {
  return patches.size === 0 ? items : patchNodes(items, patches)
}

/** Patches each of the habits that the list holds with a patch made from its own state. */
export function optimisticPatchEach(
  items: HabitScheduleItem[],
  habitIds: Iterable<string>,
  patchOf: (habit: HabitTreeNode) => Partial<HabitScheduleItem>,
): HabitScheduleItem[] {
  return optimisticPatchHabits(items, new Map([...findHabitsInList(items, habitIds)].map(([id, habit]) => [id, patchOf(habit)])))
}

/** The days that a habit list asks for. */
export type HabitListRange = Pick<HabitsFilter, 'dateFrom' | 'dateTo'>

/** True when a day of the range of the list holds a completion. The Today list also carries the days before, for the overdue rule, and those days do not count. */
export function isCompletedInRange(instances: HabitTreeNode['instances'], { dateFrom, dateTo }: HabitListRange): boolean {
  return instances.some(({ date, status }) => status === 'Completed' && (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo))
}

export function optimisticSetDatedCompletion(
  items: HabitScheduleItem[],
  habitId: string,
  date: string,
  completed: boolean,
  logId: string,
  range: HabitListRange = {},
): HabitScheduleItem[] {
  const habit = findHabitInList(items, habitId)
  if (!habit) return items

  return optimisticPatchHabit(
    items,
    habitId,
    buildDatedCompletionPatch(habit, date, completed, logId, range),
  )
}

function buildDatedCompletionPatch(
  habit: HabitScheduleItem | HabitScheduleChild,
  date: string,
  completed: boolean,
  logId: string,
  range: HabitListRange,
): Partial<HabitScheduleItem> {
  const occurrence = {
    date,
    status: completed ? 'Completed' as const : 'Pending' as const,
    logId: completed ? logId : null,
  }
  const occurrenceIndex = habit.instances.findIndex((instance) => instance.date === date)
  const instances = occurrenceIndex >= 0
    ? habit.instances.map((instance, index) => index === occurrenceIndex ? occurrence : instance)
    : completed
      ? [...habit.instances, occurrence]
      : habit.instances

  return {
    isCompleted: completed,
    isLoggedInRange: isCompletedInRange(instances, range),
    instances,
  }
}
