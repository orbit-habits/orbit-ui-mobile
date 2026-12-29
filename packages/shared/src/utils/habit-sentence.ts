import { formatConjunctionList } from './conjunction-list'
import { formHoldsTimelessReminder } from './habit-flow-answers'
import { describeHabitResult, formatHabitCadenceOn, optimisticHabitResult } from './habit-flow'
import type { HabitFlowOptionalId, HabitFlowStepKey } from './habit-flow-navigation'
import { agreeHourArticle } from './hour-article'
import { formatLocaleDate, formatLocaleDayInSentence, formatLocaleDayMonth } from './locale-format'

const WORD = '\u0000'

type Translate = (key: string, values?: Record<string, string | number>) => string

export type HabitSentenceWordId = 'what' | 'when' | 'time' | 'remind' | 'type' | 'duration' | 'slip' | `optional:${HabitFlowOptionalId}`

/** A piece of the sentence: plain text, or a word that opens its answers on the desk. */
export type HabitSentencePiece =
  | { kind: 'text'; text: string }
  | { kind: 'word'; id: HabitSentenceWordId; text: string; end: string }

export interface HabitSentenceInput {
  title: string
  itemType: 'task' | 'habit' | null | undefined
  isGeneral: boolean
  isBadHabit: boolean
  /** The repeat in words, or a date in words, or an empty text when the item has neither. */
  when: string
  whenIsDate: boolean
  /** The time as the person reads it, or an empty text. */
  time: string
  /** The reminder times in words, or an empty text. */
  reminders: string
  description: string
  checklistCount: number
  subHabitCount: number
  tags: string
  tagCount: number
  goals: string
  goalCount: number
  endDate: string
  endTime: string
  slipAlert: boolean
  /** The words of the question that has no answer yet: it shows in place of the pieces that follow. */
  upTo?: 'what' | 'when' | 'time' | 'remind' | 'all'
  /** Show the type sentence, which a person chose on purpose. */
  typeChosen?: boolean
}

/** An English title that starts with an -ing verb ("eating sweets") reads right after "stop". Any other title reads right after "avoid:". */
export function startsWithGerund(title: string): boolean {
  return /^\p{L}{3,}ing(?=\s|$)/u.test(title.trim())
}

function lowerFirst(text: string): string {
  const [firstWord = ''] = text.split(/[\s-]/u, 1)
  if (/\p{Lu}/u.test(firstWord.slice(1))) return text
  return text.charAt(0).toLowerCase() + text.slice(1)
}

function fragment(translate: Translate, key: string, id: HabitSentenceWordId, word: string, values: Record<string, string | number> = {}): HabitSentencePiece[] {
  const [lead, after = ''] = translate(key, { ...values, word: WORD }).split(WORD)
  const before = id === 'time' && lead ? agreeHourArticle(lead + word).slice(0, -word.length) : lead
  const pieces: HabitSentencePiece[] = []
  if (before) pieces.push({ kind: 'text', text: before })
  pieces.push({ kind: 'word', id, text: word, end: '' })
  if (after) pieces.push({ kind: 'text', text: after })
  return pieces
}

function tie(pieces: HabitSentencePiece[]): HabitSentencePiece[] {
  const out: HabitSentencePiece[] = []
  for (const piece of pieces) {
    const last = out.at(-1)
    if (piece.kind === 'text' && last?.kind === 'word') {
      const punctuation = /^[.,]+/.exec(piece.text)?.[0] ?? ''
      if (punctuation) {
        last.end += punctuation
        const rest = piece.text.slice(punctuation.length)
        if (rest) out.push({ kind: 'text', text: rest })
        continue
      }
    }
    out.push(piece.kind === 'text' ? { ...piece } : piece)
  }
  return out
}

const joinSentences = (parts: HabitSentencePiece[][]): HabitSentencePiece[] => parts.flatMap((part, index) => (index === 0 ? part : [{ kind: 'text', text: ' ' }, ...part]))

type Translate2 = Translate
const REACH = ['what', 'when', 'time', 'remind', 'all']

function timePieces(input: Readonly<HabitSentenceInput>, translate: Translate2): HabitSentencePiece[] {
  if (input.time) {
    const at = fragment(translate, 'habits.sentence.at', 'time', input.time)
    return at[0]?.kind === 'text' && at[0].text.startsWith(',') ? at : [{ kind: 'text', text: ' ' }, ...at]
  }
  return []
}

function mainSentence(input: Readonly<HabitSentenceInput>, translate: Translate2, reach: number): HabitSentencePiece[] {
  const title = lowerFirst(input.title.trim())
  const main: HabitSentencePiece[] = input.isBadHabit
    ? fragment(translate, 'habits.sentence.wantStop', 'what', title, { form: startsWithGerund(title) ? 'gerund' : 'other' })
    : fragment(translate, 'habits.sentence.want', 'what', title)
  if (reach >= 1 && (input.when || reach > 1)) {
    main.push({ kind: 'text', text: ' ' })
    if (input.when) main.push(...fragment(translate, input.whenIsDate ? 'habits.sentence.on' : 'habits.sentence.every', 'when', input.when))
    else main.push({ kind: 'word', id: 'when', text: translate('habits.sentence.noDate'), end: '' })
  }
  if (reach >= 2) main.push(...timePieces(input, translate))
  main.push({ kind: 'text', text: '.' })
  return main
}

