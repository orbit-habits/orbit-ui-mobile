import type { NormalizedHabit } from '../types/habit'
import { hasHabitScheduleOnDate } from './habits'
import type { HabitVisibilityView } from './habit-visibility'
import { formatLocaleDate } from './locale-format'
import { formatAPIDate } from './dates'

export interface HabitDateBucket {
  key: string
  isOverdue: boolean
  habits: NormalizedHabit[]
}

export function formatHabitDateBucketLabel(key: string, today: string, locale: string, t: (key: string) => string): string {
  if (key === '__overdue__') return t('habits.overdue')
  if (!key) return t('common.unknown')
  if (key === today) return t('dates.today')
  const tomorrow = new Date(`${today}T12:00:00`)
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (key === formatAPIDate(tomorrow)) return t('dates.tomorrow')
  return formatLocaleDate(new Date(`${key}T12:00:00`), locale, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })
}

type NextDateHabit = Pick<NormalizedHabit, 'id' | 'isBadHabit' | 'isLoggedInRange' | 'dueDate' | 'endDate' | 'frequencyUnit'>

/**
 * DESIGN.md, Information architecture: on All "a done habit waits behind `Show completed`". With it off, a repeating habit
 * done today shows its next occurrence under its next date, and a habit that a person has just logged stays in place.
 * The next date comes from the server row: the optimistic log marks a repeating habit completed and keeps its old due date.
 */
export function createAllViewNextDateReader(
  view: HabitVisibilityView,
  showCompleted: boolean,
  recentlyCompletedIds: ReadonlySet<string>,
  today: string,
): (habit: NextDateHabit) => boolean {
  if (view !== 'all' || showCompleted) return () => false
  return (habit) => habit.isLoggedInRange && !habit.isBadHabit && habit.frequencyUnit != null && habit.dueDate > today
    && !(habit.endDate && habit.dueDate > habit.endDate) && !recentlyCompletedIds.has(habit.id)
}

/** The row of a habit that waits for its next date: its next occurrence is still open. */
export function asNextOccurrence<T extends Pick<NormalizedHabit, 'isCompleted' | 'isLoggedInRange'>>(habit: T): T {
  return { ...habit, isCompleted: false, isLoggedInRange: false }
}

export function buildHabitDateBuckets(
  habits: NormalizedHabit[],
  today: string,
  waitsForNextDate: (habit: NormalizedHabit) => boolean = () => false,
): HabitDateBucket[] {
  const overdue: NormalizedHabit[] = []
  const groups = new Map<string, NormalizedHabit[]>()

  for (const habit of habits) {
    if (!habit.isCompleted && !habit.isLoggedInRange && habit.isOverdue) {
      overdue.push(habit)
      continue
    }

    const due = habit.dueDate
    if (!due) {
      const group = groups.get('') ?? []
      group.push(habit)
      groups.set('', group)
      continue
    }

    const key = waitsForNextDate(habit) ? due : habit.isLoggedInRange || due < today ? today : due
    const group = groups.get(key) ?? []
    group.push(habit)
    groups.set(key, group)
  }

  const result: HabitDateBucket[] = []

  if (overdue.length > 0) {
    result.push({
      key: '__overdue__',
      isOverdue: true,
      habits: [...overdue].sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0)),
    })
  }

  for (const [key, groupHabits] of Array.from(groups.entries()).sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    result.push({ key, isOverdue: false, habits: groupHabits })
  }

  return result
}

export function computeHabitDayProgress(
  habits: readonly NormalizedHabit[],
  isDueOnSelectedDate: (habit: NormalizedHabit) => boolean,
  view: HabitVisibilityView = 'today',
): { done: number; total: number } {
  let done = 0
  let total = 0
  for (const habit of habits) {
    const countsForDay = view !== 'today' || habit.isGeneral
      || isDueOnSelectedDate(habit)
      || habit.isOverdue
      || habit.isLoggedInRange
    if (!countsForDay) continue
    total += 1
    if (view !== 'today' || habit.isGeneral ? habit.isCompleted : habit.isCompleted || habit.isLoggedInRange) {
      done += 1
    }
  }
  return { done, total }
}

export interface ParentPromptProgress {
  done: number
  total: number
  loggedDone: number
  slippedDone: number
}

export type HabitResolutionMode = 'log' | 'skip'

export interface HabitResolution {
  habitId: string
  mode: HabitResolutionMode
}

export interface ParentPromptProgressOptions {
  parentId: string
  parentIsBadHabit?: boolean
  getChildren: (parentId: string) => NormalizedHabit[]
  isRelevantToday: (habit: NormalizedHabit) => boolean
  isDueOnSelectedDate: (habit: NormalizedHabit) => boolean
  isListView?: boolean
  skippedIds: ReadonlySet<string>
  resolvedModes?: ReadonlyMap<string, HabitResolutionMode>
}

