import type { FrequencyUnit } from '../types/habit'
import type { ApplyOnboardingHabit } from '../types/onboarding'
import type { FlowValueFormat } from './habit-flow'
import { agreeHourArticle } from './hour-article'
import { formatLocaleDayMonth } from './locale-format'
import { formatHabitMonthDaySchedule } from './month-days'
import { formatWeekdaySchedule } from './weekday-schedule'
import type { AiAllowance } from './ai-allowance'
import type { readHabitPhrase } from './habit-phrase-parser'
import { isOnboardingHabitDueToday, ONBOARDING_DONE_STEP, ONBOARDING_PRO_STEP, ONBOARDING_REMIND_STEP, ONBOARDING_WHAT_STEP, ONBOARDING_WHEN_STEP, type OnboardingRemindState, type OnboardingSchedule, type OnboardingScheduleMode } from './onboarding'

/** The three intro screens, in order: who Orbit is, what it does with the words, and the restart after a miss. */
export const ONBOARDING_INTRO_SCREENS = ['talk', 'routine', 'restart'] as const
export type OnboardingIntroScreen = (typeof ONBOARDING_INTRO_SCREENS)[number]

/** The hour that the time question starts with. */
export const ONBOARDING_DEFAULT_TIME = '08:00'

/** The question steps of the guided onboarding, after the intro. */
export type OnboardingQuestionStep = 'what' | 'mode' | 'days' | 'quantity' | 'interval' | 'time' | 'summary' | 'remind'

export const ONBOARDING_MODE_OPTIONS: readonly OnboardingScheduleMode[] = ['fixed', 'flexible', 'interval', 'oneTime']

/** The periods of a count or an interval, as the quick options of the period question. */
export const ONBOARDING_UNIT_OPTIONS: readonly FrequencyUnit[] = ['Day', 'Week', 'Month', 'Year']

const DETAIL_STEPS_BY_MODE: Record<OnboardingScheduleMode, readonly OnboardingQuestionStep[]> = {
  fixed: ['days'],
  flexible: ['quantity'],
  interval: ['interval'],
  oneTime: [],
}

/** Whether the read left the schedule open: no repeat, no day and no count. Only then the flow asks how it repeats. */
export function onboardingNeedsCadence(schedule: OnboardingSchedule, proposed: boolean): boolean {
  if (proposed) return false
  return schedule.isGeneral && schedule.frequencyUnit === null && schedule.days.length === 0 && !schedule.isFlexible
}

/** The steps that hold the values of a repeat mode, in the order the flow asks them. A count or an interval has its period on the same step. A one-time habit has none. */
export function onboardingModeDetailSteps(mode: OnboardingScheduleMode): readonly OnboardingQuestionStep[] {
  return DETAIL_STEPS_BY_MODE[mode]
}

/**
 * The step after an answer inside the repeat steps. While the flow walks the steps of a mode, it is the next
 * step of that mode, then the summary. A step the summary opened by itself returns to the summary. An answer
 * can change the mode of the schedule: an interval of one day reads as fixed days. Its step is answered, so the walk ends.
 */
export function onboardingStepAfterAnswer(mode: OnboardingScheduleMode, answered: OnboardingQuestionStep, walking: boolean): OnboardingQuestionStep {
  if (!walking) return 'summary'
  const steps = onboardingModeDetailSteps(mode)
  if (answered !== 'mode' && !steps.includes(answered)) return 'summary'
  return steps[steps.indexOf(answered) + 1] ?? 'summary'
}

/**
 * Progress counts only the steps this draft still meets: the phrase, the steps the read left open,
 * the summary and the reminder. A step opened from the summary shows the position of the summary.
 */
export function onboardingGuidedPosition(step: OnboardingQuestionStep, cadencePath: readonly OnboardingQuestionStep[]): { position: number; total: number } {
  const path: OnboardingQuestionStep[] = ['what', ...cadencePath, 'summary', 'remind']
  const index = path.indexOf(step)
  return { position: (index < 0 ? path.indexOf('summary') : index) + 1, total: path.length }
}