function detailSentences(input: Readonly<HabitSentenceInput>, translate: Translate2): HabitSentencePiece[][] {
  const out: HabitSentencePiece[][] = []
  const say = (key: string, id: HabitSentenceWordId, word: string, values?: Record<string, string | number>) => out.push(fragment(translate, key, id, word, values))
  if (input.typeChosen) say('habits.sentence.type', 'type', translate(input.itemType === 'task' ? 'habits.sentence.typeTask' : 'habits.sentence.typeHabit'))
  if (input.description) say('habits.sentence.note', 'optional:description', input.description)
  if (input.checklistCount > 0) say('habits.sentence.steps', 'optional:checklist', translate('habits.sentence.stepsCount', { count: input.checklistCount }))
  if (input.subHabitCount > 0) say('habits.sentence.parts', 'optional:subHabits', translate('habits.sentence.partsCount', { count: input.subHabitCount }))
  if (input.slipAlert) say('habits.sentence.slip', 'slip', translate('habits.sentence.slipWord'))
  if (input.tagCount > 0) say('habits.sentence.tags', 'optional:tags', input.tags, { count: input.tagCount })
  if (input.goalCount > 0) say('habits.sentence.goals', 'optional:goals', input.goals, { count: input.goalCount })
  if (input.endDate) say('habits.sentence.end', 'optional:endDate', input.endDate)
  if (input.endTime && input.time) say('habits.sentence.until', 'duration', input.endTime)
  return out
}

/**
 * The sentence of a habit. It holds only what the person already said, and each sentence ends with a full stop.
 * A word that the person can press carries the id of its step.
 */
export function buildHabitSentence(input: Readonly<HabitSentenceInput>, translate: Translate2): HabitSentencePiece[] {
  const reach = REACH.indexOf(input.upTo ?? 'all')
  const sentences: HabitSentencePiece[][] = [mainSentence(input, translate, reach)]
  if (reach >= 3 && input.reminders) sentences.push(fragment(translate, 'habits.sentence.remind', 'remind', input.reminders))
  if (reach >= 4) sentences.push(...detailSentences(input, translate))
  return tie(joinSentences(sentences))
}

/** The step of the flow that a word of the sentence opens. */
export function habitSentenceStep(id: HabitSentenceWordId, item: { itemType?: 'task' | 'habit' | null; isGeneral: boolean } & Pick<HabitSentenceFormValues, 'dueTime' | 'repeatReminder' | 'scheduledReminders'>): HabitFlowStepKey {
  switch (id) {
    case 'what': return 'what'
    case 'when': return item.itemType === 'habit' && !item.isGeneral ? 'repeat' : 'when'
    case 'time': return 'time'
    case 'remind': return item.isGeneral || !item.dueTime || formHoldsTimelessReminder(item) ? 'reminderKind' : 'reminder'
    case 'type': return 'type'
    case 'duration': return 'duration'
    case 'slip': return 'slipAlert'
    default: return id
  }
}

/** The word of the sentence that a step has in change. */
export function habitSentenceWordOfStep(step: HabitFlowStepKey): HabitSentenceWordId | null {
  switch (step) {
    case 'what': return 'what'
    case 'when': case 'repeat': return 'when'
    case 'time': return 'time'
    case 'reminder': case 'reminderKind': return 'remind'
    case 'type': return 'type'
    case 'duration': return 'duration'
    case 'slipAlert': return 'slip'
    default: return step.startsWith('optional:') ? (step as HabitSentenceWordId) : null
  }
}

function habitSentenceReach(step: HabitFlowStepKey): HabitSentenceInput['upTo'] {
  switch (step) {
    case 'what': return 'what'
    case 'when': case 'repeat': return 'when'
    case 'time': return 'time'
    case 'reminder': case 'reminderKind': return 'remind'
    default: return 'all'
  }
}

/** While a core step is open, the sentence shows only what the person already said: a repeat with no day yet, and a time with no answer, stay out. */
export function answeredHabitSentence(input: HabitSentenceInput, step: HabitFlowStepKey, answered: Readonly<{ when: boolean; time: boolean }>,
  values: Readonly<Pick<HabitSentenceFormValues, 'days' | 'frequencyUnit' | 'isFlexible'>>): HabitSentenceInput {
  const reach = habitSentenceReach(step)
  const repeats = step === 'repeat' && Boolean(values.isFlexible || values.frequencyUnit || values.days?.length)
  return {
    ...input,
    upTo: reach,
    when: reach === 'when' && !answered.when && !repeats ? '' : input.when,
    time: reach === 'time' && step !== 'time' && !answered.time ? '' : input.time,
  }
}

