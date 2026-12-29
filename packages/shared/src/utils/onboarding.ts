import type { CreateHabitRequest, FrequencyUnit, HabitSetupSuggestion } from '../types/habit'
import type { SupportedLocale } from '../types/profile'
import type { Profile } from '../types/profile'
import { getCurrentPlan } from './profile-selectors'
import { formatAPIDate, formatAPIDateInTimeZone, parseAPIDate } from './dates'
import { guardHabitReadPatch, readHabitPhraseValues } from './habit-flow-details'
import { buildHabitFormPatchFromSuggestion } from './habit-form-helpers'
import { nextHabitPhraseYearDate, readHabitPhrase, type HabitPhraseReadOptions } from './habit-phrase-parser'
import { matchesHabitMonthDays } from './month-days'
import { getHabitPhraseTitle } from './habit-phrase-title'

export const ONBOARDING_TOTAL_STEPS = 3
export const ONBOARDING_WHAT_STEP = 0
export const ONBOARDING_WHEN_STEP = 1
export const ONBOARDING_REMIND_STEP = 2
export const ONBOARDING_DONE_STEP = 3
export const ONBOARDING_PRO_STEP = 4
export { ONBOARDING_PRO_PENDING_KEY, TRIAL_EXPIRED_SEEN_KEY, TRIAL_PAUSED_FEATURE_KEYS } from './onboarding-keys'

export function resolveOnboardingPlan(profile: Profile | null | undefined, refreshFailed = false, now = new Date()): 'Free' | 'Pro' | 'Trial' | null {
  if (!profile) return null
  if (refreshFailed && profile.isTrialActive && profile.trialEndsAt && new Date(profile.trialEndsAt) <= now) return 'Free'
  return getCurrentPlan(profile)
}

export const ONBOARDING_STARTERS = ['water', 'walk', 'read', 'tidy'] as const
export const ONBOARDING_REMINDER_MINUTES = 15
export function shouldRequestOnboardingSuggestion(input: { isLive: boolean; atLimit: boolean; available?: boolean }): boolean {
  return (input.available ?? input.isLive) && (!input.isLive || !input.atLimit)
}

export function getOnboardingDisplayTotal(): number {
  return ONBOARDING_TOTAL_STEPS
}

export interface OnboardingSchedule {
  frequencyUnit: FrequencyUnit | null
  frequencyQuantity: number | null
  intervalWeeks: number
  days: string[]
  /** The days of the month of a monthly repeat. Absent when the repeat names none. */
  monthDays?: number[]
  /** The first date of a repeat once a year, as yyyy-MM-dd: the API repeats a yearly habit from its due date. Absent for any other schedule. */
  dueDate?: string
  isGeneral: boolean
  isFlexible: boolean
  dueTime: string
}

export type OnboardingScheduleMode = 'fixed' | 'flexible' | 'interval' | 'oneTime'

export function getOnboardingScheduleMode(schedule: OnboardingSchedule): OnboardingScheduleMode {
  if (schedule.isFlexible) return 'flexible'
  if (schedule.frequencyUnit === null) return schedule.isGeneral ? 'fixed' : 'oneTime'
  if (schedule.days.length > 0 || (schedule.frequencyUnit === 'Day' && schedule.frequencyQuantity === 1)) return 'fixed'
  return 'interval'
}

function scheduleShapeCarriesRepeatWeeks(schedule: OnboardingSchedule): boolean {
  return schedule.days.length > 0 && getOnboardingScheduleMode(schedule) === 'fixed'
}

/**
 * Whether this run can show and save a repeat interval of more than one week. The shape has
 * to carry it: only a weekday schedule does, because the API reads `IntervalWeeks` for a
 * habit with weekdays and ignores it for a general habit.
 */
export function canRepeatOnboardingScheduleWeeks(
  schedule: OnboardingSchedule,
  canSaveRepeatWeeks: boolean,
): boolean {
  return canSaveRepeatWeeks && scheduleShapeCarriesRepeatWeeks(schedule)
}

/**
 * Pins the repeat interval to one week whenever {@link canRepeatOnboardingScheduleWeeks} is false,
 * so no screen shows and no request sends a number the saved habit drops.
 */
export function clampOnboardingRepeatWeeks(
  schedule: OnboardingSchedule,
  canSaveRepeatWeeks: boolean,
): OnboardingSchedule {
  if (canRepeatOnboardingScheduleWeeks(schedule, canSaveRepeatWeeks)) return schedule
  return schedule.intervalWeeks === 1 ? schedule : { ...schedule, intervalWeeks: 1 }
}

function pinRepeatInterval(schedule: OnboardingSchedule): OnboardingSchedule {
  return clampOnboardingRepeatWeeks(schedule, true)
}

