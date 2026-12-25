export const ONBOARDING_PRO_PENDING_KEY = 'orbit_onboarding_pro_pending'
export const TRIAL_EXPIRED_SEEN_KEY = 'orbit_trial_expired_seen'

/** The text keys of what stops when the trial ends, in the order of the notice. */
export const TRIAL_PAUSED_FEATURE_KEYS = [
  'trial.expired.astraCeiling',
  'trial.expired.calendarSync',
  'trial.expired.retrospective',
  'trial.expired.proactiveAstra',
] as const
