import type { RescheduleSuggestion } from '../types/habit'
import { parseAPIDate } from './dates'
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

export type RescheduleWay = 'plan' | 'when'

/** Where "Reschedule" of a habit leads. An overdue habit gets the plan of Orbit. Any other open habit opens its edit flow on the "when" step. A general habit has no schedule, and a done habit or a read-only day has nothing to move. */
export function rescheduleWay(habit: Readonly<{ isGeneral: boolean; isOverdue?: boolean | null }>, state: Readonly<{ readOnly: boolean; done: boolean }>): RescheduleWay | null {
  if (state.readOnly || state.done || habit.isGeneral) return null
  return habit.isOverdue ? 'plan' : 'when'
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