export function toggleOnboardingScheduleDay(
  schedule: OnboardingSchedule,
  day: string,
): OnboardingSchedule {
  const days = schedule.days.includes(day)
    ? schedule.days.filter((value) => value !== day)
    : [...schedule.days, day]
  return pinRepeatInterval({
    ...schedule,
    days,
    monthDays: undefined,
    dueDate: undefined,
    frequencyUnit: days.length > 0 ? 'Day' : null,
    frequencyQuantity: days.length > 0 ? 1 : null,
    isGeneral: days.length === 0,
    isFlexible: false,
  })
}

export function changeOnboardingScheduleMode(
  schedule: OnboardingSchedule,
  mode: OnboardingScheduleMode,
): OnboardingSchedule {
  if (mode === 'oneTime') {
    return { ...schedule, monthDays: undefined, dueDate: undefined, frequencyUnit: null, frequencyQuantity: null, intervalWeeks: 1, days: [], isGeneral: false, isFlexible: false }
  }
  if (mode === 'flexible') {
    return { ...schedule, monthDays: undefined, dueDate: undefined, frequencyUnit: 'Week', frequencyQuantity: schedule.isFlexible ? schedule.frequencyQuantity ?? 3 : 3, intervalWeeks: 1, days: [], isGeneral: false, isFlexible: true }
  }
  if (mode === 'interval') {
    const alreadyInterval = schedule.frequencyUnit !== null && schedule.days.length === 0 && !schedule.isFlexible && !(schedule.frequencyUnit === 'Day' && schedule.frequencyQuantity === 1)
    return { ...schedule, dueDate: alreadyInterval ? schedule.dueDate : undefined, frequencyUnit: alreadyInterval ? schedule.frequencyUnit : 'Week', frequencyQuantity: alreadyInterval ? schedule.frequencyQuantity ?? 1 : 2, intervalWeeks: 1, days: [], isGeneral: false, isFlexible: false }
  }
  const isGeneral = schedule.days.length === 0
  return pinRepeatInterval({ ...schedule, monthDays: undefined, dueDate: undefined, frequencyUnit: isGeneral ? null : 'Day', frequencyQuantity: isGeneral ? null : 1, isGeneral, isFlexible: false })
}

export const EVERY_DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const WEEKDAYS = EVERY_DAY.slice(0, 5)
const WEEKDAY_BY_INDEX = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export type OnboardingDaysChoice = 'every' | 'weekdays'

export function onboardingDaysChoice(days: readonly string[]): OnboardingDaysChoice | null {
  if (days.length === EVERY_DAY.length) return 'every'
  return days.length === WEEKDAYS.length && WEEKDAYS.every((day) => days.includes(day)) ? 'weekdays' : null
}

/** The days to toggle for a choice. They start on Sunday, because {@link toggleOnboardingScheduleDay} saves the days in the order of the toggles. */
export function onboardingDayToggles(days: readonly string[], choice: OnboardingDaysChoice): string[] {
  const target = choice === 'every' ? EVERY_DAY : WEEKDAYS
  return WEEKDAY_BY_INDEX.filter((day) => days.includes(day) !== target.includes(day))
}

/**
 * A general habit never does: `GetHabitScheduleQuery` loads the day with `!h.IsGeneral` and
 * appends general habits only when `IncludeGeneral` is set, and both clients default that
 * preference to false, so a new account never sees one on Today.
 */
export function isOnboardingHabitDueToday(schedule: OnboardingSchedule, today: Date, timeZone: string | null): boolean {
  if (schedule.isGeneral) return false
  const accountDate = formatAPIDateInTimeZone(today, timeZone)
  if (schedule.dueDate) return schedule.dueDate === accountDate
  if (schedule.monthDays?.length) return matchesHabitMonthDays(schedule.monthDays, parseAPIDate(accountDate))
  if (schedule.days.length === 0) return true
  return schedule.days.includes(WEEKDAY_BY_INDEX[new Date(`${accountDate}T00:00:00Z`).getUTCDay()]!)
}

/** The first steps make a habit, so one weekday with no repeat word repeats there, as on the When step of a habit. */
export const ONBOARDING_PHRASE_READ: HabitPhraseReadOptions = { loneWeekdayRepeats: true }

/**
 * Reads a typed sentence into the schedule the when screen shows. A bare "every 2 weeks" becomes the week unit with
 * quantity 2, not `intervalWeeks`, because the interval stepper binds the quantity and the API fires a weekly habit on
 * every `frequencyQuantity`-th week. `intervalWeeks` stays 1 unless the sentence also names weekdays, the one shape that
 * shows and corrects it. A day and a month ("todo dia 30 de janeiro") repeat once a year from their next date on or after
 * `today`, the date of the account.
 */
