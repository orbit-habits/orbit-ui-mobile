import type { FlowStepView } from '../contracts/flow'
import type { ChecklistItem, FrequencyUnit } from '../types/habit'
import type { Profile } from '../types/profile'
import { createAiAllowanceTranslator } from '../utils/ai-allowance'
import { parseAPIDate } from '../utils/dates'
import { proposedWhenChoice } from '../utils/habit-flow'
import {
  formHoldsTimelessReminder,
  shiftCalendarDate,
  type HabitWhenChoice,
} from '../utils/habit-flow-answers'
import {
  endDateAfterMonths,
  endDateBase,
  endTimeAfter,
  HABIT_LENGTHS,
  habitEndDateChoice,
  habitLengthChoice,
} from '../utils/habit-flow-choices'
import {
  describeDateReadFailure,
  habitFlowNamesAnswer,
  habitFlowOptions,
  habitFlowSelectionAnswer,
  type HabitFlowOptionId,
} from '../utils/habit-flow-details'
import type {
  HabitFlowOptionalId,
  HabitFlowStepKey,
} from '../utils/habit-flow-navigation'
import {
  habitRepeatMode,
  isHabitDailySchedule,
  type HabitFormController,
  type HabitRepeatMode,
} from '../utils/habit-form-helpers'
import { formatLocaleDate } from '../utils/locale-format'
import { validateEndTime } from '../validation/habit-form'
import type { WhenPreview } from './guided-habit-flow-core'
import type { StateSetter } from './state-adapter'

type ViewStateHook = {
  <State>(initial: State | (() => State)): [State, StateSetter<State>]
  <State = undefined>(): [State | undefined, StateSetter<State | undefined>]
}

const WHEN_REFUSAL_KEYS = {
  past: 'habits.flow.when.past',
  unresolved: 'habits.flow.when.unresolved',
  taskRepeat: 'habits.form.recurrenceRequiresHabit',
} as const

function scheduleChoice(values: { frequencyUnit?: unknown; isFlexible?: boolean; days?: readonly string[] | null }): 'fixed' | null {
  return values.frequencyUnit || values.isFlexible || (values.days ?? []).length > 0 ? 'fixed' : null
}

function whenPreviewWords(preview: WhenPreview | null, locale: string): string | undefined {
  if (!preview) return undefined
  return preview.kind === 'repeat'
    ? preview.text
    : formatLocaleDate(preview.date, locale, { weekday: 'long', day: 'numeric', month: 'long' })
}

function dayNumberHint(today: string | null, offset: number): string | undefined {
  return today === null ? undefined : String(Number(shiftCalendarDate(today, offset).slice(8, 10)))
}

function resolveShownWhenText(
  text: string | null,
  proposed: boolean,
  guess: string | null,
  proposedWords: string,
): { keeping: boolean; shownText: string } {
  return {
    keeping: proposed && text === null,
    shownText: text ?? (proposed && guess === null ? proposedWords : ''),
  }
}

async function resolveOrbitWhenInterpretation(
  words: string,
  interpretWhenWords: (words: string) => Promise<
    | { kind: 'stale' | 'resolved' }
    | { kind: 'failed'; error: unknown }
    | { kind: keyof typeof WHEN_REFUSAL_KEYS }
  >,
  allowanceText: ReturnType<typeof createAiAllowanceTranslator>,
  t: (key: string) => string,
  setPreview: (value: WhenPreview | null) => void,
  setIssue: (issue: string | undefined) => void,
): Promise<void> {
  const read = await interpretWhenWords(words)
  if (read.kind === 'stale') return
  if (read.kind === 'resolved') {
    setPreview(null)
    setIssue(undefined)
    return
  }
  setIssue(read.kind === 'failed' ? describeDateReadFailure(read.error, allowanceText) : t(WHEN_REFUSAL_KEYS[read.kind]))
}

function buildWhenOptions(today: string | null, t: (key: string) => string) {
  const dayUnknown = today === null
  return [
    { value: 'today', label: t('habits.flow.when.today'), hint: dayNumberHint(today, 0), disabled: dayUnknown },
    { value: 'tomorrow', label: t('habits.flow.when.tomorrow'), hint: dayNumberHint(today, 1), disabled: dayUnknown },
    { value: 'everyDay', label: t('habits.flow.when.everyDay'), disabled: dayUnknown },
    { value: 'fixed', label: t('onboarding.flow.guided.mode.fixed') },
    { value: 'noDate', label: t('habits.flow.when.noDate') },
  ]
}

