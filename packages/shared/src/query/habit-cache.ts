import { buildCalendarDayMap } from '../utils/habits'
import { formatAPIDate, parseAPIDate } from '../utils/dates'
import type { CalendarDayEntry } from '../types/calendar'
import type { QueryClient } from '@tanstack/query-core'
import { replaceEqualDeep } from '@tanstack/query-core'
import type { HabitDetail, HabitDetailChild, HabitFullDetail, HabitScheduleItem, HabitsFilter, NormalizedHabit } from '../types/habit'
import { buildChildrenIndex, normalizeHabits } from '../utils/habit-normalization'
import { buildOptimisticSkipPatch, optimisticSetDatedCompletion, clearOptimisticSkipMarker, findHabitInList, findHabitInTree, getTomorrowDateString, optimisticPatchHabit, withChildren, type HabitTreeNode } from '../utils/habit-optimistic'
import type { HabitListSnapshots } from './keys'
import { gamificationKeys, habitKeys, profileKeys } from './keys'

/** The mutation key of every write that changes a habit list. */
export const habitListMutationKey = ['habits', 'list-write'] as const

interface HabitListRefetchFilters {
  queryKey?: typeof habitKeys.all | ReturnType<typeof habitKeys.lists>
  refetchType?: 'all'
}

interface HeldListRefetch {
  everyHabitQuery: boolean
  replaceInFlight: boolean
}

const heldRefetches = new WeakMap<QueryClient, { held: HeldListRefetch; done: Promise<void> }>()

function toHeld({ queryKey, refetchType }: HabitListRefetchFilters): HeldListRefetch {
  return { everyHabitQuery: queryKey !== undefined, replaceInFlight: refetchType === 'all' }
}

function refetchNow(queryClient: QueryClient, { everyHabitQuery, replaceInFlight }: HeldListRefetch): Promise<void> {
  if (everyHabitQuery && !replaceInFlight) return queryClient.invalidateQueries({ queryKey: habitKeys.all })
  const lists = queryClient.invalidateQueries({ queryKey: habitKeys.lists(), ...(replaceInFlight && { refetchType: 'all' as const }) })
  if (!everyHabitQuery) return lists
  const others = queryClient.invalidateQueries({ queryKey: habitKeys.all, predicate: ({ queryKey }) => queryKey[1] !== 'list' })
  return Promise.all([lists, others]).then(() => undefined)
}

function holdOrRefetch(queryClient: QueryClient, requested: HeldListRefetch): Promise<void> {
  const pending = heldRefetches.get(queryClient)
  if (pending) {
    pending.held.everyHabitQuery ||= requested.everyHabitQuery
    pending.held.replaceInFlight ||= requested.replaceInFlight
    return pending.done
  }
  if (countHabitListWrites(queryClient) === 0) return refetchNow(queryClient, requested)
  const done = waitForHabitListWrites(queryClient).then(() => {
    heldRefetches.delete(queryClient)
    return holdOrRefetch(queryClient, requested)
  })
  heldRefetches.set(queryClient, { held: requested, done })
  return done
}

export function countHabitListWrites(queryClient: QueryClient): number {
  return queryClient.isMutating({ mutationKey: habitListMutationKey })
}

/** Resolves when no write of a habit list runs. A write stays in the count until its own `onSettled` ends, so never await this there. */
export function waitForHabitListWrites(queryClient: QueryClient): Promise<void> {
  if (countHabitListWrites(queryClient) === 0) return Promise.resolve()
  return new Promise((resolve) => {
    const unsubscribe = queryClient.getMutationCache().subscribe(() => {
      if (countHabitListWrites(queryClient) > 0) return
      unsubscribe()
      resolve()
    })
  })
}

/**
 * Refetches the habit lists. An answer that the server gives while a write runs does not have that write, so the refetch
 * waits, and the last write to end makes one refetch for all: https://tkdodo.eu/blog/concurrent-optimistic-updates-in-react-query.
 * The promise ends with the refetch, so a write never awaits it in its own callbacks.
 */
export function refetchHabitLists(queryClient: QueryClient, filters: HabitListRefetchFilters = {}): Promise<void> {
  return holdOrRefetch(queryClient, toHeld(filters))
}

