import type { NormalizedHabit, RescheduleSuggestion } from '../types/habit'
import { parseAPIDate } from './dates'
import { getTomorrowDateString } from './habit-optimistic'
import { isHabitSkippedOnDate } from './all-done'
import { isHabitDoneForRange } from './habit-visibility'
import { collectSelectableDescendantIds, hasHabitScheduleOnDate } from './habits'
import { computeHabitFrequencyLabel, type HabitCardTranslationAdapter } from './habit-card-helpers'
import { formatLocaleDate } from './locale-format'

const PROPOSAL_DATE_OPTIONS: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }

export interface RescheduleProposalLabels {
  dateLabel: string
  timeLabel: string | null
  scheduleLabel: string | null
}

/** The date, time and frequency lines of an Orbit reschedule proposal. The proposed date can
 *  fall in the next year, so the year shows only when it differs from the account's year. */
export function buildRescheduleProposalLabels(
  suggestion: RescheduleSuggestion,
  { locale, today, translate, formatTime }: Readonly<{
    locale: string
    today: Date
    translate: HabitCardTranslationAdapter
    formatTime: (time: string) => string
  }>,
): RescheduleProposalLabels {
  const dueDate = parseAPIDate(suggestion.dueDate)
  const dateOptions = dueDate.getFullYear() === today.getFullYear()
    ? PROPOSAL_DATE_OPTIONS
    : { ...PROPOSAL_DATE_OPTIONS, year: 'numeric' as const }
  return {
    dateLabel: formatLocaleDate(dueDate, locale, dateOptions),
    timeLabel: suggestion.dueTime ? formatTime(suggestion.dueTime) : null,
    scheduleLabel: computeHabitFrequencyLabel(
      {
        isGeneral: false,
        frequencyUnit: suggestion.frequencyUnit,
        frequencyQuantity: suggestion.frequencyQuantity,
        days: suggestion.days,
        isFlexible: false,
      },
      translate,
    ),
  }
}

export type RescheduleWay = 'plan' | 'move'

/** Where "Reschedule" of a habit leads. An overdue habit gets the plan of Orbit. Any other open habit gets the sheet that moves this one turn to another day,
 *  so its repeat never changes: a date in the When step of the edit flow means "a task on that day" and drops the repeat (orbit-tickets#3184).
 *  A general habit has no schedule, and a done habit or a read-only day has nothing to move. `movesTurn` false, from {@link canMoveTurnFrom}, takes the move away. */
export function rescheduleWay(habit: Readonly<{ isGeneral: boolean; isOverdue?: boolean | null }>, state: Readonly<{ readOnly: boolean; done: boolean; movesTurn?: boolean }>): RescheduleWay | null {
  if (state.readOnly || state.done || habit.isGeneral) return null
  if (habit.isOverdue) return 'plan'
  return state.movesTurn === false ? null : 'move'
}

/** Whether "Reschedule" is read-only on the open day. A later day cannot take a log of a repeating habit yet, but its turn there can move to another day. */
export function isRescheduleReadOnly(habit: NormalizedHabit, openDay: string, accountDay: string, completionReadOnly: boolean): boolean {
  if (!completionReadOnly || openDay <= accountDay) return completionReadOnly
  return isHabitDoneForRange(habit) || isHabitSkippedOnDate(habit, openDay) || !hasHabitScheduleOnDate(habit, openDay)
}

/** A move of one turn from the open day keeps the turns of the other days, today included, on an API that says so in its config.
 *  An older API also takes the turn of today away, so the apps offer a move from a day that is not today only on the new one (orbit-tickets#3206). */
export function canMoveTurnFrom(openDay: string, accountDay: string, moveKeepsOtherDays: boolean): boolean {
  return openDay === accountDay || moveKeepsOtherDays === true
}

/** The first way of the reschedule sheet: the day after the open day. It reads "Tomorrow" when the open day is the account day, and its date on a later day. */
export function rescheduleNextDay(openDay: string, accountDay: string, { locale, tomorrowLabel }: Readonly<{ locale: string; tomorrowLabel: string }>): { date: string; label: string } {
  const date = getTomorrowDateString(openDay)
  if (openDay <= accountDay) return { date, label: tomorrowLabel }
  return { date, label: formatLocaleDate(parseAPIDate(date), locale, { weekday: 'short', day: 'numeric', month: 'short' }) }
}

type MovableHabit = Pick<NormalizedHabit, 'id' | 'isCompleted' | 'isLoggedInRange'>

/** The habits that one reschedule moves: the habit and its open sub-habits of the open day, as the selection takes a parent with its sub-habits.
 *  An open sub-habit that stayed would keep its parent on the day. */
export function rescheduleMoveIds(habit: Pick<MovableHabit, 'id'>, getVisibleChildren: (parentId: string) => readonly MovableHabit[]): string[] {
  return [habit.id, ...collectSelectableDescendantIds(habit.id, (parentId) => getVisibleChildren(parentId).flatMap((child) => isHabitDoneForRange(child) ? [] : [child.id]))]
}

export function resolveRescheduleSheetActions({
  hasProAccess,
  isLoading,
  isPaused,
  hasError,
  hasSuggestion,
  isAcceptPending,
  t,
  onUpgrade,
  onRetry,
  onAccept,
}: {
  hasProAccess: boolean
  isLoading: boolean
  isPaused: boolean
  hasError: boolean
  hasSuggestion: boolean
  isAcceptPending: boolean
  t: (key: string) => string
  onUpgrade: () => void
  onRetry: () => void
  onAccept: () => void
}) {
  if (hasProAccess && isLoading) return null
  const dismissLabel = t('habits.reschedule.dismiss')
  if (!hasProAccess) {
    return {
      dismissLabel,
      dismissDisabled: false,
      primaryLabel: t('habits.reschedule.upgrade'),
      primaryDisabled: false,
      primaryLoading: false,
      onPrimary: onUpgrade,
    }
  }
  if (hasError || (!hasSuggestion && !isPaused)) {
    return {
      dismissLabel,
      dismissDisabled: false,
      primaryLabel: t('habits.reschedule.suggestDate'),
      primaryDisabled: false,
      primaryLoading: false,
      onPrimary: onRetry,
    }
  }
  return {
    dismissLabel,
    dismissDisabled: isAcceptPending,
    primaryLabel: t('habits.reschedule.accept'),
    primaryDisabled: !hasSuggestion,
    primaryLoading: isAcceptPending,
    onPrimary: onAccept,
  }
}