export interface OnboardingCadenceText {
  /** A full i18n key. */
  key: string
  count: number
}

const CADENCE = 'onboarding.flow.when.cadence'

function lowerUnit(unit: OnboardingSchedule['frequencyUnit'], fallback: 'day' | 'week'): string {
  return unit ? unit.toLowerCase() : fallback
}

/** The cadence of a schedule as one full templated string, with or without the time. A habit with no set day has its own string. */
export function describeOnboardingCadence(schedule: OnboardingSchedule, timed: boolean): OnboardingCadenceText {
  const at = (base: string) => `${base}${timed ? 'At' : ''}`
  const quantity = schedule.frequencyQuantity ?? 1
  if (schedule.isFlexible) return { key: `${CADENCE}.${at('flexible')}.${lowerUnit(schedule.frequencyUnit, 'week')}`, count: quantity }
  if (schedule.frequencyUnit === null && !schedule.isGeneral) return { key: `${CADENCE}.${at('once')}`, count: 1 }
  if (schedule.days.length === 0 && schedule.isGeneral) return { key: `onboarding.flow.guided.cadence.${at('noDate')}`, count: 1 }
  if (schedule.days.length === 7 && schedule.intervalWeeks === 1) return { key: `${CADENCE}.${at('daily')}`, count: 1 }
  if (schedule.days.length > 0 && schedule.intervalWeeks === 1) return { key: `${CADENCE}.${at('fixed')}`, count: 1 }
  if (schedule.days.length > 0) return { key: `${CADENCE}.${at('intervalDays')}`, count: schedule.intervalWeeks }
  return { key: `${CADENCE}.${at('intervalUnit')}.${lowerUnit(schedule.frequencyUnit, 'day')}`, count: quantity }
}

/** The schedule fields of a saved habit: a habit of the account, or the habit that waits on this device before sign-in. */
export interface OnboardingSavedHabit {
  frequencyUnit?: FrequencyUnit | null
  frequencyQuantity?: number | null
  intervalWeeks?: number | null
  days?: readonly string[] | null
  monthDays?: readonly number[] | null
  isGeneral?: boolean | null
  isFlexible?: boolean | null
  dueTime?: string | null
  dueDate?: string | null
}

/** The schedule of a saved habit. A monthly habit that waits on this device holds its day in the due date, and a yearly habit repeats from its due date. A field the record does not hold takes the value of a habit with no repeat, no day and no time. */
export function onboardingScheduleFromSaved(saved: OnboardingSavedHabit): OnboardingSchedule {
  const monthDays = saved.monthDays ?? (saved.frequencyUnit === 'Month' && saved.dueDate ? [Number(saved.dueDate.slice(8, 10))] : undefined)
  return {
    frequencyUnit: saved.frequencyUnit ?? null,
    frequencyQuantity: saved.frequencyQuantity ?? null,
    intervalWeeks: saved.intervalWeeks ?? 1,
    days: [...(saved.days ?? [])],
    ...(monthDays?.length ? { monthDays: [...monthDays] } : {}),
    ...(saved.frequencyUnit === 'Year' && saved.dueDate ? { dueDate: saved.dueDate } : {}),
    isGeneral: saved.isGeneral ?? false,
    isFlexible: saved.isFlexible ?? false,
    dueTime: saved.dueTime ?? '',
  }
}

/**
 * What a new signed-out start draws for a habit the device draft already holds: the done step of that habit, never the
 * first question again. Null with an empty draft. https://developer.apple.com/design/human-interface-guidelines/onboarding
 */
export function resumeOnboardingFromDraft(habit: ApplyOnboardingHabit | undefined, today: Date, timeZone: string | null): { title: string; emoji: string; general: boolean; dueToday: boolean } | null {
  if (!habit) return null
  const schedule = onboardingScheduleFromSaved(habit)
  return { title: habit.title, emoji: habit.emoji ?? '', general: schedule.isGeneral, dueToday: isOnboardingHabitDueToday(schedule, today, timeZone) }
}

