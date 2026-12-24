import type { Profile } from '@orbit/shared/types/profile'

/** Whether the post-onboarding calendar-import prompt is eligible to show for the given profile and route. */
export function isCalendarPromptCriteriaMet(
  profile: Profile | null | undefined,
  pathname: string | null,
): boolean {
  return !!(
    profile &&
    profile.hasCompletedOnboarding &&
    !profile.hasImportedCalendar &&
    pathname !== '/calendar'
  )
}

/** Whether the Orbit import prompt is eligible, deferring to the calendar prompt and to any unflushed onboarding draft. */
export function isImportPromptCriteriaMet(
  profile: Profile | null | undefined,
  context: Readonly<{
    calendarPromptCriteriaMet: boolean
    showCalendarPrompt: boolean
    hasPendingOnboardingAnswers: boolean
  }>,
): boolean {
  return !!(
    profile &&
    profile.hasCompletedOnboarding &&
    !profile.hasSeenImportPrompt &&
    !context.calendarPromptCriteriaMet &&
    !context.showCalendarPrompt &&
    !context.hasPendingOnboardingAnswers
  )
}

/** The retained onboarding overlay is suppressed until the draft store has hydrated and any buffered answers have flushed, and while the clean page of Start over is open. */
export function shouldSuppressOnboardingOverlay(
  input: Readonly<{ draftHydrated: boolean; hasPendingOnboardingAnswers: boolean; held?: boolean }>,
): boolean {
  return !input.draftHydrated || input.hasPendingOnboardingAnswers || input.held === true
}