/** The reminder times of a habit in words, in the order of the clock: "at the time and 15 minutes before". */
export function describeReminderTimes(minutes: readonly number[], translate: Translate, join: (items: string[]) => string): string {
  const unique = [...new Set(minutes)].sort((a, b) => a - b)
  return join(unique.map((value) => {
    if (value === 0) return translate('habits.sentence.atTime')
    const side = value < 0 ? 'after' : 'before'
    const distance = Math.abs(value)
    if (distance % 1440 === 0) return translate(`habits.sentence.${side}Days`, { count: distance / 1440 })
    if (distance % 60 === 0) return translate(`habits.sentence.${side}Hours`, { count: distance / 60 })
    return translate(`habits.sentence.${side}Minutes`, { count: distance })
  }))
}

/** The form values that the sentence reads. */
export interface HabitSentenceFormValues {
  title?: string | null
  itemType?: 'task' | 'habit' | null
  isGeneral: boolean
  isBadHabit?: boolean | null
  frequencyUnit?: Parameters<typeof optimisticHabitResult>[0]['frequencyUnit']
  frequencyQuantity?: number | null
  isFlexible?: boolean
  days?: readonly string[] | null
  monthDays?: readonly number[] | null
  intervalWeeks?: number | null
  dueDate?: string | null
  dueTime?: string | null
  dueEndTime?: string | null
  reminderEnabled?: boolean | null
  scheduledReminders?: readonly unknown[] | null
  repeatReminder?: unknown
  description?: string | null
  checklistItems?: readonly unknown[] | null
  endDate?: string | null
  slipAlertEnabled?: boolean | null
}

export interface HabitSentenceContext {
  translate: Translate
  locale: string
  /** The day of the account, for the year of a date. Null until the profile loads. */
  today: string | null
  displayTime: (time: string | null | undefined) => string
  /** The reminder times in minutes before the time. */
  reminderTimes: readonly number[]
  tags: readonly string[]
  goals: readonly string[]
  subHabitCount: number
  /** The time that stands in the sentence while the hour is in change and the form holds none. */
  timeFallback?: string
}

const dateWords = (date: string, today: string | null, locale: string): string => (today ? formatLocaleDayInSentence(date, today, locale) : formatLocaleDayMonth(date, locale))

function cadenceWords(values: Readonly<HabitSentenceFormValues>, startDate: string, { translate, locale }: Readonly<HabitSentenceContext>): string {
  const schedule = describeHabitResult(optimisticHabitResult({
    itemType: values.itemType, frequencyUnit: values.frequencyUnit, frequencyQuantity: values.frequencyQuantity,
    isFlexible: values.isFlexible, days: values.days, monthDays: values.monthDays, intervalWeeks: values.intervalWeeks,
  }), 'created').cadence
  return schedule ? formatHabitCadenceOn(schedule, startDate, locale, translate) : ''
}

/** The sentence input of the form values: the repeat or the date in words, the time, the reminders and the optional pieces. */
export function habitSentenceInputFromForm(values: Readonly<HabitSentenceFormValues>, context: Readonly<HabitSentenceContext>): HabitSentenceInput {
  const { translate, locale, displayTime } = context
  const dueDate = values.dueDate ?? ''
  const dueTime = values.dueTime || context.timeFallback || ''
  const dated = !values.isGeneral && dueDate !== ''
  const cadence = cadenceWords(values, dated ? dueDate : '', context)
  const join = (items: string[]) => formatConjunctionList(items, locale)
  const joinWhole = (items: string[]) => join(items.map((item) => item.replaceAll(' ', '\u00a0')))
  let reminders = ''
  if (values.reminderEnabled) {
    if (values.repeatReminder) reminders = translate('habits.flow.reminderKind.repeat').toLowerCase()
    else if (!values.isGeneral && (values.scheduledReminders?.length ?? 0) > 0) reminders = translate('habits.flow.reminderKind.scheduled').toLowerCase()
    else if (dueTime) reminders = describeReminderTimes(context.reminderTimes, translate, joinWhole)
  }
  return {
    title: values.title ?? '',
    itemType: values.itemType,
    isGeneral: values.isGeneral,
    isBadHabit: values.isBadHabit === true,
    when: cadence || (dated ? dateWords(dueDate, context.today, locale) : ''),
    whenIsDate: !cadence && dated,
    time: dueTime ? displayTime(dueTime) : '',
    reminders,
    description: (values.description ?? '').trim(),
    checklistCount: values.checklistItems?.length ?? 0,
    subHabitCount: context.subHabitCount,
    tags: join([...context.tags]),
    tagCount: context.tags.length,
    goals: join([...context.goals]),
    goalCount: context.goals.length,
    endDate: values.endDate ? formatLocaleDate(values.endDate, locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '',
    endTime: values.dueEndTime ? displayTime(values.dueEndTime) : '',
    slipAlert: values.isBadHabit === true && values.slipAlertEnabled === true,
  }
}