/** The Orbit line of the first step of a guided create flow: what to write while it is empty, what the device read once it read a part, and the rest after that. */
export function phraseLineKey(value: string, understood: boolean): 'habits.flow.what.lineEmpty' | 'habits.flow.what.lineUnderstood' | 'habits.flow.what.lineTyped' {
  if (value.trim().length === 0) return 'habits.flow.what.lineEmpty'
  return understood ? 'habits.flow.what.lineUnderstood' : 'habits.flow.what.lineTyped'
}

/** One view of the guided onboarding: an intro screen or a question step. */
export type OnboardingFlowView = OnboardingIntroScreen | OnboardingQuestionStep

/** Where the guided onboarding stands, and how it reached that view. */
export interface OnboardingGuidedNavigation {
  view: OnboardingFlowView
  direction: 1 | -1
  /** The repeat steps this draft walks, in order. */
  cadencePath: OnboardingQuestionStep[]
  /** The summary opened this step, so the answer returns to the summary. */
  editing: boolean
  /** The flow walks the steps of a repeat mode. */
  walking: boolean
  /** The step that the remind step opens after the flow returns to the When step. */
  pendingEdit: OnboardingQuestionStep | null
}

/** A target of the back action: a view, the previous step of `OnboardingFlow`, or no back action. */
export type OnboardingBackTarget = OnboardingFlowView | 'step' | null

export function isOnboardingIntroScreen(view: OnboardingFlowView): view is OnboardingIntroScreen {
  return (ONBOARDING_INTRO_SCREENS as readonly string[]).includes(view)
}

/** The first view: the intro on a first run, else the view of the step that `OnboardingFlow` opens on. */
export function onboardingInitialView(step: number, introRun: boolean): OnboardingFlowView {
  if (introRun) return 'talk'
  if (step === ONBOARDING_REMIND_STEP) return 'remind'
  return step === ONBOARDING_WHEN_STEP ? 'summary' : 'what'
}

/** The view after `OnboardingFlow` moves from one step to another. */
export function onboardingViewAfterStep(navigation: OnboardingGuidedNavigation, previous: number, step: number, needsCadence: boolean): OnboardingGuidedNavigation {
  const direction = step > previous ? 1 : -1
  if (step === ONBOARDING_WHAT_STEP) return { ...navigation, view: 'what', direction, editing: false, cadencePath: [] }
  if (step === ONBOARDING_REMIND_STEP) return { ...navigation, view: 'remind', direction, editing: false }
  if (previous === ONBOARDING_WHAT_STEP) return { ...navigation, view: needsCadence ? 'mode' : 'summary', direction, editing: false, cadencePath: needsCadence ? ['mode'] : [] }
  const target = navigation.pendingEdit ?? 'summary'
  return { ...navigation, view: target, direction, editing: target !== 'summary', pendingEdit: null }
}

/** The target of the back action on the current view. */
export function onboardingBackTarget(navigation: OnboardingGuidedNavigation, introRun: boolean): OnboardingBackTarget {
  const { view, editing, cadencePath } = navigation
  if (view === 'talk') return null
  if (isOnboardingIntroScreen(view)) return ONBOARDING_INTRO_SCREENS[ONBOARDING_INTRO_SCREENS.indexOf(view) - 1]!
  if (editing) return 'summary'
  if (view === 'what') return introRun ? 'restart' : null
  if (view === 'summary') return cadencePath.at(-1) ?? 'step'
  const index = cadencePath.indexOf(view)
  return index > 0 ? cadencePath[index - 1]! : 'step'
}

/** The status line key while a request runs: the read of the phrase, the create, or the reminder decision. */
export function onboardingRunningStatusKey(state: { suggestionPending: boolean; creating: boolean; reminderDecision: string; completionPending?: boolean }): string | null {
  if (state.suggestionPending) return 'habits.flow.what.reading'
  if (state.creating) return 'onboarding.flow.guided.creating'
  return state.reminderDecision !== 'idle' || state.completionPending ? 'onboarding.flow.guided.remind.pending' : null
}