function includesDate(filters: HabitsFilter, date: string): boolean {
  if (!filters.dateFrom) return true
  return filters.dateFrom <= date && (!filters.dateTo || date <= filters.dateTo)
}

type HabitListFilters = HabitsFilter & { completeDay?: boolean }

const skippedHabitRows = new WeakMap<QueryClient, WeakMap<readonly unknown[], Map<string, HabitTreeNode>>>()

function refreshRetainedSkippedRows(queryClient: QueryClient): void {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (!items) continue
    const retained = skippedHabitRows.get(queryClient)?.get(key)
    for (const habitId of retained?.keys() ?? []) {
      const habit = findHabitInList(items, habitId)
      if (habit) retained?.set(habitId, habit)
    }
  }
}

function retainedSkippedRows(queryClient: QueryClient, key: readonly unknown[]): Map<string, HabitTreeNode> {
  let lists = skippedHabitRows.get(queryClient)
  if (!lists) {
    lists = new WeakMap<readonly unknown[], Map<string, HabitTreeNode>>()
    skippedHabitRows.set(queryClient, lists)
    queryClient.getQueryCache().subscribe(() => refreshRetainedSkippedRows(queryClient))
  }
  const rows = lists.get(key) ?? new Map<string, HabitTreeNode>()
  lists.set(key, rows)
  return rows
}

function listTotalCountKey(filters: HabitListFilters) {
  const countFilters = { ...filters }
  delete countFilters.completeDay
  return habitKeys.listTotalCount(countFilters)
}

function setCachedHabitList(
  queryClient: QueryClient,
  key: readonly unknown[],
  previous: HabitScheduleItem[],
  next: HabitScheduleItem[],
): void {
  const filters = key[2] as HabitListFilters | undefined
  if (filters?.completeDay === true && filters.dateFrom && filters.dateFrom === filters.dateTo) {
    const countKey = listTotalCountKey(filters)
    const count = queryClient.getQueryData<number>(countKey)
    if (count !== undefined) {
      const scheduledCount = (items: HabitScheduleItem[]) => items.filter((item) => !item.isGeneral).length
      queryClient.setQueryData(countKey, count + scheduledCount(next) - scheduledCount(previous))
    }
  }
  queryClient.setQueryData(key, next)
}

export function applyCachedHabitSkip(queryClient: QueryClient, habitId: string, date: string): void {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (!items || !includesDate(key[2] as HabitsFilter, date)) continue
    const habit = findHabitInList(items, habitId)
    if (!habit) continue
    retainedSkippedRows(queryClient, key).set(habitId, habit)
    setCachedHabitList(queryClient, key, items, optimisticPatchHabit(items, habitId, buildOptimisticSkipPatch(habit, date)))
  }
}

export function updateCachedHabitLists(
  queryClient: QueryClient,
  updater: (items: HabitScheduleItem[]) => HabitScheduleItem[],
): void {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (items) setCachedHabitList(queryClient, key, items, updater(items))
  }
}

export function clearCachedOptimisticSkip(
  queryClient: QueryClient,
  habitId: string,
  date: string,
): void {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (!items) continue
    const settled = clearOptimisticSkipMarker(items, habitId, date)
    if (settled !== items) setCachedHabitList(queryClient, key, items, settled)
  }
}

export function restoreCachedHabitLists(
  queryClient: QueryClient,
  snapshots: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[],
): void {
  for (const [key, items] of snapshots) {
    const current = queryClient.getQueryData<HabitScheduleItem[]>(key)
    if (!items) continue
    if (current) setCachedHabitList(queryClient, key, current, items)
    else queryClient.setQueryData(key, items)
  }
}

export function restoreCachedHabitSkip(
  queryClient: QueryClient,
  snapshots: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[],
  habitId: string,
  occurrence: { date: string; postponed: boolean },
): void {
  for (const [key, items] of snapshots) {
    if (!includesDate(key[2] as HabitsFilter, occurrence.date)) continue
    const current = queryClient.getQueryData<HabitScheduleItem[]>(key)
    if (!items || !current) continue
    setCachedHabitList(queryClient, key, current,
      restoreSkipBranch(current, items, habitId, occurrence, skippedHabitRows.get(queryClient)?.get(key)))
  }
  clearCachedOptimisticSkip(queryClient, habitId, occurrence.date)
}

