import type { HabitPhraseFormOwnership } from './habit-form-helpers'
import type { OnboardingSchedule } from './onboarding'

/** Mode, unit, quantity and weekdays are one schedule, so one choice among them keeps all four. */
export type HabitChosenField = 'cadence' | 'dueTime' | 'emoji'

export function markHabitChoice(ownership: HabitPhraseFormOwnership, field: HabitChosenField): HabitPhraseFormOwnership {
  return { ...ownership, chose: { ...ownership.chose, [field]: true } }
}

/** The onboarding schedule after a late proposal: the repeat and the time the person chose stay as the screen holds them. */
export function keepOnboardingChoices(proposed: OnboardingSchedule, held: OnboardingSchedule, ownership: HabitPhraseFormOwnership): OnboardingSchedule {
  const schedule = ownership.chose?.cadence ? held : proposed
  return { ...schedule, dueTime: ownership.chose?.dueTime ? held.dueTime : proposed.dueTime }
}
