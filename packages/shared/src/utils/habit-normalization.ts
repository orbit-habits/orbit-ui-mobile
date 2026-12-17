import type {
  HabitDetail,
  HabitScheduleChild,
  HabitScheduleItem,
  LinkedGoalUpdate,
  NormalizedHabit,
  PaginatedResponse,
} from '../types/habit'
import type { Goal } from '../types/goal'
import { formatAPIDate } from './dates'

interface NormalizedHabitQueryData {
  habitsById: Map<string, NormalizedHabit>
  childrenByParent: Map<string, string[]>
  topLevelHabits: NormalizedHabit[]
  totalCount: number
  totalPages: number
  currentPage: number
}

export function sortNormalizedHabits(a: NormalizedHabit, b: NormalizedHabit): number {
  if (a.position !== null && b.position !== null) {
    const diff = a.position - b.position
    if (diff !== 0) return diff
  }

  if (a.position !== null && b.position === null) return -1
  if (a.position === null && b.position !== null) return 1

  return a.createdAtUtc.localeCompare(b.createdAtUtc)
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

function normalizeChildren(
  children: HabitScheduleChild[],
  parentId: string,
  rootItem: HabitScheduleItem,
  map: Map<string, NormalizedHabit>,
  build: HabitBuild,
): void {

  for (const child of children) {
    const { children: grandchildren, ...childData } = child
    const overdueDay = (child.isOverdue ?? null) === null ? build.todayStr : null
    const habit: NormalizedHabit = {
      ...childData,
      createdAtUtc: child.createdAtUtc ?? rootItem.createdAtUtc,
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

/**
 * Converts a single HabitDetail (from GET /api/habits/:id) to a NormalizedHabit stub
 * suitable for HabitDetailDrawer's `habit` prop. Fills schedule/list-only fields with safe
 * defaults; the drawer's internal useHabitFullDetail loads the authoritative metrics and
 * logs separately.
 */
export function habitDetailToNormalized(detail: HabitDetail): NormalizedHabit {
  const { children: _children, ...base } = detail
  return {
    ...base,
    parentId: null,
    scheduledDates: [],
    isOverdue: false,
    slipAlertEnabled: detail.slipAlertEnabled ?? false,
    tags: detail.tags ?? [],
    linkedGoals: detail.linkedGoals ?? [],
    hasSubHabits: detail.children.length > 0,
    flexibleTarget: null,
    flexibleCompleted: null,
    isLoggedInRange: false,
    instances: [],
  }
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

export function createHabitQueryNormalizer(): (items: HabitScheduleItem[]) => NormalizedHabitQueryData {
  type Normalization = { todayStr: string; habits: HabitBuild['next']; data: NormalizedHabitQueryData }
  const normalizedSources = new WeakMap<HabitScheduleItem[], Normalization>()
  let latest: Normalization | undefined
  return (items) => {
    const todayStr = formatAPIDate(new Date())
    const cached = normalizedSources.get(items)
    if (cached?.todayStr === todayStr) {
      latest = cached
      return cached.data
    }
    const build: HabitBuild = { todayStr, previous: latest?.habits ?? new Map(), next: new Map() }
    const normalized = normalizeHabitQueryData(items, undefined, 'position', build)
    latest = { todayStr, habits: build.next, data: latest ? keepQueryData(latest.data, normalized) : normalized }
    normalizedSources.set(items, latest)
    return latest.data
  }
}