export function createUseWhenStepController({ useState }: { useState: ViewStateHook }) {
  return function useWhenStepController({
    flow,
    watchedValues,
    dueDate,
    isGeneral,
    proposedWords,
    locale,
    profile,
    t,
  }: {
    flow: {
      mode: 'create' | 'edit'
      today: string | null
      current: { step: string }
      proposals: { schedule: boolean }
      answers: { when: boolean }
      interpretingDate: boolean
      interpretWhenWords: (words: string) => Promise<
        | { kind: 'stale' | 'resolved' }
        | { kind: 'failed'; error: unknown }
        | { kind: keyof typeof WHEN_REFUSAL_KEYS }
      >
      previewWhenWords: (words: string) => WhenPreview | null
      readWhenWords: (words: string) => keyof typeof WHEN_REFUSAL_KEYS | null
      keepProposedWhen: () => void
      open: (step: HabitFlowStepKey) => void
      answerWhen: (choice: HabitWhenChoice) => void
      chooseDate: (date: string) => void
    }
    watchedValues: Parameters<typeof proposedWhenChoice>[0]
    dueDate: string
    isGeneral: boolean
    proposedWords: string
    locale: string
    profile: Profile | undefined
    t: (key: string, values?: Record<string, string | number | Date>) => string
  }) {
    const allowanceText = createAiAllowanceTranslator(t, profile, locale)
    const [text, setText] = useState<string | null>(null)
    const [calendarAsked, setCalendarAsked] = useState(false)
    const [issue, setIssue] = useState<string | undefined>()
    const [held, setHeld] = useState<{ step: string; preview: WhenPreview | null } | null>(null)
    const preview = held?.step === flow.current.step ? held.preview : null
    const setPreview = (value: WhenPreview | null) => setHeld({ step: flow.current.step, preview: value })
    const answered = flow.answers.when || flow.proposals.schedule || flow.mode === 'edit'
    const guess = answered ? proposedWhenChoice({ ...watchedValues, isGeneral }, flow.today ?? undefined) : null
    const { keeping, shownText } = resolveShownWhenText(text, flow.proposals.schedule, guess, proposedWords)
    const chosenWhen = answered ? guess ?? scheduleChoice(watchedValues) : null

    const typeText = (value: string) => {
      setText(value)
      setIssue(undefined)
      setPreview(flow.previewWhenWords(value))
    }
    const dropWords = () => {
      setText(null)
      setIssue(undefined)
      setPreview(null)
    }
    const choose = (value: string) => {
      dropWords()
      if (value === 'fixed') flow.open('repeat')
      else flow.answerWhen(value as HabitWhenChoice)
    }
    const submitText = () => {
      if (flow.interpretingDate) return
      const trimmed = shownText.trim()
      if (keeping || (trimmed === '' && dueDate !== '')) {
        flow.keepProposedWhen()
        return
      }
      if (trimmed === '' && chosenWhen) {
        choose(chosenWhen)
        return
      }
      const refusal = flow.readWhenWords(shownText)
      if (!refusal) setPreview(null)
      if (refusal === 'unresolved') {
        setIssue(undefined)
        void resolveOrbitWhenInterpretation(shownText, flow.interpretWhenWords, allowanceText, t, setPreview, setIssue)
        return
      }
      setIssue(refusal ? t(WHEN_REFUSAL_KEYS[refusal]) : undefined)
    }
    return {
      calendarAsked,
      setCalendarAsked,
      issue,
      shownDate: preview?.kind === 'date' ? preview.date : dueDate,
      repeatWords: whenPreviewWords(preview, locale),
      guess,
      keeping,
      shownText,
      wordsWait: flow.today === null && !keeping && shownText.trim() !== '',
      nothingYet: shownText.trim() === '' && !chosenWhen && dueDate === '',
      proposedLabel: t('habits.detail.proposed'),
      chosenWhen,
      typeText,
      dropWords,
      choose,
      submitText,
      chooseCalendarDate: (date: string) => {
        if (date) {
          dropWords()
          flow.chooseDate(date)
        }
      },
      options: buildWhenOptions(flow.today, t),
    }
  }
}

