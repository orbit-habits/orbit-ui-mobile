import type {
  HabitScheduleChild,
  HabitScheduleItem,
  LinkedGoalUpdate,
  NormalizedHabit,
  PaginatedResponse,
} from '../types/habit'
import type { Goal } from '../types/goal'
import { formatAPIDate } from './dates'

export interface NormalizedHabitQueryData {
  habitsById: Map<string, NormalizedHabit>
  childrenByParent: Map<string, string[]>
  topLevelHabits: NormalizedHabit[]
  totalCount: number
  totalPages: number
  currentPage: number
}

export const EMPTY_HABITS_BY_ID: Map<string, NormalizedHabit> = new Map()
export const EMPTY_CHILDREN_BY_PARENT: Map<string, string[]> = new Map()
export const EMPTY_NORMALIZED_HABITS: NormalizedHabit[] = []

const compareCodeUnits = (first: string, second: string) => first < second ? -1 : first > second ? 1 : 0

export function sortNormalizedHabits(a: NormalizedHabit, b: NormalizedHabit): number {
  if (a.position !== null && b.position !== null) {
    const diff = a.position - b.position
    if (diff !== 0) return diff
  }

  if (a.position !== null && b.position === null) return -1
  if (a.position === null && b.position !== null) return 1

  return compareCodeUnits(a.createdAtUtc, b.createdAtUtc)
}

export function fallbackChildOverdue(
  child: Pick<NormalizedHabit, 'isCompleted' | 'frequencyUnit' | 'dueDate'>,
  todayStr: string,
): boolean {
  return !child.isCompleted &&
    !child.frequencyUnit &&
    !!child.dueDate &&
    child.dueDate < todayStr
}

interface BuiltHabit {
  source: HabitScheduleItem | HabitScheduleChild
  overdueDay: string | null
  habit: NormalizedHabit
}

interface HabitBuild {
  todayStr: string
  previous: ReadonlyMap<string, BuiltHabit>
  next: Map<string, BuiltHabit>
}

function keepHabit(
  { previous, next }: HabitBuild,
  { source, overdueDay, habit }: BuiltHabit,
): NormalizedHabit {
  const built = previous.get(source.id)
  const before: Record<string, unknown> | undefined = built?.source
  const after: Record<string, unknown> = source
  const unchanged = built && before &&
    built.overdueDay === overdueDay &&
    built.habit.parentId === habit.parentId &&
    built.habit.createdAtUtc === habit.createdAtUtc &&
    Object.keys(after).length === Object.keys(before).length &&
    Object.keys(after).every((key) => key === 'children' || before[key] === after[key])
  const kept = unchanged ? built.habit : habit
  next.set(source.id, { source, overdueDay, habit: kept })
  return kept
}

function reuseHabit(build: HabitBuild, known: BuiltHabit): NormalizedHabit {
  build.next.set(known.source.id, known)
  return known.habit
}

function normalizeChildren(
  children: HabitScheduleChild[],
  parentId: string,
  rootItem: HabitScheduleItem,
  map: Map<string, NormalizedHabit>,
  build: HabitBuild,
): void {

  for (const child of children) {
    const overdueDay = (child.isOverdue ?? null) === null ? build.todayStr : null
    const createdAtUtc = child.createdAtUtc ?? rootItem.createdAtUtc
    const known = build.previous.get(child.id)
    if (known?.source === child && known.overdueDay === overdueDay && known.habit.parentId === parentId && known.habit.createdAtUtc === createdAtUtc) {
      map.set(child.id, reuseHabit(build, known))
      if (child.children.length > 0) normalizeChildren(child.children, child.id, rootItem, map, build)
      continue
    }
    const { children: grandchildren, ...childData } = child
    const habit: NormalizedHabit = {
      ...childData,
      createdAtUtc,
      createdAtUtcIsInherited: child.createdAtUtc === undefined,
      parentId,
      position: child.position ?? null,
      scheduledDates: child.scheduledDates ?? [],
      isOverdue: child.isOverdue ?? fallbackChildOverdue(child, build.todayStr),
      reminderEnabled: child.reminderEnabled ?? false,
      reminderTimes: child.reminderTimes ?? [],
      scheduledReminders: child.scheduledReminders ?? [],
      relativeReminders: child.relativeReminders,
      slipAlertEnabled: child.slipAlertEnabled ?? false,
      hasSubHabits: child.hasSubHabits,
      flexibleTarget: child.flexibleTarget ?? null,
      flexibleCompleted: child.flexibleCompleted ?? null,
      isLoggedInRange: child.isLoggedInRange ?? false,
      instances: child.instances,
      searchMatches: child.searchMatches ?? null,
    }
    map.set(child.id, keepHabit(build, { source: child, overdueDay, habit }))

    if (grandchildren.length > 0) {
      normalizeChildren(grandchildren, child.id, rootItem, map, build)
    }
  }
}

const emptyHabitBuild = (): HabitBuild => ({ todayStr: formatAPIDate(new Date()), previous: new Map(), next: new Map() })

