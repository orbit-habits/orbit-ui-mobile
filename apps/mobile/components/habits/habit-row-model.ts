import { computeHabitRowNextDueHint, getHabitChecklistProgress, getHabitRowCleanDays, getHabitRowTypeLabelKey, resolveHabitAccessibleStatus, type HabitCardTranslationAdapter } from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import type { HabitRowMetaPart } from './habit-row-content'

/** Maps the row's derived flags to its status-dot state. */
export function resolveHabitRowDotState(
  isDoneForRange: boolean,
  isBadHabit: boolean,
  isOverdue: boolean,
): HabitStatus {
  if (isBadHabit) return 'bad'
  if (isDoneForRange) return 'done'
  if (isOverdue) return 'overdue'
  return 'empty'
}

/** The status the row speaks. A habit to avoid with no slip has none, because nothing is left to do. */
export function resolveHabitRowSpokenStatus(dotState: HabitStatus, isBadHabit: boolean, isDoneForRange: boolean, unavailable: boolean): HabitStatus | undefined {
  if (unavailable || (isBadHabit && !isDoneForRange)) return undefined
  return resolveHabitAccessibleStatus(dotState, isDoneForRange)
}

interface BuildHabitRowMetaPartsParams {
  habit: NormalizedHabit
  hasChildren: boolean
  childProgress?: { done: number; total: number }
  isOverdue: boolean
  selectedDateStr: string
  todayStr: string
  displayTime: (time: string) => string
  t: HabitCardTranslationAdapter
  locale?: string | null
}

/** Parent completion or single-row timing and status metadata. */
export function buildHabitRowMetaParts({
  habit,
  hasChildren,
  childProgress,
  isOverdue,
  selectedDateStr,
  todayStr,
  displayTime,
  t,
  locale,
}: BuildHabitRowMetaPartsParams): HabitRowMetaPart[] {
  const metaParts: HabitRowMetaPart[] = getHabitRowTypeLabelKey(habit) === 'habits.rowTypeTask' ? [{ kind: 'type', label: t('habits.rowTypeTask') }] : []
  const cleanDays = getHabitRowCleanDays(habit)
  if (cleanDays !== null) metaParts.push(t('habits.cleanDays', { count: cleanDays }))
  if (childProgress && childProgress.total > 0) {
    metaParts.push(t('habits.rowProgress', childProgress))
  } else if (habit.dueTime) {
    const due = displayTime(habit.dueTime)
    metaParts.push(habit.dueEndTime ? `${due} - ${displayTime(habit.dueEndTime)}` : due)
  }
  if (isOverdue && !habit.isCompleted) metaParts.push({ kind: 'overdue' })
  if (habit.isBadHabit && (habit.isCompleted || habit.isLoggedInRange)) {
    metaParts.push({ kind: 'bad' })
  }
  const nextDueHint = computeHabitRowNextDueHint(habit, { selectedDate: selectedDateStr, today: todayStr, hasChildren }, t, locale)
  if (nextDueHint) metaParts.push({ kind: 'future', label: nextDueHint })
  const checklist = getHabitChecklistProgress(habit)
  if (checklist) metaParts.push({ kind: 'checklist', ...checklist, label: `${t('habits.form.checklist')}, ${t('habits.rowProgress', checklist)}` })
  return metaParts
}

interface BuildHabitRowAccessibilityLabelParams {
  title: string
  dotState?: HabitStatus
  metaParts: HabitRowMetaPart[]
  t: HabitCardTranslationAdapter
}

/** Assembles the row's screen-reader label with distinct visible metadata. */
export function buildHabitRowAccessibilityLabel({
  title,
  dotState,
  metaParts,
  t,
}: BuildHabitRowAccessibilityLabelParams): string {
  const type = metaParts.find((part) => typeof part !== 'string' && part.kind === 'type')
  const parts = [title]
  if (type && typeof type !== 'string') parts.push(type.label)
  if (dotState) parts.push(t(`habits.statusDot.${dotState}` as const))
  for (const part of metaParts) {
    if (typeof part === 'string') parts.push(part)
    else if (part.kind === 'date-status') parts.push(part.label)
    else if (part.kind === 'checklist') parts.push(part.label)
    else if (part.kind === 'overdue' && dotState !== 'overdue') parts.push(t('habits.overdue'))
    else if (part.kind === 'bad' && dotState !== 'bad') parts.push(t('habits.statusDot.bad'))
  }
  return parts.join(', ')
}

