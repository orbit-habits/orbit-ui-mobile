import { buildCalendarDayMap } from '../utils/habits'
import { formatAPIDate, parseAPIDate } from '../utils/dates'
import type { CalendarDayEntry } from '../types/calendar'
import type { InvalidateQueryFilters, QueryClient, QueryKey, RefetchOptions } from '@tanstack/query-core'
import { partialMatchKey, replaceEqualDeep } from '@tanstack/query-core'
import type { HabitDetail, HabitDetailChild, HabitScheduleItem, HabitsFilter, NormalizedHabit } from '../types/habit'
import { buildChildrenIndex, normalizeHabits } from '../utils/habit-normalization'
import { hasOpenHabitOnDate } from '../utils/all-done'
import { HABIT_LIST_PAGE_SIZE } from '../utils/habit-list-pagination-core'
import { removeHabitDetailChild } from '../utils/habit-detail-flow'
import { restoreDeletedHabits } from '../utils/habit-delete-restore'
import { buildOptimisticSkipPatch, clearOptimisticSkipMarkers, findHabitInList, findHabitsInList, optimisticSkipMarker, getTomorrowDateString, isCompletedInRange, optimisticPatchHabit, optimisticPatchHabits, withChildren, type HabitSkip, type HabitTreeNode } from '../utils/habit-optimistic'
import type { HabitListSnapshots } from './keys'
import { gamificationKeys, habitKeys, profileKeys } from './keys'

/** The mutation key of every write that changes a habit list. */
export const habitListMutationKey = ['habits', 'list-write'] as const

export type HabitListClient = Pick<QueryClient, 'cancelQueries' | 'invalidateQueries' | 'refetchQueries' | 'isMutating' | 'getMutationCache'>

interface HabitListRefetchFilters {
  queryKey?: typeof habitKeys.all | ReturnType<typeof habitKeys.lists>
  refetchType?: 'all'
}

interface HeldListRefetch {
  everyHabitQuery: boolean
  replaceInFlight: boolean
}

const heldRefetches = new WeakMap<HabitListClient, { held: HeldListRefetch; done: Promise<void> }>()

function toHeld({ queryKey, refetchType }: HabitListRefetchFilters): HeldListRefetch {
  return { everyHabitQuery: queryKey !== undefined, replaceInFlight: refetchType === 'all' }
}

/**
 * Marks each matched query stale and refetches each one that can fetch, with or without an observer. A restore or
 * `setQueryData` writes a query with no query function, and a forced fetch of it rejects with `Missing queryFn`:
 * https://tanstack.com/query/latest/docs/reference/QueryClient#queryclientrefetchqueries
 */
export function refetchFetchableQueries(
  queryClient: Pick<QueryClient, 'invalidateQueries' | 'refetchQueries'>,
  queryKey: QueryKey,
  options?: RefetchOptions,
): Promise<void> {
  void queryClient.invalidateQueries({ queryKey, refetchType: 'none' })
  return queryClient.refetchQueries(
    { queryKey, predicate: (query) => query.options.queryFn !== undefined || query.getObserversCount() > 0 },
    options,
  )
}

function refetchNow(queryClient: HabitListClient, { everyHabitQuery, replaceInFlight }: HeldListRefetch): Promise<void> {
  if (everyHabitQuery && !replaceInFlight) return invalidateHabitFamily(queryClient, habitKeys.all)
  const lists = replaceInFlight
    ? refetchFetchableQueries(queryClient, habitKeys.lists())
    : queryClient.invalidateQueries({ queryKey: habitKeys.lists() })
  if (!everyHabitQuery) return lists
  return Promise.all([lists, invalidateHabitsBesideLists(queryClient)]).then(() => undefined)
}