function reverseSkippedOccurrence<T extends HabitTreeNode>(
  current: T,
  previous: T,
  { date, postponed }: { date: string; postponed: boolean },
): T {
  const occurrencePresent = current.scheduledDates?.includes(date) || current.instances.some((instance) => instance.date === date)
  const postponedDate = postponed ? getTomorrowDateString(date) : null
  const hasLaterLog = current.instances.some((instance) => instance.date === postponedDate &&
    (instance.status === 'Completed' || instance.logId !== null))
  const removedDate = hasLaterLog ? null : postponedDate
  const scheduledDates = [...new Set([
    ...(current.scheduledDates ?? []).filter((scheduled) => scheduled !== removedDate),
    ...(previous.scheduledDates ?? []).filter((scheduled) => scheduled === date),
  ])].sort((first, second) => first.localeCompare(second))
  const instances = current.instances.filter((instance) => instance.date !== removedDate)
  for (const instance of previous.instances.filter((instance) => instance.date === date)) {
    if (!instances.some((currentInstance) => currentInstance.date === date)) instances.push(instance)
  }
  const dueDate = postponed && current.dueDate === postponedDate ? previous.dueDate
    : scheduledDates.filter((scheduled) => scheduled <= current.dueDate)[0] ?? current.dueDate
  return {
    ...current,
    dueDate,
    scheduledDates,
    instances: instances.sort((first, second) => first.date.localeCompare(second.date)),
    isOverdue: dueDate === previous.dueDate && dueDate === date ? previous.isOverdue : current.isOverdue,
    ...(current.isFlexible && current.flexibleTarget != null && !occurrencePresent
      ? { flexibleTarget: current.flexibleTarget + 1 } : {}),
  }
}

function restoreSkipBranch<T extends HabitTreeNode>(
  current: T[], previous: T[], habitId: string, occurrence: { date: string; postponed: boolean },
  retained: ReadonlyMap<string, HabitTreeNode> | undefined,
): T[] {
  const restored = [...current]
  for (const [index, original] of previous.entries()) {
    if (!findHabitInTree(original, habitId)) continue
    const item = restored.find((entry) => entry.id === original.id)
    if (!item) {
      restored.splice(Math.min(index, restored.length), 0, original.id === habitId
        ? reverseSkippedOccurrence({ ...original, scheduledDates: [], instances: [],
          flexibleTarget: original.flexibleTarget == null ? original.flexibleTarget : original.flexibleTarget - 1,
          ...retained?.get(habitId) }, original, occurrence)
        : withChildren(original, restoreSkipBranch([], original.children, habitId, occurrence, retained)))
      continue
    }
    const currentIndex = restored.indexOf(item)
    restored[currentIndex] = item.id === habitId ? reverseSkippedOccurrence(item, original, occurrence)
      : withChildren(item, restoreSkipBranch(item.children, original.children, habitId, occurrence, retained))
  }
  return restored
}

export function updateHabitListsForDate(
  queryClient: QueryClient,
  date: string,
  updater: (items: HabitScheduleItem[]) => HabitScheduleItem[],
  options: { includeUnfiltered?: boolean } = {},
): void {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (options.includeUnfiltered === false && !(key[2] as HabitsFilter).dateFrom) continue
    if (!items || !includesDate(key[2] as HabitsFilter, date)) continue
    setCachedHabitList(queryClient, key, items, updater(items))
  }
}

function findTodayHabitList(queryClient: QueryClient, date: string, requireFresh: boolean): HabitScheduleItem[] | undefined {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    const filters = key[2] as HabitListFilters
    if (filters.completeDay === true && filters.dateFrom === date && filters.dateTo === date && filters.includeOverdue === true &&
      !filters.search && !filters.frequencyUnit && !filters.tagIds?.length &&
      filters.page === undefined && filters.isCompleted === undefined &&
      filters.isGeneral === undefined && items) {
      if (requireFresh && queryClient.getQueryState(key)?.isInvalidated !== false) continue
      const totalCount = queryClient.getQueryData<number>(listTotalCountKey(filters))
      const scheduledCount = items.filter((item) => !item.isGeneral).length
      if (totalCount === undefined ? scheduledCount < (filters.pageSize ?? 50) : totalCount === scheduledCount) {
        return items
      }
    }
  }
  return undefined
}