export function deriveGuidedRepeatStep({
  every,
  setEvery,
  locked,
  isGeneral,
  unit,
  flexible,
  days,
  quantity,
  getCurrentFrequency,
  setDaysAndIntervalDefault,
  controller,
  t,
}: {
  every: boolean
  setEvery: (every: boolean) => void
  locked: boolean
  isGeneral: boolean
  unit: FrequencyUnit | null
  flexible: boolean
  days: string[]
  quantity: number | null
  getCurrentFrequency: () => { frequencyUnit?: FrequencyUnit | null; frequencyQuantity?: number | null }
  setDaysAndIntervalDefault: () => void
  controller: Pick<HabitFormController, 'setSchedule' | 'setScheduleMode'>
  t: (key: string) => string
}) {
  const way = habitRepeatMode({ days, every, flexible, quantity, unit })
  const missesDay = way === 'days' && !locked && !isGeneral && days.length === 0
    && !isHabitDailySchedule([], flexible, unit, quantity)
  const choose = (next: HabitRepeatMode) => {
    if (locked || next === way) return
    setEvery(next === 'unit')
    if (next === 'times') {
      controller.setScheduleMode(true)
      const { frequencyUnit, frequencyQuantity } = getCurrentFrequency()
      if (frequencyUnit === 'Day') controller.setSchedule('Week', Math.max(3, frequencyQuantity ?? 3), true)
      return
    }
    controller.setSchedule(next === 'unit' ? unit ?? 'Day' : 'Day', 1, false)
    if (next === 'unit') setDaysAndIntervalDefault()
  }
  return {
    way,
    missesDay,
    choose,
    line: way === 'times' ? t('onboarding.flow.guided.quantity.question') : way === 'unit' ? t('habits.form.frequency') : t('onboarding.flow.when.daysLabel'),
    options: [
      { value: 'days' as const, label: t('habits.flow.repeat.everyN') },
      { value: 'unit' as const, label: t('habits.form.every') },
      { value: 'times' as const, label: t('habits.flow.repeat.timesIn') },
    ],
    reserved: unit === null && !flexible && !isGeneral,
  }
}

export function deriveGuidedDurationStep({
  dueTime,
  dueEndTime,
  choosingTime,
  setChoosingTime,
  setEnd,
  t,
}: {
  dueTime: string
  dueEndTime: string
  choosingTime: boolean
  setChoosingTime: (choosing: boolean) => void
  setEnd: (value: string) => void
  t: (key: string) => string
}) {
  const error = validateEndTime(dueTime, dueEndTime)
  const chosen = habitLengthChoice(dueTime, dueEndTime, choosingTime)
  return {
    error,
    chosen,
    choose: (value: string) => {
      setChoosingTime(value === 'time')
      if (value === 'none') setEnd('')
      else if (value !== 'time') setEnd(endTimeAfter(dueTime, Number(value)) ?? '')
    },
    options: [
      ...HABIT_LENGTHS.map((minutes) => ({
        value: String(minutes),
        label: minutes === 60 ? '1 h' : `${minutes} min`,
        disabled: endTimeAfter(dueTime, minutes) === null,
      })),
      { value: 'none', label: t('habits.flow.duration.none') },
      { value: 'time', label: t('habits.sentence.chooseTime') },
    ],
  }
}

export function deriveGuidedEndDateStep({
  today,
  dueDate,
  endDate,
  choosingDay,
  setChoosingDay,
  setEnd,
  onAdvance,
  t,
}: {
  today: string | null
  dueDate: string
  endDate: string
  choosingDay: boolean
  setChoosingDay: (choosing: boolean) => void
  setEnd: (value: string) => void
  onAdvance: () => void
  t: (key: string) => string
}) {
  const base = endDateBase(today, dueDate)
  const chosen = habitEndDateChoice(endDate, base, choosingDay)
  return {
    chosen,
    choose: (value: string, via?: 'arrow') => {
      setChoosingDay(value === 'day')
      if (value === 'none') {
        setEnd('')
        if (via !== 'arrow') onAdvance()
      } else if (value !== 'day' && base) {
        setEnd(endDateAfterMonths(base, Number(value)))
      }
    },
    options: [
      { value: 'none', label: t('habits.sentence.never') },
      { value: '1', label: t('habits.sentence.inOneMonth'), disabled: today === null },
      { value: '3', label: t('habits.sentence.inThreeMonths'), disabled: today === null },
      { value: 'day', label: t('habits.sentence.chooseDay') },
    ],
  }
}

export function createGuidedMoreDoorsBuilder<TIcon>(
  icons: Readonly<Record<HabitFlowOptionId, TIcon>>,
) {
  const paired: Readonly<Record<HabitFlowOptionId, readonly [string, TIcon]>> = {
    time: ['habits.flow.summary.time', icons.time],
    reminder: ['habits.flow.summary.reminder', icons.reminder],
    reminderKind: ['habits.flow.summary.reminder', icons.reminderKind],
    duration: ['habits.flow.summary.duration', icons.duration],
    type: ['habits.flow.summary.type', icons.type],
    emoji: ['habits.flow.summary.emoji', icons.emoji],
    'optional:description': ['habits.form.description', icons['optional:description']],
    'optional:checklist': ['habits.form.checklist', icons['optional:checklist']],
    'optional:subHabits': ['habits.detail.inside', icons['optional:subHabits']],
    'optional:avoid': ['habits.form.avoidGroup', icons['optional:avoid']],
    'optional:tags': ['habits.form.tags', icons['optional:tags']],
    'optional:goals': ['habits.form.goals', icons['optional:goals']],
    'optional:endDate': ['habits.form.ending', icons['optional:endDate']],
    'optional:parent': ['habits.flow.optional.parentRow', icons['optional:parent']],
  }
  return (input: Omit<Parameters<typeof buildGuidedMoreDoors<TIcon>>[0], 'icons'>) =>
    buildGuidedMoreDoors({ ...input, icons: paired })
}