function holdOrRefetch(queryClient: HabitListClient, requested: HeldListRefetch): Promise<void> {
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

export function countHabitListWrites(queryClient: HabitListClient): number {
  return queryClient.isMutating({ mutationKey: habitListMutationKey })
}

/** Resolves when no write of a habit list runs. A write stays in the count until its own `onSettled` ends, so never await this there. */
export function waitForHabitListWrites(queryClient: HabitListClient): Promise<void> {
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
export function refetchHabitLists(queryClient: HabitListClient, filters: HabitListRefetchFilters = {}): Promise<void> {
  return holdOrRefetch(queryClient, toHeld(filters))
}

function habitOfWrite(variables: unknown): unknown {
  const { habitId, input } = (variables ?? {}) as { habitId?: unknown; input?: { habitId?: unknown } }
  return habitId ?? input?.habitId
}

/** Refetches the page of a habit after the last write of that habit ends, because an earlier answer does not have the later writes. */
export function refetchHabitDetails(queryClient: HabitListClient, habitId: string): void {
  const writes = () => queryClient.isMutating({ mutationKey: habitListMutationKey, predicate: (mutation) => habitOfWrite(mutation.state.variables) === habitId })
  const refetch = () => {
    void queryClient.invalidateQueries({ queryKey: habitKeys.detail(habitId) })
  }
  if (writes() <= 1) { refetch(); return }
  const unsubscribe = queryClient.getMutationCache().subscribe(() => {
    if (writes() > 0) return
    unsubscribe()
    refetch()
  })
}

function includesDate(filters: HabitsFilter, date: string): boolean {
  if (!filters.dateFrom) return true
  return filters.dateFrom <= date && (!filters.dateTo || date <= filters.dateTo)
}

type HabitListFilters = HabitsFilter & { completeDay?: boolean }

const skippedHabitRows = new WeakMap<QueryClient, WeakMap<readonly unknown[], Map<string, HabitTreeNode>>>()

function refreshRetainedSkippedRows(retained: Map<string, HabitTreeNode> | undefined, items: unknown): void {
  if (!retained?.size || !Array.isArray(items)) return
  for (const [habitId, habit] of findHabitsInList(items as HabitScheduleItem[], retained.keys())) retained.set(habitId, habit)
}

function retainedSkippedRows(queryClient: QueryClient, key: readonly unknown[]): Map<string, HabitTreeNode> {
  let lists = skippedHabitRows.get(queryClient)
  if (!lists) {
    const rowsOfLists = new WeakMap<readonly unknown[], Map<string, HabitTreeNode>>()
    const readItems = new WeakMap<readonly unknown[], unknown>()
    lists = rowsOfLists
    skippedHabitRows.set(queryClient, lists)
    queryClient.getQueryCache().subscribe(({ query }) => {
      const key = query.queryKey as readonly unknown[]
      const items: unknown = query.state.data
      if (!rowsOfLists.has(key) || readItems.get(key) === items) return
      readItems.set(key, items)
      refreshRetainedSkippedRows(rowsOfLists.get(key), items)
    })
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

/** Shows many skips with one walk and one write of each cached list. */
export function applyCachedHabitSkips(queryClient: QueryClient, skips: readonly HabitSkip[]): void {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (!items) continue
    const listed = skips.filter(({ date }) => includesDate(key[2] as HabitsFilter, date))
    const habits = findHabitsInList(items, listed.map(({ habitId }) => habitId))
    if (habits.size === 0) continue
    const retained = retainedSkippedRows(queryClient, key)
    const patches = new Map<string, Partial<HabitScheduleItem>>()
    for (const { habitId, date, toDate, today } of listed) {
      const habit = habits.get(habitId)
      if (!habit) continue
      retained.set(habitId, habit)
      const patch = buildOptimisticSkipPatch(habit, date, toDate, today)
      habits.set(habitId, { ...habit, ...patch })
      patches.set(habitId, { ...patches.get(habitId), ...patch })
    }
    setCachedHabitList(queryClient, key, items, optimisticPatchHabits(items, patches))
  }
}

export function applyCachedHabitSkip(queryClient: QueryClient, habitId: string, date: string): void {
  applyCachedHabitSkips(queryClient, [{ habitId, date }])
}

export function updateCachedHabitLists(
  queryClient: QueryClient,
  updater: (items: HabitScheduleItem[]) => HabitScheduleItem[],
): void {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (items) setCachedHabitList(queryClient, key, items, updater(items))
  }
}

export function clearCachedOptimisticSkips(queryClient: QueryClient, skips: readonly HabitSkip[]): void {
  if (skips.length === 0) return
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (!items) continue
    const settled = clearOptimisticSkipMarkers(items, skips)
    if (settled !== items) setCachedHabitList(queryClient, key, items, settled)
  }
}

export function clearCachedOptimisticSkip(queryClient: QueryClient, habitId: string, date: string): void {
  clearCachedOptimisticSkips(queryClient, [{ habitId, date }])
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

export interface SkippedOccurrence {
  date: string
  postponed: boolean
  toDate?: string
}

/** Gives many skipped habits back with one walk and one write of each list of the snapshot. */
export function restoreCachedHabitSkips(
  queryClient: QueryClient,
  snapshots: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[],
  skips: readonly (HabitSkip & SkippedOccurrence)[],
): void {
  if (skips.length === 0) return
  for (const [key, items] of snapshots) {
    const occurrences = new Map<string, SkippedOccurrence[]>()
    for (const { habitId, date, postponed, toDate } of skips) {
      if (includesDate(key[2] as HabitsFilter, date)) {
        occurrences.set(habitId, [...occurrences.get(habitId) ?? [], { date, postponed, ...(toDate ? { toDate } : {}) }])
      }
    }
    const current = queryClient.getQueryData<HabitScheduleItem[]>(key)
    if (!items || !current || occurrences.size === 0) continue
    const restored = restoreSkipBranch(current, items, occurrences, skippedHabitRows.get(queryClient)?.get(key))
    if (restored !== current) setCachedHabitList(queryClient, key, current, restored)
  }
  clearCachedOptimisticSkips(queryClient, skips)
}

export function restoreCachedHabitSkip(
  queryClient: QueryClient,
  snapshots: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[],
  habitId: string,
  occurrence: SkippedOccurrence,
): void {
  restoreCachedHabitSkips(queryClient, snapshots, [{ habitId, ...occurrence }])
}

function reverseSkippedOccurrence<T extends HabitTreeNode>(
  current: T,
  previous: T,
  { date, postponed, toDate }: SkippedOccurrence,
): T {
  const occurrencePresent = current.scheduledDates?.includes(date) || current.instances.some((instance) => instance.date === date)
  const movedTarget = toDate ?? (postponed ? getTomorrowDateString(date) : null)
  const targetWasInPrevious = toDate !== undefined && (
    (previous.scheduledDates?.includes(toDate) ?? false) ||
    previous.instances.some((instance) => instance.date === toDate)
  )
  const hasLaterLog = movedTarget !== null && current.instances.some((instance) => instance.date === movedTarget &&
    (instance.status === 'Completed' || instance.logId !== null))
  const removedDate = hasLaterLog || targetWasInPrevious ? null : movedTarget
  const shouldRestoreDate = (candidate: string) => (toDate ? candidate >= date && candidate < toDate : candidate === date)
  const scheduledDates = [...new Set([
    ...(current.scheduledDates ?? []).filter((scheduled) => scheduled !== removedDate),
    ...(previous.scheduledDates ?? []).filter(shouldRestoreDate),
  ])].sort((first, second) => first.localeCompare(second))
  const instances = current.instances.filter((instance) => instance.date !== removedDate)
  for (const instance of previous.instances.filter((instance) => shouldRestoreDate(instance.date))) {
    if (!instances.some((currentInstance) => currentInstance.date === instance.date)) instances.push(instance)
  }
  const dueDate = (toDate !== undefined || postponed) && current.dueDate === movedTarget ? previous.dueDate
    : scheduledDates.filter((scheduled) => scheduled <= current.dueDate)[0] ?? current.dueDate
  return {
    ...current,
    dueDate,
    scheduledDates,
    instances: instances.sort((first, second) => first.date.localeCompare(second.date)),
    isOverdue: dueDate === previous.dueDate && dueDate <= date ? previous.isOverdue : current.isOverdue,
    ...(current.isSkippedOnDate ? { isSkippedOnDate: previous.isSkippedOnDate } : {}),
    ...(!toDate && current.isFlexible && current.flexibleTarget != null && !occurrencePresent
      ? { flexibleTarget: current.flexibleTarget + 1 } : {}),
  }
}

type SkippedOccurrences = ReadonlyMap<string, readonly SkippedOccurrence[]>

function holdsSkippedHabit(node: HabitTreeNode, occurrences: SkippedOccurrences): boolean {
  return occurrences.has(node.id) || node.children.some((child) => holdsSkippedHabit(child, occurrences))
}

function restoreSkipNode<T extends HabitTreeNode>(
  item: T | undefined, original: T, occurrences: SkippedOccurrences, retained: ReadonlyMap<string, HabitTreeNode> | undefined,
): T {
  const skipped = occurrences.get(original.id)
  if (!skipped) return withChildren(item ?? original, restoreSkipBranch(item?.children ?? [], original.children, occurrences, retained))
  const decrementedFlexible = skipped.some((occurrence) => !occurrence.toDate)
  const start: T = item ?? { ...original, scheduledDates: [], instances: [],
    flexibleTarget: original.flexibleTarget == null || !decrementedFlexible ? original.flexibleTarget : original.flexibleTarget - 1,
    ...retained?.get(original.id) }
  const restored = skipped.reduce<T>((node, occurrence) => reverseSkippedOccurrence(node, original, occurrence), start)
  return original.children.some((child) => holdsSkippedHabit(child, occurrences))
    ? withChildren(restored, restoreSkipBranch(restored.children, original.children, occurrences, retained)) : restored
}

function restoreSkipBranch<T extends HabitTreeNode>(
  current: T[], previous: T[], occurrences: SkippedOccurrences, retained: ReadonlyMap<string, HabitTreeNode> | undefined,
): T[] {
  const places = new Map(current.map((item, place) => [item.id, place]))
  const restored = [...current]
  const missing: { index: number; node: T }[] = []
  for (const [index, original] of previous.entries()) {
    if (!holdsSkippedHabit(original, occurrences)) continue
    const place = places.get(original.id)
    const node = restoreSkipNode(place === undefined ? undefined : current[place], original, occurrences, retained)
    if (place === undefined) missing.push({ index, node })
    else restored[place] = node
  }
  for (const { index, node } of missing) restored.splice(Math.min(index, restored.length), 0, node)
  return missing.length === 0 && restored.every((node, place) => node === current[place]) ? current : restored
}

export function updateHabitListsForDate(
  queryClient: QueryClient,
  date: string,
  updater: (items: HabitScheduleItem[], filters: HabitsFilter) => HabitScheduleItem[],
  options: { includeUnfiltered?: boolean } = {},
): void {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    if (options.includeUnfiltered === false && !(key[2] as HabitsFilter).dateFrom) continue
    if (!items || !includesDate(key[2] as HabitsFilter, date)) continue
    setCachedHabitList(queryClient, key, items, updater(items, key[2] as HabitsFilter))
  }
}

function isTodayHabitListKey(filters: HabitListFilters, date: string): boolean {
  return filters.completeDay === true && filters.dateFrom === date && filters.dateTo === date && filters.includeOverdue === true &&
    !filters.search && !filters.frequencyUnit && !filters.tagIds?.length &&
    filters.page === undefined && filters.isCompleted === undefined && filters.isGeneral === undefined
}

function findTodayHabitList(queryClient: QueryClient, date: string, requireFresh: boolean, allowPartial = false): HabitScheduleItem[] | undefined {
  for (const [key, items] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
    const filters = key[2] as HabitListFilters
    if (!items || !isTodayHabitListKey(filters, date)) continue
    if (requireFresh && queryClient.getQueryState(key)?.isInvalidated !== false) continue
    if (allowPartial) return items
    const totalCount = queryClient.getQueryData<number>(listTotalCountKey(filters))
    const scheduledCount = items.filter((item) => !item.isGeneral).length
    if (totalCount === undefined ? scheduledCount < (filters.pageSize ?? HABIT_LIST_PAGE_SIZE) : totalCount === scheduledCount) {
      return items
    }
  }
  return undefined
}

export function getTodayHabitList(queryClient: QueryClient, date: string): HabitScheduleItem[] | undefined {
  return findTodayHabitList(queryClient, date, false)
}

/** The cached list of the day even when a page of it is missing: a missing page can only hide a habit that is open, never make an open day look done. */
export function getPartialTodayHabitList(queryClient: QueryClient, date: string): HabitScheduleItem[] | undefined {
  return findTodayHabitList(queryClient, date, false, true)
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
  if (!items) return getPartialTodayHabitList(queryClient, today) !== undefined
  if (hasOpenHabitOnDate(items, today)) return false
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

export type ShownQuery = NonNullable<InvalidateQueryFilters['predicate']>

/** The query keys of each screen that stays mounted while another screen shows. */
export const offScreenQueryKeys = new Set<readonly QueryKey[]>()

const showsOnScreen: ShownQuery = ({ queryKey }) =>
  partialMatchKey(queryKey, habitKeys.lists()) || ![...offScreenQueryKeys].flat().some((prefix) => partialMatchKey(queryKey, prefix))

/** The queries that a log reads at once. The shell holds the gamification profile and shows none of it, and `applyHabitLogSuccess` reads it when a log changes it. */
export function showsAfterHabitLog(): ShownQuery {
  return (query) => showsOnScreen(query) && !partialMatchKey(query.queryKey, gamificationKeys.profile())
}

/** Invalidates one family: every query of the family goes stale, and only a mounted one that the screen shows reads now. A covered tab reads its own when it comes back: https://tanstack.com/query/v5/docs/reference/QueryClient#queryclientinvalidatequeries */
export function invalidateHabitFamily(queryClient: Pick<QueryClient, 'cancelQueries' | 'invalidateQueries'>, queryKey: QueryKey, isShown: ShownQuery = showsOnScreen): Promise<void> {
  if (isShown === showsOnScreen && offScreenQueryKeys.size === 0) return queryClient.invalidateQueries({ queryKey })
  // WHY: a read of a covered tab that began before the write ends after it, and its old answer would count as fresh when the tab comes back. https://tanstack.com/query/v5/docs/framework/react/guides/query-cancellation
  void queryClient.cancelQueries({ queryKey, predicate: (query) => !showsOnScreen(query) })
  void queryClient.invalidateQueries({ queryKey, refetchType: 'none' })
  return queryClient.invalidateQueries({ queryKey, predicate: isShown })
}

/** Invalidates every habit query that is not a list, for a caller that refetches the lists on its own. It leaves the lists as they are, because a list that goes stale during its read is read again. */
export function invalidateHabitsBesideLists(queryClient: Pick<QueryClient, 'cancelQueries' | 'invalidateQueries'>): Promise<void> {
  const isBesideLists: ShownQuery = ({ queryKey }) => queryKey[1] !== 'list'
  void queryClient.cancelQueries({ queryKey: habitKeys.all, predicate: (query) => !showsOnScreen(query) })
  void queryClient.invalidateQueries({ queryKey: habitKeys.all, refetchType: 'none', predicate: isBesideLists })
  return queryClient.invalidateQueries({ queryKey: habitKeys.all, predicate: (query) => isBesideLists(query) && showsOnScreen(query) })
}

export function invalidateHabitDependents(queryClient: QueryClient, habitId: string, includeLists = true, isShown?: ShownQuery): void {
  if (includeLists) void refetchHabitLists(queryClient)
  void queryClient.invalidateQueries({ queryKey: habitKeys.searches() })
  void queryClient.invalidateQueries({ queryKey: habitKeys.detail(habitId) })
  void queryClient.invalidateQueries({ queryKey: habitKeys.summaryPrefix() })
  for (const queryKey of [
    habitKeys.logs(habitId),
    habitKeys.metrics(habitId),
    habitKeys.calendarPrefix(),
    habitKeys.retrospectivePrefix(),
    gamificationKeys.recapPrefix(),
  ]) void invalidateHabitFamily(queryClient, queryKey, isShown)
}

export function invalidateDerivedHabitLogQueries(queryClient: QueryClient, isShown?: ShownQuery): void {
  for (const queryKey of [habitKeys.details(), profileKeys.all]) void queryClient.invalidateQueries({ queryKey })
  for (const queryKey of [habitKeys.logsPrefix(), habitKeys.metricsPrefix(), gamificationKeys.all]) void invalidateHabitFamily(queryClient, queryKey, isShown)
}

function isDatedCompletionApplied(habit: HabitTreeNode, date: string, intent: 'log' | 'unlog', optimisticLogId: string): boolean {
  const occurrence = habit.instances.find((instance) => instance.date === date)
  if (intent === 'log') return occurrence?.logId === optimisticLogId
  return occurrence ? occurrence.status !== 'Completed' : !habit.isCompleted
}

/** Restores one occurrence of the failed habit, in each list that its optimistic write reached, while that write still shows: a newer write of any habit stays. A write with no `date` also reached the lists that have no date filter (https://tkdodo.eu/blog/concurrent-optimistic-updates-in-react-query). */
export function rollbackDatedHabitLists(
  queryClient: QueryClient,
  { previousLists, occurrenceDate, optimisticLogId }: { previousLists: HabitListSnapshots; occurrenceDate: string; optimisticLogId: string },
  { habitId, date, intent }: { habitId: string; date?: string; intent: 'log' | 'unlog' },
): void {
  for (const [key, previousItems] of previousLists) {
    const filters = key[2] as HabitsFilter
    if ((date && !filters.dateFrom) || !includesDate(filters, occurrenceDate)) continue
    const previousHabit = previousItems && findHabitInList(previousItems, habitId)
    if (!previousHabit) continue
    const previousOccurrence = previousHabit.instances.find((instance) => instance.date === occurrenceDate)

    queryClient.setQueryData<HabitScheduleItem[]>(key, (currentItems) => {
      const currentHabit = currentItems && findHabitInList(currentItems, habitId)
      if (!currentItems || !currentHabit || !isDatedCompletionApplied(currentHabit, occurrenceDate, intent, optimisticLogId)) return currentItems
      const instances = currentHabit.instances.flatMap((instance) => instance.date !== occurrenceDate ? [instance] : previousOccurrence ? [previousOccurrence] : [])
      if (previousOccurrence && !instances.includes(previousOccurrence)) instances.push(previousOccurrence)
      const completedBefore = isCompletedInRange(previousHabit.instances, filters)
      const restoredItems = optimisticPatchHabit(currentItems, habitId, {
        isCompleted: previousHabit.isCompleted,
        isLoggedInRange: isCompletedInRange(instances, filters) || (!completedBefore && previousHabit.isLoggedInRange === true),
        instances,
      })
      const restoredHabit = findHabitInList(restoredItems, habitId)
      if (restoredHabit && previousHabit.isLoggedInRange === undefined) {
        delete restoredHabit.isLoggedInRange
      }
      return restoredItems
    })
  }
}

/** Restores the fields that the optimistic skip of one habit wrote, in each list where that skip still shows, so a newer write of another habit or another day stays. */
export function rollbackCachedHabitSkip(
  queryClient: QueryClient,
  previousLists: HabitListSnapshots,
  habitId: string,
  date: string,
): void {
  for (const [key, previousItems] of previousLists) {
    const previous = previousItems && findHabitInList(previousItems, habitId)
    const current = queryClient.getQueryData<HabitScheduleItem[]>(key)
    const skipped: (HabitTreeNode & { [optimisticSkipMarker]?: string }) | null | undefined = current && findHabitInList(current, habitId)
    if (!previous || !current || skipped?.[optimisticSkipMarker] !== date) continue
    const { dueDate, scheduledDates, isOverdue, flexibleTarget } = previous
    const instances = [
      ...previous.instances.map((instance) => skipped.instances.find((newer) => newer.date === instance.date) ?? instance),
      ...skipped.instances.filter((newer) => newer.logId !== null && !previous.instances.some((instance) => instance.date === newer.date)),
    ]
    setCachedHabitList(queryClient, key, current, clearOptimisticSkipMarkers(
      optimisticPatchHabit(current, habitId, { dueDate, scheduledDates, instances, isOverdue, flexibleTarget }), [{ habitId, date }]))
  }
}

/** True when the cached value still equals the value that an optimistic write put there. */
export function isCachedValueUnchanged(current: unknown, written: unknown): boolean {
  return replaceEqualDeep(current, written) === current
}

/** Restores the fields that the optimistic edit of one habit wrote, in each list, only while a field still holds the value of that edit, so a newer write of any habit or field stays. */
export function rollbackCachedHabitPatch(
  queryClient: QueryClient,
  previousLists: HabitListSnapshots,
  habitId: string,
  patch: Partial<HabitScheduleItem>,
): void {
  const written = Object.entries(patch)
  for (const [key, previousItems] of previousLists) {
    const previous: Record<string, unknown> | null | undefined = previousItems && findHabitInList(previousItems, habitId)
    const current = queryClient.getQueryData<HabitScheduleItem[]>(key)
    const edited: Record<string, unknown> | null | undefined = current && findHabitInList(current, habitId)
    if (!previous || !current || !edited) continue
    const restored = Object.fromEntries(written.filter(([field, value]) => isCachedValueUnchanged(edited[field], value)).map(([field]) => [field, previous[field]]))
    if (Object.keys(restored).length > 0) setCachedHabitList(queryClient, key, current, optimisticPatchHabit(current, habitId, restored))
  }
}

export type HabitDetailUpdates = readonly {
  queryKey: readonly unknown[]
  previous: HabitDetail
  optimistic: HabitDetail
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
  for (const [, detail] of queryClient.getQueriesData<HabitDetail>({ queryKey: habitKeys.details() })) {
    const found = detail && findDetailChild(detail, id)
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
  for (const [queryKey, previous] of queryClient.getQueriesData<HabitDetail>({ queryKey: habitKeys.details() })) {
    if (!previous) continue
    const next = replaceEqualDeep(previous, updateBranch(previous))
    if (next === previous) continue
    const optimistic = queryClient.setQueryData<HabitDetail>(queryKey, next)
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

/** Removes one habit from each cached detail tree and returns the writes, so a failed delete restores only the detail that still shows its own optimistic value. */
export function removeCachedHabitDetailChild(queryClient: QueryClient, habitId: string): HabitDetailUpdates {
  const updates: Array<HabitDetailUpdates[number]> = []
  for (const [queryKey, previous] of queryClient.getQueriesData<HabitDetail>({ queryKey: habitKeys.details() })) {
    if (!previous) continue
    const next = replaceEqualDeep(previous, removeHabitDetailChild(previous, habitId))
    if (next === previous) continue
    queryClient.setQueryData<HabitDetail>(queryKey, next)
    const optimistic = queryClient.getQueryData<HabitDetail>(queryKey)
    if (optimistic) updates.push({ queryKey, previous, optimistic })
  }
  return updates
}

/** Puts back only the habits whose delete failed, in each list that the delete reached, and keeps the writes of every other habit that saved meanwhile (https://tkdodo.eu/blog/concurrent-optimistic-updates-in-react-query). */
export function restoreCachedDeletedHabits(
  queryClient: QueryClient,
  snapshots: HabitListSnapshots,
  failedIds: ReadonlySet<string>,
): void {
  for (const [key, snapshot] of snapshots) {
    const current = queryClient.getQueryData<HabitScheduleItem[]>(key)
    if (!snapshot || !current) continue
    setCachedHabitList(queryClient, key, current, restoreDeletedHabits(current, snapshot, failedIds))
  }
}