/** The cadence of the onboarding schedule as one sentence, with the time when `timed` and the schedule has one. */
export function formatOnboardingCadence(schedule: OnboardingSchedule, timed: boolean, { translate, locale, displayTime }: FlowValueFormat): string {
  const showsTime = timed && Boolean(schedule.dueTime)
  if (schedule.dueDate && schedule.frequencyUnit === 'Year' && (schedule.frequencyQuantity ?? 1) === 1 && !schedule.isFlexible) {
    const yearly = translate('result.cadence.yearOn', { date: formatLocaleDayMonth(schedule.dueDate, locale) })
    return showsTime ? agreeHourArticle(translate('habits.form.understoodMonthDaysAt', { schedule: yearly, time: displayTime(schedule.dueTime) })) : yearly
  }
  if (schedule.monthDays?.length) {
    const words = formatHabitMonthDaySchedule(schedule.monthDays, schedule.frequencyQuantity ?? 1, translate)
    const monthly = `${words.charAt(0).toLocaleLowerCase(locale)}${words.slice(1)}`
    return showsTime ? agreeHourArticle(translate('habits.form.understoodMonthDaysAt', { schedule: monthly, time: displayTime(schedule.dueTime) })) : monthly
  }
  const cadence = describeOnboardingCadence(schedule, showsTime)
  const days = formatWeekdaySchedule(schedule.days, locale, translate, schedule.days.length > 1 || schedule.intervalWeeks > 1)
  return agreeHourArticle(translate(cadence.key, { count: cadence.count, days, time: displayTime(schedule.dueTime) }))
}

export function initialOnboardingStep(finalStepOnly: boolean, resolvingDeferredPush: boolean, resumed: boolean) {
  if (finalStepOnly) return ONBOARDING_PRO_STEP
  if (resumed) return ONBOARDING_DONE_STEP
  return resolvingDeferredPush ? ONBOARDING_REMIND_STEP : ONBOARDING_WHAT_STEP
}

export type ReminderDecision = 'idle' | 'allowing' | 'declining'

export interface SavedOnboardingHabit { sentence: string; emoji: string; schedule: OnboardingSchedule }

export interface OnboardingDecisionProps {
  step: number
  sentence: string
  locale: 'en' | 'pt-BR'
  marks: ReturnType<typeof readHabitPhrase>['consumed']
  isLive: boolean
  emoji: string
  schedule: OnboardingSchedule
  dueTime: string
  proposed: boolean
  correcting: boolean
  atLimit: boolean
  allowancePeriod?: AiAllowance['aiMessagesPeriod']
  allowance: number
  createFailed: boolean
  creating: boolean
  suggestionPending: boolean
  /** Counts the settled reads of the phrase. A phrase edited from the summary settles with no step change. */
  phraseReads: number
  reminderDecision: ReminderDecision
  reminderState: OnboardingRemindState
  createdTitle: string
  onAccount: () => void
  onSentence: (value: string) => void
  onContinueWhat: () => void
  /** A starter fills the phrase and continues in one press. */
  onStarter: (value: string) => void
  onCorrect: () => void
  onToggleDay: (day: string) => void
  onTime: (value: string) => void
  onMode: (mode: OnboardingScheduleMode) => void
  onFrequencyUnit: (unit: FrequencyUnit) => void
  onQuantity: (quantity: number) => void
  onIntervalWeeks: (intervalWeeks: number) => void
  onSave: () => void
  onAllow: () => void
  onContinueWithout: () => void
  onEditSchedule: () => void
}

export interface GuidedOnboardingCommonProps extends OnboardingDecisionProps {
  /** The emoji of the habit: the one the model proposed or the one the person chose, or empty. */
  habitEmoji: string
  /** True while the emoji is the proposal of the model. A choice of the person clears it. */
  emojiProposed: boolean
  onEmoji: (emoji: string) => void
  offline: boolean
  /** The current shell notices, such as a failure and the read verification. */
  notices: React.ReactNode
  /** Absent while a deferred push registration is recovered. */
  onBack?: () => void
  /** Leaves onboarding. Absent once the habit exists. */
  onSkip?: () => void
  /** The close after Create did not save the habit. The remind step states it with its own failure. */
  leaveFailed: boolean
}