export function buildOnboardingScheduleFromPhrase(
  sentence: string,
  locale: SupportedLocale,
  today: string = formatAPIDate(new Date()),
): OnboardingSchedule {
  const read = readHabitPhrase(sentence, locale, ONBOARDING_PHRASE_READ)
  if (read.cadence === 'yearly' && read.yearDay) {
    return {
      frequencyUnit: 'Year', frequencyQuantity: 1, intervalWeeks: 1, days: [], dueDate: nextHabitPhraseYearDate(read.yearDay, today),
      isGeneral: false, isFlexible: false, dueTime: read.dueTime ?? '',
    }
  }
  if (read.cadence === 'flexible') {
    return {
      frequencyUnit: 'Week', frequencyQuantity: read.frequencyQuantity ?? 1,
      intervalWeeks: 1, days: [], isGeneral: false, isFlexible: true, dueTime: read.dueTime ?? '',
    }
  }
  if (read.cadence === 'fixed' || read.cadence === 'daily') {
    return {
      frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: read.intervalWeeks ?? 1,
      days: read.cadence === 'daily' ? EVERY_DAY : read.days,
      isGeneral: false, isFlexible: false, dueTime: read.dueTime ?? '',
    }
  }
  if (read.intervalWeeks) {
    return {
      frequencyUnit: 'Week', frequencyQuantity: read.intervalWeeks, intervalWeeks: 1,
      days: [], isGeneral: false, isFlexible: false, dueTime: read.dueTime ?? '',
    }
  }
  if (read.cadence === 'monthly') {
    return {
      frequencyUnit: 'Month', frequencyQuantity: 1, intervalWeeks: 1,
      days: [], ...(read.monthDays.length > 0 ? { monthDays: read.monthDays } : {}), isGeneral: false, isFlexible: false, dueTime: read.dueTime ?? '',
    }
  }
  return {
    frequencyUnit: null, frequencyQuantity: null, intervalWeeks: 1,
    days: [], isGeneral: true, isFlexible: false, dueTime: read.dueTime ?? '',
  }
}

/** What the when screen shows after the free read of the sentence: the schedule and the emoji. */
export interface OnboardingProposal {
  schedule: OnboardingSchedule
  emoji: string
}

/**
 * Reads an Orbit proposal into the schedule and the emoji the when screen shows. A value the person typed in the
 * sentence wins, by the rule of {@link guardHabitReadPatch}, so the proposal fills only the rest. A flexible LLM
 * proposal with no period takes the week, as both screens show it, because the API never makes a habit with no unit due.
 */
export function buildOnboardingProposal(
  suggestion: HabitSetupSuggestion,
  sentence: string,
  locale: SupportedLocale,
  today?: string,
): OnboardingProposal {
  const typedSchedule = buildOnboardingScheduleFromPhrase(sentence, locale, today)
  const typed = { ...readHabitPhraseValues(sentence, readHabitPhrase(sentence, locale, ONBOARDING_PHRASE_READ)), repeat: !typedSchedule.isGeneral }
  const patch = guardHabitReadPatch(buildHabitFormPatchFromSuggestion(suggestion), {
    deliberateType: null, whenSet: false, timeSet: false, emojiSet: false, typed, undated: false,
  })
  const isFlexible = patch.mode === 'flexible'
  const repeat = typed.repeat ? typedSchedule : {
    frequencyUnit: isFlexible ? patch.frequencyUnit ?? 'Week' : patch.frequencyUnit,
    frequencyQuantity: patch.frequencyQuantity,
    intervalWeeks: 1,
    days: patch.days,
    isGeneral: false,
    isFlexible,
  }
  return { schedule: { ...repeat, dueTime: patch.dueTime ?? typedSchedule.dueTime }, emoji: patch.emoji ?? '' }
}

export function buildOnboardingHabitInput(input: {
  sentence: string
  locale: SupportedLocale
  emoji: string
  reminderEnabled: boolean
  schedule: OnboardingSchedule
}): CreateHabitRequest {
  const { schedule } = input
  const reminderEnabled = input.reminderEnabled && Boolean(schedule.dueTime)
  return {
    title: getHabitPhraseTitle(input.sentence, input.locale, undefined, ONBOARDING_PHRASE_READ),
    emoji: input.emoji || null,
    ...(!schedule.isGeneral && schedule.frequencyUnit ? { frequencyUnit: schedule.frequencyUnit } : {}),
    ...(!schedule.isGeneral && schedule.frequencyQuantity ? { frequencyQuantity: schedule.frequencyQuantity } : {}),
    intervalWeeks: schedule.intervalWeeks,
    ...(schedule.days.length > 0 ? { days: schedule.days } : {}),
    ...(schedule.monthDays?.length ? { monthDays: schedule.monthDays } : {}),
    ...(!schedule.isGeneral && schedule.dueDate ? { dueDate: schedule.dueDate } : {}),
    ...(schedule.isGeneral ? { isGeneral: true } : {}),
    ...(schedule.isFlexible ? { isFlexible: true } : {}),
    ...(schedule.dueTime ? { dueTime: schedule.dueTime } : {}),
    reminderEnabled,
    reminderTimes: reminderEnabled ? [ONBOARDING_REMINDER_MINUTES] : [],
  }
}