export function getTodayHabitList(queryClient: QueryClient, date: string): HabitScheduleItem[] | undefined {
  return findTodayHabitList(queryClient, date, false)
}

export function getCachedCalendarDayMap(queryClient: QueryClient, from: string, to: string): Map<string, CalendarDayEntry[]> {
  const dayMap = new Map<string, CalendarDayEntry[]>()
  const date = parseAPIDate(from)
  while (formatAPIDate(date) <= to) {
    const day = formatAPIDate(date)
    const habits = getTodayHabitList(queryClient, day)
    if (habits) dayMap.set(day, buildCalendarDayMap({ habits, logs: {} }, { from: day, to: day }).get(day) ?? [])
    date.setDate(date.getDate() + 1)
  }
  return dayMap
}

export function checkTodayAllDoneOrDefer(
  queryClient: QueryClient,
  today: string,
  loggedDate: string | undefined,
  hadPendingListRefetch: boolean,
  check: (habitsById: Map<string, NormalizedHabit>, childrenByParent: Map<string, string[]>, date: string) => void,
): boolean {
  if (loggedDate && loggedDate !== today) return false
  if (hadPendingListRefetch || countHabitListWrites(queryClient) > 1 || queryClient.isFetching({ queryKey: habitKeys.lists() }) > 0) return true
  const items = getTodayHabitList(queryClient, today)
  if (!items) return true
  const normalized = normalizeHabits(items)
  check(normalized, buildChildrenIndex(normalized), today)
  return false
}

/** Refetches every habit list, replacing a fetch already in flight, since one that began before a log settled can return the unlogged row. */
export async function getTodayHabitListAfterRefetch(
  queryClient: QueryClient,
  date: string,
): Promise<HabitScheduleItem[] | undefined> {
  await refetchHabitLists(queryClient, { refetchType: 'all' })
  return findTodayHabitList(queryClient, date, true)
}

export function deduplicateHabitList(items: HabitScheduleItem[]): HabitScheduleItem[] {
  return Array.from(new Map(items.map((item) => [item.id, item])).values())
}

export function invalidateHabitDependents(queryClient: QueryClient, habitId: string, includeLists = true): void {
  if (includeLists) void refetchHabitLists(queryClient)
  void queryClient.invalidateQueries({ queryKey: habitKeys.searches() })
  void queryClient.invalidateQueries({ queryKey: habitKeys.detail(habitId) })
  void queryClient.invalidateQueries({ queryKey: habitKeys.fullDetail(habitId) })
  void queryClient.invalidateQueries({ queryKey: habitKeys.logs(habitId) })
  void queryClient.invalidateQueries({ queryKey: habitKeys.metrics(habitId) })
  void queryClient.invalidateQueries({ queryKey: habitKeys.calendarPrefix() })
  void queryClient.invalidateQueries({ queryKey: habitKeys.summaryPrefix() })
  void queryClient.invalidateQueries({ queryKey: habitKeys.retrospectivePrefix() })
  void queryClient.invalidateQueries({ queryKey: gamificationKeys.recapPrefix() })
}

export function invalidateDerivedHabitLogQueries(queryClient: QueryClient): void {
  for (const queryKey of [
    habitKeys.details(),
    habitKeys.fullDetails(),
    habitKeys.logsPrefix(),
    habitKeys.metricsPrefix(),
    profileKeys.all,
    gamificationKeys.all,
  ]) void queryClient.invalidateQueries({ queryKey })
}

export function rollbackDatedHabitLists(
  queryClient: QueryClient,
  previousLists: HabitListSnapshots,
  habitId: string,
  date: string,
  optimisticLogId: string,
): void {
  for (const [key, previousItems] of previousLists) {
    const previousHabit = previousItems && findHabitInList(previousItems, habitId)
    if (!previousHabit) continue
    const previousOccurrence = previousHabit.instances.find((instance) => instance.date === date)

    queryClient.setQueryData<HabitScheduleItem[]>(key, (currentItems) => {
      if (!currentItems) return currentItems
      const currentHabit = findHabitInList(currentItems, habitId)
      const currentOccurrence = currentHabit?.instances.find((instance) => instance.date === date)
      const previousCompleted = previousOccurrence?.status === 'Completed'
      const patchStillApplied = previousCompleted
        ? currentOccurrence?.status !== 'Completed'
        : currentOccurrence?.logId === optimisticLogId
      if (!patchStillApplied) return currentItems

      const restoredItems = optimisticSetDatedCompletion(
        currentItems,
        habitId,
        date,
        previousCompleted,
        previousOccurrence?.logId ?? '',
      )
      const restoredHabit = findHabitInList(restoredItems, habitId)
      if (restoredHabit && previousHabit.isLoggedInRange === undefined) {
        delete restoredHabit.isLoggedInRange
      }
      return restoredItems
    })
  }
}