export interface OnboardingSentenceText {
  habit: string
  cadence: string
  time: string
}

function lowerOnboardingFirst(title: string, locale: string): string {
  const [first = '', second = ''] = title
  if (second !== '' && second === second.toLocaleUpperCase(locale) && second !== second.toLocaleLowerCase(locale)) return title
  return first.toLocaleLowerCase(locale) + title.slice(1)
}

export function buildOnboardingSentenceText(
  schedule: OnboardingSchedule,
  title: string,
  format: FlowValueFormat,
): OnboardingSentenceText {
  return {
    habit: lowerOnboardingFirst(title, format.locale),
    cadence: formatOnboardingCadence(schedule, false, format),
    time: format.displayTime(schedule.dueTime),
  }
}

const ONBOARDING_DETAIL_VIEWS: readonly OnboardingFlowView[] = ['days', 'quantity', 'interval']
type OnboardingSentenceQuestion = 'mode' | 'days' | 'time' | null
const ONBOARDING_SENTENCE_QUESTION_KEY: Record<Exclude<OnboardingSentenceQuestion, null>, string> = {
  mode: 'onboarding.flow.sentence.modeQuestion',
  days: 'onboarding.flow.when.daysLabel',
  time: 'onboarding.flow.guided.time.question',
}

export function deriveOnboardingSentenceView(
  view: OnboardingFlowView,
  schedule: OnboardingSchedule,
  text: OnboardingSentenceText,
  t: (key: string, values?: Record<string, string>) => string,
) {
  const hasTime = Boolean(schedule.dueTime)
  const daysMissing = view === 'days' && schedule.days.length === 0
  const question: OnboardingSentenceQuestion = view === 'mode' ? 'mode' : daysMissing ? 'days' : view === 'time' && !hasTime ? 'time' : null
  const cadenceShown = (view === 'summary' || view === 'time' || ONBOARDING_DETAIL_VIEWS.includes(view)) && !daysMissing
  const timeShown = view === 'summary' || (view === 'time' && hasTime)
  const timeText = hasTime ? text.time : t('onboarding.flow.when.anyTime')
  const cadenceEnd = (timeShown ? (hasTime ? t('onboarding.flow.sentence.timeComma') : ',') : '.') || undefined
  const label = (part: OnboardingQuestionStep, value: string) =>
    t('onboarding.flow.sentence.change', { part: t(`onboarding.flow.guided.summary.${part}`), value })
  return {
    hasTime,
    cadenceShown,
    timeShown,
    timeText,
    cadenceEnd,
    detailActive: ONBOARDING_DETAIL_VIEWS.includes(view),
    questionKey: question ? ONBOARDING_SENTENCE_QUESTION_KEY[question] : null,
    label,
  }
}

export function buildOnboardingWeekdayOptions(t: (key: string) => string) {
  return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => ({
    value: day,
    label: t(`onboarding.flow.when.days.${day.toLowerCase()}`),
    accessibleLabel: t(`onboarding.flow.when.daysLong.${day.toLowerCase()}`),
  }))
}

export function deriveOnboardingCountDeskModel(
  schedule: OnboardingSchedule,
  kind: 'quantity' | 'interval',
  t: (key: string, values?: Record<string, number>) => string,
) {
  const count = schedule.frequencyQuantity ?? 1
  const unit = schedule.frequencyUnit ?? (kind === 'quantity' ? 'Week' : 'Day')
  return {
    count,
    unit,
    word: kind === 'quantity' ? t(`onboarding.flow.when.quantityUnit.${unit.toLowerCase()}`, { count }) : undefined,
    lessLabel: t(kind === 'quantity' ? 'onboarding.flow.when.quantityLess' : 'onboarding.flow.when.frequencyLess'),
    moreLabel: t(kind === 'quantity' ? 'onboarding.flow.when.quantityMore' : 'onboarding.flow.when.frequencyMore'),
    unitOptions: ONBOARDING_UNIT_OPTIONS.map((value) => ({ value, label: t(`onboarding.flow.when.units.${value.toLowerCase()}`) })),
  }
}