export function normalizeHabits(
  items: HabitScheduleItem[],
  build: HabitBuild = emptyHabitBuild(),
): Map<string, NormalizedHabit> {
  const map = new Map<string, NormalizedHabit>()

  for (const item of items) {
    const known = build.previous.get(item.id)
    if (known?.source === item && known.habit.parentId === null) {
      map.set(item.id, reuseHabit(build, known))
      if (item.children.length > 0) normalizeChildren(item.children, item.id, item, map, build)
      continue
    }
    const { children, ...parentData } = item
    const habit: NormalizedHabit = {
      ...parentData,
      parentId: null,
      position: item.position ?? null,
      hasSubHabits: item.hasSubHabits,
      flexibleTarget: item.flexibleTarget ?? null,
      flexibleCompleted: item.flexibleCompleted ?? null,
      isLoggedInRange: item.isLoggedInRange ?? false,
      instances: item.instances,
      searchMatches: item.searchMatches ?? null,
    }
    map.set(item.id, keepHabit(build, { source: item, overdueDay: null, habit }))

    if (children.length > 0) {
      normalizeChildren(children, item.id, item, map, build)
    }
  }

  return map
}

export function buildChildrenIndex(
  habitsById: Map<string, NormalizedHabit>,
): Map<string, string[]> {
  const index = new Map<string, string[]>()

  for (const habit of habitsById.values()) {
    if (habit.parentId === null) continue

    const siblings = index.get(habit.parentId)
    if (siblings) {
      siblings.push(habit.id)
    } else {
      index.set(habit.parentId, [habit.id])
    }
  }

  return index
}

export function normalizeHabitQueryData(
  items: HabitScheduleItem[],
  pagination?: Pick<PaginatedResponse<HabitScheduleItem>, 'totalCount' | 'totalPages' | 'page'>,
  order: 'position' | 'response' = 'position',
  build?: HabitBuild,
): NormalizedHabitQueryData {
  const habitsById = normalizeHabits(items, build)
  const childrenByParent = buildChildrenIndex(habitsById)
  const topLevelHabits = Array.from(habitsById.values())
    .filter((habit) => habit.parentId === null)
  if (order === 'position') topLevelHabits.sort(sortNormalizedHabits)

  return {
    habitsById,
    childrenByParent,
    topLevelHabits,
    totalCount: pagination?.totalCount ?? items.length,
    totalPages: pagination?.totalPages ?? 1,
    currentPage: pagination?.page ?? 1,
  }
}

export function applyLinkedGoalUpdates(
  goals: Goal[],
  updates: LinkedGoalUpdate[],
): Goal[] {
  return goals.map((goal) => {
    const update = updates.find((entry) => entry.goalId === goal.id)
    if (!update) return goal

    return {
      ...goal,
      currentValue: update.newProgress,
      progressPercentage: update.targetValue > 0
        ? Math.min(100, Math.round((update.newProgress / update.targetValue) * 1000) / 10)
        : 0,
    }
  })
}

function keepArray<T>(previous: T[] | undefined, next: T[]): T[] {
  return previous?.length === next.length && next.every((value, index) => value === previous[index])
    ? previous
    : next
}

function keepMap<V>(previous: Map<string, V>, next: Map<string, V>): Map<string, V> {
  const keys = Array.from(previous.keys())
  return previous.size === next.size && Array.from(next).every(([key, value], index) => keys[index] === key && previous.get(key) === value)
    ? previous
    : next
}

function keepQueryData(previous: NormalizedHabitQueryData, next: NormalizedHabitQueryData): NormalizedHabitQueryData {
  const habitsById = keepMap(previous.habitsById, next.habitsById)
  if (habitsById === previous.habitsById) return previous
  const childrenByParent = new Map(Array.from(next.childrenByParent, ([parentId, ids]) =>
    [parentId, keepArray(previous.childrenByParent.get(parentId), ids)]))
  return {
    ...next,
    habitsById,
    childrenByParent: keepMap(previous.childrenByParent, childrenByParent),
    topLevelHabits: keepArray(previous.topLevelHabits, next.topLevelHabits),
  }
}

interface Normalization {
  todayStr: string
  habits: HabitBuild['next']
  data: NormalizedHabitQueryData
  from: NormalizedHabitQueryData | undefined
}

const sharedNormalizations = new WeakMap<HabitScheduleItem[], Normalization>()

/**
 * The `select` of one reader of a habit list. Readers of the same list share one result, so a screen that opens does not
 * build each habit of the account again. A reader takes the result of another one only when both had the same data before,
 * so each habit that did not change keeps its object.
 * https://tanstack.com/query/v5/docs/framework/react/guides/render-optimizations#select
 */
export function createHabitQueryNormalizer(): (items: HabitScheduleItem[]) => NormalizedHabitQueryData {
  const seen = new WeakMap<HabitScheduleItem[], Normalization>()
  let latest: Normalization | undefined
  const reuse = (items: HabitScheduleItem[], todayStr: string) => {
    const own = seen.get(items)
    if (own?.todayStr === todayStr) return own
    const shared = sharedNormalizations.get(items)
    return shared?.todayStr === todayStr && (!latest || shared.from === latest.data) ? shared : undefined
  }
  return (items) => {
    const todayStr = formatAPIDate(new Date())
    const known = reuse(items, todayStr)
    if (known) {
      seen.set(items, known)
      latest = known
      return known.data
    }
    const build: HabitBuild = { todayStr, previous: latest?.habits ?? new Map(), next: new Map() }
    const normalized = normalizeHabitQueryData(items, undefined, 'position', build)
    latest = { todayStr, habits: build.next, data: latest ? keepQueryData(latest.data, normalized) : normalized, from: latest?.data }
    seen.set(items, latest)
    sharedNormalizations.set(items, latest)
    return latest.data
  }
}