export type HabitDetailSnapshots = readonly (readonly [readonly unknown[], HabitDetail | undefined])[]

export type HabitDetailUpdates = readonly {
  queryKey: readonly unknown[]
  previous: HabitDetail | HabitFullDetail
  optimistic: HabitDetail | HabitFullDetail
}[]

export function restoreCachedHabitDetails(queryClient: QueryClient, updates: HabitDetailUpdates): void {
  for (const { queryKey, previous, optimistic } of updates) {
    try {
      if (queryClient.getQueryData(queryKey) === optimistic) {
        queryClient.setQueryData(queryKey, previous)
      } else {
        void queryClient.invalidateQueries({ queryKey, exact: true })
      }
    } catch {
      void queryClient.invalidateQueries({ queryKey, exact: true })
    }
  }
}

function findDetailChild(habit: HabitDetailChild, id: string): HabitDetailChild | undefined {
  if (habit.id === id) return habit
  for (const child of habit.children) {
    const found = findDetailChild(child, id)
    if (found) return found
  }
  return undefined
}

export function findCachedHabitDetail(queryClient: QueryClient, id: string): HabitDetailChild | undefined {
  const details = queryClient.getQueriesData<HabitDetail>({ queryKey: habitKeys.details() }).flatMap(([, detail]) => detail ? [detail] : [])
  const fullDetails = queryClient.getQueriesData<HabitFullDetail>({ queryKey: habitKeys.fullDetails() }).flatMap(([, detail]) => detail ? [detail.habit] : [])
  for (const detail of [...details, ...fullDetails]) {
    const found = findDetailChild(detail, id)
    if (found) return found
  }
  for (const [, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    const found = items && findHabitInList(items, id)
    if (found) return found
  }
  return undefined
}

export function updateCachedHabitDetails(
  queryClient: QueryClient,
  updater: (habit: HabitDetailChild) => Partial<HabitDetail>,
  parentChange?: { habitId: string; parentId: string | null },
): HabitDetailUpdates {
  const source = parentChange ? findCachedHabitDetail(queryClient, parentChange.habitId) : undefined

  function updateBranch<T extends HabitDetailChild>(habit: T): T {
    const children = habit.children.filter((child) => !parentChange || child.id !== parentChange.habitId).map(updateBranch)
    if (parentChange && source && habit.id === parentChange.parentId) {
      children.push({ ...source, ...updater(source), children: source.children })
    }
    return { ...habit, ...updater(habit), children }
  }
  const updates: Array<HabitDetailUpdates[number]> = []
  const entries: Array<[readonly unknown[], HabitDetail | HabitFullDetail | undefined]> = [
    ...queryClient.getQueriesData<HabitDetail>({ queryKey: habitKeys.details() }),
    ...(parentChange ? queryClient.getQueriesData<HabitFullDetail>({ queryKey: habitKeys.fullDetails() }) : []),
  ]
  for (const [queryKey, previous] of entries) {
    if (!previous) continue
    const next = replaceEqualDeep(previous, 'habit' in previous
      ? { ...previous, habit: updateBranch(previous.habit) } : updateBranch(previous))
    if (next === previous) continue
    const optimistic = queryClient.setQueryData<HabitDetail | HabitFullDetail>(queryKey, next)
    if (optimistic) updates.push({ queryKey, previous, optimistic })
  }
  return updates
}

export function invalidateBulkMoveParentQueries(queryClient: QueryClient): void {
  void refetchHabitLists(queryClient, { queryKey: habitKeys.all })
}

export function invalidateHabitParentDetails(queryClient: QueryClient, updates: HabitDetailUpdates | undefined, habitId: string): void {
  for (const { queryKey } of updates ?? []) {
    if (queryKey[2] !== habitId) void queryClient.invalidateQueries({ queryKey, exact: true })
  }
}