export function buildGuidedMoreDoors<TIcon>({
  mode,
  isGeneral,
  showEndDate,
  canSplit,
  hasParent,
  watched,
  subHabitTitles,
  parentValue,
  selectedTagIds,
  tags,
  selectedGoalIds,
  linkedGoals,
  goals,
  displayTime,
  locale,
  t,
  icons,
}: {
  mode: 'create' | 'edit'
  isGeneral: boolean
  showEndDate: boolean
  canSplit: boolean
  hasParent: boolean
  watched: Parameters<typeof formHoldsTimelessReminder>[0] & {
    dueTime?: string | null
    dueEndTime?: string | null
    reminderEnabled?: boolean
    emoji?: string | null
    description?: string | null
    checklistItems?: readonly ChecklistItem[] | null
    isBadHabit?: boolean
    endDate?: string | null
  }
  subHabitTitles?: readonly string[]
  parentValue?: string
  selectedTagIds: readonly string[]
  tags: readonly { id: string; name: string }[]
  selectedGoalIds: readonly string[]
  linkedGoals?: readonly { id: string; title: string }[]
  goals?: readonly { id: string; title: string }[]
  displayTime: (value: string) => string
  locale: string
  t: (key: string) => string
  icons: Readonly<Record<HabitFlowOptionId, readonly [nameKey: string, icon: TIcon]>>
}) {
  const count = (value: number) => (value > 0 ? String(value) : undefined)
  const time = (value: string | null | undefined) => (value ? displayTime(value) : undefined)
  const endDate = watched.endDate ?? ''
  const reminder = watched.reminderEnabled ? t('habits.flow.summary.withReminder') : undefined
  const values: Partial<Record<HabitFlowOptionId, string>> = {
    time: time(watched.dueTime),
    duration: time(watched.dueEndTime),
    reminder,
    reminderKind: reminder,
    emoji: watched.emoji || undefined,
    'optional:description': watched.description || undefined,
    'optional:checklist': count((watched.checklistItems ?? []).length),
    'optional:subHabits': habitFlowNamesAnswer(subHabitTitles ?? [], locale),
    'optional:avoid': watched.isBadHabit ? t('habits.flow.optional.yes') : undefined,
    'optional:parent': parentValue,
    'optional:tags': habitFlowSelectionAnswer(selectedTagIds, tags, (tag) => tag.name, locale),
    'optional:goals': habitFlowSelectionAnswer(selectedGoalIds, [...(linkedGoals ?? []), ...(goals ?? [])], (goal) => goal.title, locale),
    'optional:endDate': endDate ? formatLocaleDate(endDate, locale) : undefined,
  }
  const doors = habitFlowOptions({
    mode,
    isGeneral,
    canSplit,
    hasParent,
    canEnd: showEndDate,
    hasTime: Boolean(watched.dueTime),
    timelessReminder: formHoldsTimelessReminder(watched),
  })
  return doors.map((id) => ({ id, label: t(icons[id][0]), icon: icons[id][1], value: values[id] }))
}

export function getHabitAnchorDay(startDate: string): number {
  return (startDate ? parseAPIDate(startDate) : new Date()).getDate()
}

export function buildOptionalHostedViews({
  t,
  onContinue,
  descriptionInput,
  childrenField,
  parentField,
}: {
  t: (key: string) => string
  onContinue: () => void
  descriptionInput: FlowStepView['free']
  childrenField: FlowStepView['free'] | ((depth: number) => FlowStepView['free'])
  parentField: FlowStepView['free']
}): Partial<Record<HabitFlowStepKey, FlowStepView>> {
  const primary = { next: true, label: t('habits.flow.continue'), onPress: onContinue }
  const view = (id: HabitFlowOptionalId, free: FlowStepView['free']): FlowStepView => ({
    question: t(`habits.flow.optional.${id}`),
    line: null,
    free,
    primary,
  })
  return {
    'optional:description': view('description', descriptionInput),
    'optional:subHabits': view('subHabits', typeof childrenField === 'function' ? childrenField(0) : childrenField),
    'optional:parent': view('parent', parentField),
  }
}