export type ParentSettlementDecision = 'log' | 'skip' | null

export function getPersistedHabitResolution(parent: NormalizedHabit): HabitResolutionMode | null {
  if (parent.isCompleted || parent.isLoggedInRange) return 'log'
  return parent.flexibleTarget != null && parent.flexibleCompleted != null &&
    parent.flexibleCompleted >= parent.flexibleTarget ? 'skip' : null
}

export function computeParentSettlementDecision(
  parent: NormalizedHabit | null,
  children: ParentPromptProgress,
  promptDate: string,
): ParentSettlementDecision {
  if (
    !parent ||
    (!parent.isGeneral &&
      !parent.isOverdue &&
      !hasHabitScheduleOnDate(parent, promptDate))
  ) {
    return null
  }

  if (
    getPersistedHabitResolution(parent) ||
    children.total === 0 ||
    children.done < children.total
  ) {
    return null
  }

  if (parent.isBadHabit && children.loggedDone !== children.slippedDone) return null
  return children.loggedDone > 0 ? 'log' : 'skip'
}

export type ParentPromptDecision =
  | { type: 'open'; mode: HabitResolutionMode }
  | { type: 'release' }
  | { type: 'none' }

export function computeParentPromptDecision(
  parent: NormalizedHabit | null,
  children: ParentPromptProgress,
  promptDate: string,
  promptedParentIds: ReadonlySet<string>,
): ParentPromptDecision {
  if (children.total === 0 || children.done < children.total) {
    return { type: 'release' }
  }
  const mode = computeParentSettlementDecision(parent, children, promptDate)
  if (!parent || !mode || promptedParentIds.has(parent.id)) return { type: 'none' }
  return { type: 'open', mode }
}

/**
 * Aggregates a parent habit's sub-habit resolution for the auto-resolve-parent prompt. A
 * sub-habit counts toward `total` when it is due today, overdue, already logged, or was just
 * skipped; it counts toward `done` when logged, completed, skipped, or present in
 * `resolvedModes`.
 */
export function computeParentPromptProgress(
  options: ParentPromptProgressOptions,
): ParentPromptProgress {
  const {
    parentId,
    parentIsBadHabit = false,
    getChildren,
    isRelevantToday,
    isDueOnSelectedDate,
    skippedIds,
    isListView = false,
    resolvedModes,
  } = options

  function computeChild(child: NormalizedHabit): ParentPromptProgress {
    let done = 0
    let total = 0
    let loggedDone = 0
    let slippedDone = 0

    // WHY: API dateFrom/user-today populates flexible progress; general habits cannot be skipped. https://linear.app/useorbitai/issue/ORB-86
    const isServerKnownSkip =
      child.isFlexible &&
      child.flexibleTarget != null &&
      child.flexibleCompleted != null &&
      child.flexibleCompleted >= child.flexibleTarget &&
      !child.isLoggedInRange
    const resolvedMode = resolvedModes?.get(child.id)
    const isAssumedCompleted = resolvedMode === 'log'
    const isSkipped =
      resolvedMode === 'skip' ||
      (resolvedMode == null && (skippedIds.has(child.id) || isServerKnownSkip))
    const isResolved =
      child.isCompleted ||
      child.isLoggedInRange ||
      isAssumedCompleted ||
      isSkipped
    const countsForDay =
      isListView ||
      child.isGeneral ||
      isDueOnSelectedDate(child) ||
      child.isOverdue ||
      child.isLoggedInRange ||
      isAssumedCompleted ||
      isSkipped

    if (
      !isListView &&
      !child.isGeneral &&
      !isRelevantToday(child) &&
      !child.isOverdue &&
      !child.isLoggedInRange &&
      !isAssumedCompleted &&
      !isSkipped
    ) {
      return computeNested(child.id)
    }

    if (countsForDay) {
      total += 1
      if (isResolved) {
        done += 1
        if (!isSkipped) {
          loggedDone += 1
          if (child.isBadHabit) slippedDone += 1
        }
      }
    }

    const nested = computeNested(child.id)
    done += nested.done
    total += nested.total
    loggedDone += nested.loggedDone
    slippedDone += nested.slippedDone
    return { done, total, loggedDone, slippedDone }
  }

  function computeNested(currentParentId: string): ParentPromptProgress {
    let done = 0
    let total = 0
    let loggedDone = 0
    let slippedDone = 0
    for (const child of getChildren(currentParentId)) {
      if (child.isBadHabit && !parentIsBadHabit) continue
      const progress = computeChild(child)
      done += progress.done
      total += progress.total
      loggedDone += progress.loggedDone
      slippedDone += progress.slippedDone
    }
    return { done, total, loggedDone, slippedDone }
  }

  return computeNested(parentId)
}