export type OnboardingRemindState =
  | 'ask'
  | 'denied'
  | 'refused'
  | 'unsupported'
  | 'failed'
  | 'no-time'
  | 'no-day'

export interface OnboardingRemindCopy {
  titleKey: string
  bodyKey: string
}

const ONBOARDING_REMIND_TITLE_KEY: Record<OnboardingRemindState, string> = {
  ask: 'title',
  denied: 'deniedTitle',
  refused: 'refusedTitle',
  unsupported: 'unsupportedTitle',
  failed: 'failedTitle',
  'no-time': 'noTimeTitle',
  'no-day': 'noDayTitle',
}

const ONBOARDING_REMIND_BODY_KEY: Record<OnboardingRemindState, string> = {
  ask: 'body',
  denied: 'deniedBody',
  refused: 'refusedBody',
  unsupported: 'unsupportedBody',
  failed: 'failedBody',
  'no-time': 'noTimeBody',
  'no-day': 'noDayBody',
}

const ONBOARDING_REMIND_SIGNED_OUT_BODY_KEY: Partial<Record<OnboardingRemindState, string>> = {
  ask: 'signedOutBody',
  denied: 'deniedSignedOutBody',
  refused: 'refusedSignedOutBody',
  unsupported: 'unsupportedSignedOutBody',
  failed: 'failedSignedOutBody',
}

/**
 * Which `onboarding.flow.remind` strings the permission screen may truthfully show. Every body that
 * reassures the person about the habit takes a signed-out pair, because a signed-out run buffers the
 * habit into local storage rather than saving it to an account, and the next screen says exactly that
 * in `signedOutBody`. The two schedule bodies claim nothing about storage, so they take one form.
 */
export function getOnboardingRemindCopy(
  state: OnboardingRemindState,
  isLive: boolean,
): OnboardingRemindCopy {
  const signedOutBodyKey = isLive ? undefined : ONBOARDING_REMIND_SIGNED_OUT_BODY_KEY[state]
  return {
    titleKey: ONBOARDING_REMIND_TITLE_KEY[state],
    bodyKey: signedOutBodyKey ?? ONBOARDING_REMIND_BODY_KEY[state],
  }
}

export interface OnboardingCompleteState {
  skipped: boolean
  signedOut: boolean
  remindersOff: boolean
  dueToday: boolean
  general: boolean
}

export interface OnboardingCompleteCopy {
  titleKey: string
  bodyKey: string
  pendingKey: string
  actionKey: string
}

function getOnboardingCompleteBodyKey(state: OnboardingCompleteState): string {
  if (state.skipped) return state.signedOut ? 'skippedSignedOutBody' : 'skippedBody'
  if (state.signedOut && !(state.dueToday && !state.general)) return 'signedOutBody'
  if (state.general) return 'generalBody'
  if (!state.dueToday) return state.remindersOff ? 'notTodayRemindersOffBody' : 'notTodayBody'
  return state.remindersOff ? 'remindersOffBody' : 'body'
}

function getOnboardingCompleteTitleKey(state: OnboardingCompleteState): string {
  if (state.skipped) return state.signedOut ? 'skippedSignedOutTitle' : 'skippedTitle'
  if (state.signedOut && !(state.dueToday && !state.general)) return 'signedOutTitle'
  if (state.general) return 'generalTitle'
  return state.dueToday ? 'title' : 'notTodayTitle'
}

/**
 * Which `onboarding.flow.done` strings the last screen may truthfully show, button included,
 * so the copy can never name a destination the button does not go to. The order of the four
 * states is what keeps every sentence true.
 */
export function getOnboardingCompleteCopy(state: OnboardingCompleteState): OnboardingCompleteCopy {
  return {
    titleKey: getOnboardingCompleteTitleKey(state),
    bodyKey: getOnboardingCompleteBodyKey(state),
    pendingKey: state.general ? 'generalPending' : state.dueToday ? 'pending' : 'notTodayPending',
    actionKey: state.signedOut ? 'signIn' : 'seeDay',
  }
}

export function getOnboardingReminderPreviewTime(dueTime: string): string | null {
  const match = /^(\d{2}):(\d{2})$/u.exec(dueTime)
  if (!match) return null
  const minutes = (Number(match[1]) * 60 + Number(match[2]) - ONBOARDING_REMINDER_MINUTES + 1440) % 1440
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
