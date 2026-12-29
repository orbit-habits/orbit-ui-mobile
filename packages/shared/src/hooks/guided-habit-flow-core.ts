import type { z } from 'zod'
import type { DateInterpretation, HabitPhraseReadRequest, HabitPhraseReadResponse } from '../types/habit'
import type { SupportedLocale } from '../types/profile'
import { getAccountDay } from '../utils/dates'
import { isCalendarDate } from '../utils/date-phrase-parser'
import { phraseLeavesWordsUnread, phraseSettlesTime, readPhraseCoverage, remainingHabitFlowSteps, resetCoveredAnswers, type HabitFlowAnswers, type HabitFlowStepId } from '../utils/habit-flow'
import { answerHabitReminder, answerHabitTime, answerHabitWhen, formHoldsTimelessReminder, habitRepeatLacksStart, type HabitFlowFormPort, type HabitWhenChoice } from '../utils/habit-flow-answers'
import { guardHabitReadPatch, habitFlowFieldStep, isShortWeekdayWord, readHabitPhraseDate, readHabitPhraseValues, readHabitWhenWords, type HabitPhraseDate } from '../utils/habit-flow-details'
import {
  advanceHabitFlow,
  habitFlowPosition,
  openHabitFlowStep,
  retreatHabitFlow,
  settleHabitFlow,
  startHabitFlow,
  type HabitFlowDetailStep,
  type HabitFlowNavigation,
  type HabitFlowStepKey,
} from '../utils/habit-flow-navigation'
import {
  applyHabitEmojiSuggestion,
  buildHabitFormPatchFromSuggestion,
  createHabitFormController,
  releaseHabitPhraseOwnership,
  type HabitFormController,
  type HabitFormControllerOptions,
  type HabitFormSuggestionPatch,
  type HabitPhraseFormOwnership,
  type GuidedHabitFlowInitialDraftState,
} from '../utils/habit-form-helpers'
import { extractBackendErrorCode } from '../utils/error-utils'
import { getHabitPhraseTitle } from '../utils/habit-phrase-title'
import { habitPhraseRepeats, nextHabitPhraseYearDate, readTypedHabitPhrase, type HabitPhraseRead, type HabitPhraseSpan } from '../utils/habit-phrase-parser'
import { resolveSupportedLocale } from '../utils/locale-format'
import { markHabitChoice } from '../utils/suggestion-ownership'
import type { habitFormSchema } from '../validation'
import type { StateHook, StateSetter } from './state-adapter'

const CORE_ORDER: readonly HabitFlowStepKey[] = ['what', 'when', 'time', 'reminder', 'summary']

type HabitFormInput = z.input<typeof habitFormSchema>
type DeliberateType = 'task' | 'habit' | null
type FlowTarget = HabitFlowDetailStep | HabitFlowStepId
const TIME_ANSWER_FIELDS = ['dueTime', 'dueEndTime', 'reminderEnabled', 'scheduledReminders', 'repeatReminder'] as const
const SCHEDULE_FIELDS = ['itemType', 'frequencyUnit', 'frequencyQuantity', 'isFlexible', 'days', 'monthDays', 'intervalWeeks'] as const
type ScheduleField = (typeof SCHEDULE_FIELDS)[number]

export interface GuidedHabitFlowAdapters {
  useState: StateHook
  useEffect: (effect: () => void | (() => void), dependencies?: readonly unknown[]) => void
  useMemo: <Value>(calculate: () => Value, dependencies: readonly unknown[]) => Value
  useCallback: <Callback extends (...args: never[]) => unknown>(callback: Callback, dependencies: readonly unknown[]) => Callback
  useRef: <Value>(initial: Value) => { current: Value }
}

/** The form writes and reads the flow needs. Each app builds it over its own form instance. */
export interface GuidedHabitFlowForm {
  getValues: () => Pick<HabitFormInput, 'title' | 'dueDate' | 'dueTime' | 'dueEndTime' | 'isGeneral' | 'emoji' | 'reminderEnabled' | 'scheduledReminders' | 'repeatReminder' | ScheduleField>
  setField: (field: keyof HabitFormInput, value: unknown) => void
}

/** The part of the form helpers the flow calls. The helpers of each app satisfy it as they are. */
export interface GuidedHabitFlowHelpers {
  isGeneral: boolean
  toggleDay: (day: string, daily?: boolean) => void
  chooseItemType: (type: 'task' | 'habit') => void
  setOneTime: () => void
  setRecurring: (restoreDraft?: boolean) => void
  setFlexible: (restoreDraft?: boolean) => void
  setGeneral: () => void
  backendFocusRequest: number
  backendFocusField: 'title' | 'description' | undefined
}

type GuidedHabitModeSwitches = Pick<GuidedHabitFlowHelpers, 'chooseItemType' | 'setOneTime' | 'setRecurring' | 'setFlexible' | 'setGeneral'>

export interface GuidedHabitFlowOptions {
  mode: 'create' | 'edit'
  startStep?: FlowTarget
  initialDraftState?: GuidedHabitFlowInitialDraftState
  onFlowStateChange?: (state: { answers: HabitFlowAnswers; deliberateType: 'task' | 'habit' | null }) => void
  lockedGeneral: boolean | null
  onReminderEnabledChange?: (enabled: boolean) => void
  onSlipAlertEnabledChange?: (enabled: boolean) => void
  /** The words of the phrase the form applied. The modal removes them from the title it saves. */
  onPhraseOwnershipChange?: (ownership: HabitPhraseFormOwnership) => void
  locale: string
  timeZone: string | null | undefined
  isOnline: boolean
  helpers: GuidedHabitFlowHelpers
  form: GuidedHabitFlowForm
  watched: Pick<HabitFormInput, 'title' | 'itemType' | 'dueDate' | 'dueTime' | 'frequencyUnit' | 'isFlexible'>
  readPhrase: (request: HabitPhraseReadRequest) => Promise<HabitPhraseReadResponse | null>
  /** Asks Orbit to read a date in words that the device cannot read. It spends one message of the allowance. */
  interpretDate: (request: { phrase: string; language: string }) => Promise<DateInterpretation>
  /** The allowance has no message left, so Orbit does not read the date. */
  atOrbitLimit: boolean
  /** Asks Orbit for the repeat, the checklist and the sub-habits of the title, and writes them into the form of the modal. */
  suggestSetup?: HabitFormControllerOptions['action']
  /** Writes the proposal into the form. The ownership holds what the person chose, which the write skips. */
  applySchedule: (patch: HabitFormSuggestionPatch, ownership: HabitPhraseFormOwnership) => boolean
}

/** The values the free read proposed. A proposal shows with the proposed state until the person changes it. */
export interface GuidedHabitProposals {
  schedule: boolean
  time: boolean
  emoji: boolean
}

/** What the flow gives its step views: the place in the flow, the answers it holds and the actions of each step. */
export interface GuidedHabitFlowState {
  answers: HabitFlowAnswers
  answerReminder: (remind: boolean) => void
  answerTime: (time: string | null) => void
  answerWhen: (choice: HabitWhenChoice) => void
  /** Keeps the proposed repeat as the answer of the When step. */
  keepProposedWhen: () => void
  advance: (nextSteps?: readonly HabitFlowStepKey[], nextAnswers?: HabitFlowAnswers) => void
  back: () => boolean
  changeTitle: (value: string) => void
  chooseItemType: GuidedHabitModeSwitches['chooseItemType']
  chooseDate: (date: string) => void
  chooseEmoji: (emoji: string) => void
  controller: HabitFormController
  current: HabitFlowNavigation
  leavePhrase: () => Promise<void>
  localRead: HabitPhraseRead
  markTypeDeliberate: (type: 'task' | 'habit') => void
  mode: 'create' | 'edit'
  offline: boolean
  open: (target: HabitFlowDetailStep | HabitFlowStepId) => void
  position: ReturnType<typeof habitFlowPosition>
  /** The title that the create modal saves: the typed words without the repeat, the time and the date that the form holds from them. */
  savedTitle: (title: string, isGeneral: boolean) => string
  proposals: GuidedHabitProposals
  reading: boolean
  /** A phrase read ran while the open step was on the screen, so a proposal can arrive there. The step keeps the place of each control that a proposal adds. */
  awaitsProposal: boolean
  /** The person types a time that is not complete yet. A read that arrives later proposes no time. */
  touchTime: () => void
  /** Reads the words of the date step and answers it. Null when the words answered or the account day is unknown; else the refusal the step states. */
  readWhenWords: (text: string) => WhenRefusal | null
  /** Asks Orbit to read the words that the device refused as unresolved. It answers the step when Orbit finds the date. */
  interpretWhenWords: (text: string) => Promise<WhenInterpretation>
  /** Orbit is reading the date of the When step. */
  interpretingDate: boolean
  /** Reads the words while the person types, on the device. It changes no field: the host shows a date in the date field and a repeat under the words field. */
  previewWhenWords: (text: string) => WhenPreview | null
  replace: (target: HabitFlowDetailStep) => void
  steps: HabitFlowStepId[]
  suggestEmoji: () => Promise<void>
  suggestSetup: () => Promise<void>
  /** Why the last emoji suggestion for this phrase gave no emoji. Null while there is nothing to tell. */
  emojiMiss: EmojiMiss | null
  /** The account day. Null while the account time zone is unknown: the flow writes no day and waits. */
  today: string | null
  usedAiRead: boolean
}

export type EmojiMiss = 'limit' | 'failed' | 'empty'

/** Why the words of the date step did not answer it. A repeat on a task the person chose keeps the task. */
export type WhenRefusal = 'past' | 'unresolved' | 'taskRepeat'
/** What Orbit read in the words that the device refused. Resolved answered the step; stale means the person moved on. */
export type WhenInterpretation = { kind: 'resolved' } | { kind: 'unresolved' } | { kind: 'past' } | { kind: 'stale' } | { kind: 'failed'; error: unknown }
/** What the device reads in the words while the person types: a date, which the date field shows, or a repeat with its words. */
export type WhenPreview = { kind: 'date'; date: string } | { kind: 'repeat'; text: string }

const NO_PROPOSALS: GuidedHabitProposals = { schedule: false, time: false, emoji: false }

interface LiveFlow {
  step: HabitFlowStepKey
  answers: HabitFlowAnswers
  deliberateType: DeliberateType
}

interface PhraseReadInput {
  options: Readonly<GuidedHabitFlowOptions>
  switches: GuidedHabitModeSwitches
  live: { current: LiveFlow }
  localRead: HabitPhraseRead
  typedDate: HabitPhraseDate | null
  setProposals: StateSetter<GuidedHabitProposals>
  ownership: { current: HabitPhraseFormOwnership }
  emojiPicks: { current: number }
  touched: { current: HabitFlowAnswers }
  advance: (nextSteps?: readonly HabitFlowStepKey[], nextAnswers?: HabitFlowAnswers) => void
  stepsAfter: (nextAnswers: HabitFlowAnswers) => HabitFlowStepId[]
  startRepeat: () => void
}

interface FlowAnswerInput {
  options: Readonly<GuidedHabitFlowOptions>
  controller: HabitFormController
  deliberateType: DeliberateType
  step: HabitFlowStepKey
  port: HabitFlowFormPort
  today: string | null
  supportedLocale: ReturnType<typeof resolveSupportedLocale>
  readAnswers: () => HabitFlowAnswers
  setAnswers: StateSetter<HabitFlowAnswers>
  setProposals: StateSetter<GuidedHabitProposals>
  advance: (nextSteps?: readonly HabitFlowStepKey[], nextAnswers?: HabitFlowAnswers) => void
  stepsAfter: (nextAnswers: HabitFlowAnswers) => HabitFlowStepId[]
  startRepeat: () => void
  releasePhraseDate: () => void
  holdYearDay: (read: HabitPhraseRead) => void
  touched: { current: HabitFlowAnswers }
  choose: (field: 'cadence' | 'dueTime') => void
}

function missedRead(): null {
  return null
}

function readSchedule(form: GuidedHabitFlowForm): string {
  const values = form.getValues()
  return JSON.stringify(SCHEDULE_FIELDS.map((field) => values[field] ?? null))
}

function clearTypedProposals(proposals: GuidedHabitProposals, read: HabitPhraseRead, typedDate: boolean): GuidedHabitProposals {
  const time = proposals.time && read.dueTime === null
  const schedule = proposals.schedule && !habitPhraseRepeats(read) && !typedDate
  return time === proposals.time && schedule === proposals.schedule ? proposals : { ...proposals, time, schedule }
}

/**
 * The state of the guided habit flow, shared by web and mobile. It is a view over the form state the modal owns,
 * never a second form model: every answer writes the modal's habit form fields, so the request is the
 * same. Each app passes its React hooks, its form and its locale. A date typed in the phrase makes a task on that day
 * until a step sets the When. When the phrase loses the date, the date the flow opened with comes back.
 */
export function createUseGuidedHabitFlow({ useState, useEffect, useMemo, useCallback, useRef }: GuidedHabitFlowAdapters) {
  function useFormController({ form, helpers, watched, lockedGeneral, atOrbitLimit, suggestSetup, initialDraftState, onReminderEnabledChange, onSlipAlertEnabledChange, onPhraseOwnershipChange }: Readonly<GuidedHabitFlowOptions>, switches: GuidedHabitModeSwitches, deliberateType: DeliberateType, readAnswers: () => HabitFlowAnswers) {
    const ownership = useRef<HabitPhraseFormOwnership>(initialDraftState?.phraseOwnership ?? { cadence: false, dueTime: false })
    const frequencyUnit = watched.frequencyUnit
    const isFlexible = watched.isFlexible ?? false
    const ownPhraseDate = useCallback((span: HabitPhraseSpan | null) => {
      const held = ownership.current.date ?? null
      if (held?.start === span?.start && held?.end === span?.end) return
      ownership.current = { ...ownership.current, date: span }
      onPhraseOwnershipChange?.(ownership.current)
    }, [onPhraseOwnershipChange])
    const setup = useRef(suggestSetup)
    useEffect(() => { setup.current = suggestSetup }, [suggestSetup])
    const controller = useMemo(() => createHabitFormController({
      action: () => setup.current?.() ?? null,
      atLimit: atOrbitLimit,
      lockedGeneral,
      onReminderEnabledChange,
      onSlipAlertEnabledChange,
      target: {
        hasSchedule: () => isFlexible || Boolean(frequencyUnit),
        getOwnership: () => ownership.current,
        setOwnership: (next) => {
          ownership.current = next
          onPhraseOwnershipChange?.(next)
        },
        updateProposal: () => {},
        setOneTime: () => {
          if (deliberateType === 'habit' || readAnswers().when) return
          if (form.getValues().itemType === 'habit') switches.chooseItemType('task')
          switches.setOneTime()
        },
        setRecurring: switches.setRecurring,
        setFlexible: switches.setFlexible,
        setGeneral: switches.setGeneral,
        setField: (field, value) => form.setField(field, value),
        toggleDay: helpers.toggleDay,
      },
    }), [deliberateType, form, helpers, readAnswers, switches, frequencyUnit, isFlexible, lockedGeneral, atOrbitLimit, onPhraseOwnershipChange, onReminderEnabledChange, onSlipAlertEnabledChange])
    const choose = useCallback((field: 'cadence' | 'dueTime') => {
      ownership.current = markHabitChoice(releaseHabitPhraseOwnership(ownership.current, field), field)
      onPhraseOwnershipChange?.(ownership.current)
    }, [onPhraseOwnershipChange])
    return { controller, ownership, ownPhraseDate, choose }
  }

  function useLatestState<State>(initial: State): [State, StateSetter<State>, () => State] {
    const [state, setState] = useState<State>(initial)
    const latest = useRef(state)
    const read = useCallback(() => latest.current, [])
    const set: StateSetter<State> = useCallback((update) => {
      latest.current = typeof update === 'function' ? (update as (current: State) => State)(latest.current) : update
      setState(latest.current)
    }, [])
    return [state, set, read]
  }

  function useModeSwitches(form: GuidedHabitFlowForm, helpers: GuidedHabitFlowHelpers, setAnswers: StateSetter<HabitFlowAnswers>, readProposals: () => GuidedHabitProposals): GuidedHabitModeSwitches {
    return useMemo(() => {
      const hold = <Args extends unknown[]>(switchMode: (...args: Args) => void) => (...args: Args) => {
        const before = form.getValues()
        const held = TIME_ANSWER_FIELDS.map((field) => [field, before[field]] as const)
        const droppedTime = Boolean(before.dueTime)
        const wasGeneral = Boolean(before.isGeneral)
        const timeIsProposal = readProposals().time
        switchMode(...args)
        const after = form.getValues()
        if (wasGeneral || after.isGeneral) {
          if (droppedTime && !after.dueTime) setAnswers((value) => (value.time ? { ...value, time: false } : value))
          return
        }
        if (timeIsProposal) return
        for (const [field, value] of held) if (JSON.stringify(value ?? null) !== JSON.stringify(after[field] ?? null)) form.setField(field, value)
      }
      return {
        chooseItemType: hold(helpers.chooseItemType),
        setOneTime: hold(helpers.setOneTime),
        setRecurring: hold(helpers.setRecurring),
        setFlexible: hold(helpers.setFlexible),
        setGeneral: hold(helpers.setGeneral),
      }
    }, [form, helpers, readProposals, setAnswers])
  }

  function usePhraseDate(form: GuidedHabitFlowForm, port: HabitFlowFormPort, ownPhraseDate: (span: HabitPhraseSpan | null) => void) {
    const held = useRef<{ date: string; before: string } | null>(null)
    const holdPhraseDate = useCallback((found: HabitPhraseDate | null) => {
      const current = held.current
      if (found === null) {
        if (current === null) return
        held.current = null
        ownPhraseDate(null)
        if (form.getValues().dueDate === current.date) port.setField('dueDate', current.before)
        return
      }
      ownPhraseDate(found.span)
      if (current?.date === found.date) return
      held.current = { date: found.date, before: current ? current.before : form.getValues().dueDate ?? '' }
      port.chooseItemType('task')
      port.setOneTime()
      port.setField('datePhrase', '')
      port.setField('dateIssue', '')
      port.setField('dueDate', found.date)
    }, [form, ownPhraseDate, port])
    const releasePhraseDate = useCallback(() => {
      if (held.current === null) return
      held.current = null
      ownPhraseDate(null)
    }, [ownPhraseDate])
    return { holdPhraseDate, releasePhraseDate }
  }

  function useYearDayStart(form: GuidedHabitFlowForm, port: HabitFlowFormPort, today: string | null) {
    const held = useRef<{ date: string; before: string } | null>(null)
    const holdYearDay = useCallback((read: HabitPhraseRead) => {
      const date = read.cadence === 'yearly' && read.yearDay && today !== null ? nextHabitPhraseYearDate(read.yearDay, today) : null
      const current = held.current
      if (date === null) {
        if (current === null) return
        held.current = null
        if (form.getValues().dueDate === current.date) port.setField('dueDate', current.before)
        return
      }
      held.current = { date, before: current ? current.before : form.getValues().dueDate ?? '' }
      port.setField('dueDate', date)
    }, [form, port, today])
    const settleYearDay = useCallback(() => {
      const current = held.current
      if (current === null) return
      held.current = null
      const values = form.getValues()
      if (values.frequencyUnit !== 'Year' && values.dueDate === current.date) port.setField('dueDate', current.before)
    }, [form, port])
    return { holdYearDay, settleYearDay }
  }

  function useAnsweredScheduleController(controller: HabitFormController, setProposals: StateSetter<GuidedHabitProposals>, setAnswers: StateSetter<HabitFlowAnswers>, releasePhraseDate: () => void, settleYearDay: () => void, makeHabit: () => void, startRepeat: () => void): HabitFormController {
    return useMemo(() => {
      const answered = (write: () => void) => {
        releasePhraseDate()
        makeHabit()
        write()
        settleYearDay()
        startRepeat()
        setProposals((value) => (value.schedule ? { ...value, schedule: false } : value))
        setAnswers((value) => (value.when ? value : { ...value, when: true }))
      }
      return {
        ...controller,
        setScheduleMode: (flexible) => answered(() => controller.setScheduleMode(flexible)),
        setSchedule: (unit, quantity, flexible) => answered(() => controller.setSchedule(unit, quantity, flexible)),
        setRecurrence: (schedule) => answered(() => controller.setRecurrence(schedule)),
        toggleDay: (day, daily, selectedDays) => answered(() => controller.toggleDay(day, daily, selectedDays)),
        toggleMonthDay: (day, anchorDay, selectedMonthDays) => answered(() => controller.toggleMonthDay(day, anchorDay, selectedMonthDays)),
        setQuantity: (quantity) => answered(() => controller.setQuantity(quantity)),
        setIntervalWeeks: (intervalWeeks) => answered(() => controller.setIntervalWeeks(intervalWeeks)),
      }
    }, [controller, makeHabit, releasePhraseDate, setAnswers, setProposals, settleYearDay, startRepeat])
  }

  function usePhraseOwnershipSync(controller: HabitFormController, title: string, itemType: HabitFormInput['itemType'], isGeneral: boolean, locale: SupportedLocale) {
    const last = useRef({ title, itemType, isGeneral })
    useEffect(() => {
      const previous = last.current
      last.current = { title, itemType, isGeneral }
      const stoppedRepeating = (itemType === 'task' && previous.itemType !== 'task') || (isGeneral && !previous.isGeneral)
      if (previous.title !== title || !stoppedRepeating) return
      controller.reconcilePhraseOwnership(readTypedHabitPhrase(title, locale, itemType, isGeneral))
    }, [controller, isGeneral, itemType, locale, title])
  }

  function useOpeningRead(mode: 'create' | 'edit', skipRead: boolean, applyRead: (read: HabitPhraseRead, date: HabitPhraseDate | null) => void, localRead: HabitPhraseRead, typedDate: HabitPhraseDate | null) {
    const opened = useRef(false)
    useEffect(() => {
      if (opened.current) return
      opened.current = true
      if (mode === 'create' && !skipRead) applyRead(localRead, typedDate)
    }, [applyRead, localRead, mode, skipRead, typedDate])
  }

  function useNavigation(mode: 'create' | 'edit', steps: readonly HabitFlowStepId[], answers: HabitFlowAnswers, startStep?: FlowTarget) {
    const [navigation, setNavigation] = useState<HabitFlowNavigation>(() => (mode === 'edit' && startStep ? openHabitFlowStep(startHabitFlow(mode), startStep) : startHabitFlow(mode)))
    const current = settleHabitFlow(navigation, steps)
    const step = current.step
    const advance = useCallback((nextSteps: readonly HabitFlowStepKey[] = steps, nextAnswers: HabitFlowAnswers = answers) => setNavigation((value) => {
      const settled = settleHabitFlow(value, steps)
      if (settled.step !== step) return settled
      const answersWhen = step === 'repeat' && settled.trail.at(-1) === 'when' && (nextAnswers.when || mode === 'edit')
      const from = answersWhen ? advanceHabitFlow(settled, steps) : settled
      if (from.trail.length > 0) return advanceHabitFlow(from, steps)
      const holds = (candidate: HabitFlowStepKey) => (candidate === 'when' || candidate === 'time') && nextAnswers[candidate]
      const after = CORE_ORDER.slice(CORE_ORDER.indexOf(from.step) + 1).find((candidate) => nextSteps.includes(candidate) && !holds(candidate))
      return after ? { step: after, trail: [], direction: 1 } : settled
    }), [answers, mode, steps, step])
    const back = useCallback(() => {
      const previous = retreatHabitFlow(settleHabitFlow(navigation, steps), steps)
      if (previous) setNavigation(previous)
      return previous !== null
    }, [navigation, steps])
    const open = useCallback((target: FlowTarget) => setNavigation((value) => openHabitFlowStep(value, target)), [])
    const replace = useCallback((target: HabitFlowDetailStep) => setNavigation((value) => ({ ...value, step: target, direction: 1 })), [])
    return { current, position: habitFlowPosition(current, steps), advance, back, open, replace }
  }

  function useFlowAnswers({ options, controller, deliberateType, step, port, today, supportedLocale, readAnswers, setAnswers, setProposals, advance, stepsAfter, startRepeat, releasePhraseDate, holdYearDay, touched, choose }: FlowAnswerInput) {
    const { form, mode, locale, timeZone, isOnline, atOrbitLimit, interpretDate } = options
    const dateRead = useRef(0)
    const [interpretingDate, setInterpretingDate] = useState(false)
    useEffect(() => () => { dateRead.current += 1 }, [])
    useEffect(() => {
      dateRead.current += 1
      setInterpretingDate(false)
    }, [step])
    const answerStep = useCallback((answered: keyof HabitFlowAnswers, withTime = false) => {
      dateRead.current += 1
      setInterpretingDate(false)
      if (answered === 'when') releasePhraseDate()
      const nextAnswers = { ...readAnswers(), [answered]: true, ...(withTime ? { time: true } : {}) }
      setAnswers(nextAnswers)
      advance(stepsAfter(nextAnswers), nextAnswers)
    }, [advance, readAnswers, releasePhraseDate, setAnswers, stepsAfter])
    const answerWhen = useCallback((choice: HabitWhenChoice) => {
      if (today === null && choice !== 'noDate') return
      choose('cadence')
      answerHabitWhen(port, choice, today ?? '')
      setProposals((value) => ({ ...value, schedule: false }))
      answerStep('when')
    }, [answerStep, choose, port, today])
    const chooseDate = useCallback((date: string) => {
      choose('cadence')
      port.chooseItemType('task')
      port.setOneTime()
      port.setField('datePhrase', '')
      port.setField('dateIssue', '')
      port.setField('dueDate', date)
      setProposals((value) => ({ ...value, schedule: false }))
      answerStep('when')
    }, [answerStep, choose, port])
    const readWords = useCallback((text: string) => today === null ? null : readHabitWhenWords(text, {
      referenceDate: today, locale, timeZone, language: supportedLocale, allowPast: mode === 'edit', itemType: form.getValues().itemType, deliberateType,
    }), [deliberateType, form, locale, mode, supportedLocale, timeZone, today])
    const readWhenWords = useCallback((text: string): WhenRefusal | null => {
      const words = readWords(text)
      if (words === null) return null
      if (words.kind === 'date') { chooseDate(words.date); return null }
      if (words.kind !== 'repeat') return words.kind
      if (deliberateType === 'task') return 'taskRepeat'
      const phraseTime = form.getValues().dueTime
      controller.readPhrase(true, { ...words.read, dueTime: null })
      if (words.read.dueTime) controller.setDueTime(words.read.dueTime)
      else port.setField('dueTime', phraseTime ?? '')
      setProposals((value) => ({ ...value, schedule: false, time: words.read.dueTime ? false : value.time }))
      port.chooseItemType('habit')
      holdYearDay(words.read)
      startRepeat()
      answerStep('when', words.read.dueTime !== null)
      return null
    }, [answerStep, chooseDate, controller, deliberateType, form, holdYearDay, port, readWords, startRepeat])
    const interpretWhenWords = useCallback(async (text: string): Promise<WhenInterpretation> => {
      const phrase = text.trim()
      if (today === null || phrase === '' || !isOnline || atOrbitLimit) return { kind: 'unresolved' }
      dateRead.current += 1
      const ticket = dateRead.current
      setInterpretingDate(true)
      try {
        const response = await interpretDate({ phrase, language: locale })
        if (ticket !== dateRead.current) return { kind: 'stale' }
        if (response.referenceDate !== today || !response.date || !isCalendarDate(response.date)) return { kind: 'unresolved' }
        if (mode === 'create' && response.date < today) return { kind: 'past' }
        chooseDate(response.date)
        return { kind: 'resolved' }
      } catch (error) {
        return ticket === dateRead.current ? { kind: 'failed', error } : { kind: 'stale' }
      } finally {
        if (ticket === dateRead.current) setInterpretingDate(false)
      }
    }, [atOrbitLimit, chooseDate, interpretDate, isOnline, locale, mode, today])
    const previewWhenWords = useCallback((text: string): WhenPreview | null => {
      dateRead.current += 1
      touched.current = { ...touched.current, when: true }
      setInterpretingDate(false)
      if (isShortWeekdayWord(text)) return null
      const words = readWords(text)
      if (words?.kind === 'repeat') return { kind: 'repeat', text: text.trim() }
      if (words?.kind !== 'date' || deliberateType === 'habit') return null
      return { kind: 'date', date: words.date }
    }, [deliberateType, readWords, touched])
    const keepProposedWhen = useCallback(() => {
      setProposals((value) => ({ ...value, schedule: false }))
      answerStep('when')
    }, [answerStep, setProposals])
    const answerTime = useCallback((time: string | null) => {
      choose('dueTime')
      answerHabitTime(port, time, formHoldsTimelessReminder(form.getValues()))
      setProposals((value) => ({ ...value, time: false }))
      answerStep('time')
    }, [answerStep, choose, form, port])
    const answerReminder = useCallback((remind: boolean) => {
      answerHabitReminder(port, remind)
      advance()
    }, [advance, port])
    return { answerWhen, keepProposedWhen, chooseDate, readWhenWords, interpretWhenWords, interpretingDate, previewWhenWords, answerTime, answerReminder }
  }

  function useLiveFlow(step: HabitFlowStepKey, answers: HabitFlowAnswers, deliberateType: DeliberateType) {
    const live = useRef<LiveFlow>({ step, answers, deliberateType })
    useEffect(() => { live.current = { step, answers, deliberateType } }, [live, step, answers, deliberateType])
    return live
  }

  function usePhraseReads({ options, switches, live, localRead, typedDate, setProposals, ownership, emojiPicks, touched, advance, stepsAfter, startRepeat }: PhraseReadInput) {
    const { form, mode, lockedGeneral, isOnline, locale, readPhrase, applySchedule, watched } = options
    const [readingPhrase, setReadingPhrase] = useState(false)
    const [readingEmoji, setReadingEmoji] = useState(false)
    const [emojiMiss, setEmojiMiss] = useState<{ phrase: string; why: EmojiMiss } | null>(null)
    const [usedAiRead, setUsedAiRead] = useState(false)
    const lastReadPhrase = useRef<string | null>(null)
    const phraseRead = useRef(0)
    useEffect(() => () => { phraseRead.current += 1 }, [])
    const title = watched.title
    const hasDate = Boolean(watched.dueDate)
    const latest = useRef({ typedDate, startRepeat })
    useEffect(() => { latest.current = { typedDate, startRepeat } }, [typedDate, startRepeat])

    const applyFreeRead = useCallback((response: HabitPhraseReadResponse, typed: ReturnType<typeof readHabitPhraseValues>) => {
      const { answers, deliberateType } = live.current
      const { dueTime: timeBefore, dueEndTime, emoji: emojiBefore, isGeneral } = form.getValues()
      const patch = guardHabitReadPatch(buildHabitFormPatchFromSuggestion(response), {
        deliberateType,
        whenSet: answers.when || touched.current.when,
        timeSet: answers.time || touched.current.time || Boolean(dueEndTime),
        emojiSet: emojiPicks.current > 0,
        typed,
        undated: lockedGeneral === true || isGeneral === true,
      })
      const scheduleBefore = readSchedule(form)
      const takesRepeat = patch.mode !== 'oneTime' && !ownership.current.chose?.cadence
      if (takesRepeat && deliberateType === null && form.getValues().itemType !== 'habit') switches.chooseItemType('habit')
      applySchedule(patch, ownership.current)
      const { dueTime: timeAfter, emoji: emojiAfter } = form.getValues()
      const gaveSchedule = patch.mode !== 'oneTime' && readSchedule(form) !== scheduleBefore
      const gaveTime = Boolean(timeAfter) && timeAfter !== timeBefore
      const gaveEmoji = Boolean(emojiAfter) && emojiAfter !== emojiBefore
      setUsedAiRead(true)
      setProposals((value) => ({
        schedule: gaveSchedule || value.schedule,
        time: gaveTime || (value.time && timeAfter === timeBefore),
        emoji: gaveEmoji || (value.emoji && emojiAfter === emojiBefore),
      }))
    }, [applySchedule, emojiPicks, form, live, lockedGeneral, ownership, setProposals, switches, touched])

    const leavePhrase = useCallback(async () => {
      const phrase = title.trim()
      const asksReader = mode === 'create' && isOnline && phrase !== lastReadPhrase.current && phraseLeavesWordsUnread(phrase, localRead, hasDate)
      startRepeat()
      advance(stepsAfter(live.current.answers))
      if (!asksReader) return
      lastReadPhrase.current = phrase
      phraseRead.current += 1
      const ticket = phraseRead.current
      setReadingPhrase(true)
      const response = await readPhrase({ phrase, language: locale }).catch(missedRead)
      if (ticket !== phraseRead.current) return
      setReadingPhrase(false)
      if (!response || form.getValues().title.trim() !== phrase) return
      applyFreeRead(response, readHabitPhraseValues(phrase, localRead, latest.current.typedDate))
      latest.current.startRepeat()
    }, [advance, applyFreeRead, form, hasDate, isOnline, live, locale, localRead, mode, readPhrase, startRepeat, stepsAfter, title])

    const suggestEmoji = useCallback(async () => {
      const phrase = title.trim()
      if (!phrase || !isOnline) return
      const picks = emojiPicks.current
      setReadingEmoji(true)
      setEmojiMiss(null)
      let why: EmojiMiss = 'empty'
      const response = await readPhrase({ phrase, language: locale }).catch((error: unknown) => {
        why = extractBackendErrorCode(error) === 'PAY_GATE' ? 'limit' : 'failed'
        return null
      })
      setReadingEmoji(false)
      if (emojiPicks.current !== picks || form.getValues().title.trim() !== phrase) return
      const applied = applyHabitEmojiSuggestion(response?.emoji ?? null, form.getValues().emoji, (emoji) => form.setField('emoji', emoji))
      if (applied) setProposals((value) => ({ ...value, emoji: true }))
      else if (!response?.emoji) setEmojiMiss({ phrase, why })
    }, [emojiPicks, form, isOnline, locale, readPhrase, setProposals, title])

    return { leavePhrase, suggestEmoji, emojiMiss: emojiMiss?.phrase === title.trim() ? emojiMiss.why : null, readingPhrase, reading: readingPhrase || readingEmoji, usedAiRead }
  }

  function useAwaitsProposal(step: HabitFlowStepKey, readingPhrase: boolean): boolean {
    const [awaitingStep, setAwaitingStep] = useState<HabitFlowStepKey | null>(null)
    const next = readingPhrase || awaitingStep === step ? step : null
    if (next !== awaitingStep) setAwaitingStep(next)
    return next !== null
  }

  function useAccountDayArrival(today: string | null, apply: () => void) {
    const waiting = useRef(today === null)
    useEffect(() => {
      if (!waiting.current || today === null) return
      waiting.current = false
      apply()
    }, [apply, today])
  }

  function useFieldErrorSteps(helpers: GuidedHabitFlowHelpers, open: (step: FlowTarget) => void) {
    const seen = useRef(helpers.backendFocusRequest)
    useEffect(() => {
      if (helpers.backendFocusRequest === seen.current) return
      seen.current = helpers.backendFocusRequest
      const target = habitFlowFieldStep(helpers.backendFocusField)
      if (target !== 'summary') open(target)
    }, [helpers.backendFocusField, helpers.backendFocusRequest, open])
  }

  return function useGuidedHabitFlow(options: Readonly<GuidedHabitFlowOptions>): GuidedHabitFlowState {
    const { form, helpers, mode, lockedGeneral, locale, timeZone, isOnline, watched, initialDraftState, onFlowStateChange } = options
    const today = timeZone === undefined ? null : getAccountDay(new Date(), timeZone)
    const [answers, setAnswers, readAnswers] = useLatestState<HabitFlowAnswers>(initialDraftState?.answers ?? { when: false, time: false })
    const [proposals, setProposals, readProposals] = useLatestState<GuidedHabitProposals>(NO_PROPOSALS)
    const [deliberateType, setDeliberateType] = useState<DeliberateType>(initialDraftState?.deliberateType ?? null)
    const flowStateCallbackRef = useRef(onFlowStateChange)
    useEffect(() => { flowStateCallbackRef.current = onFlowStateChange }, [onFlowStateChange])
    useEffect(() => { flowStateCallbackRef.current?.({ answers, deliberateType }) }, [answers, deliberateType])
    const switches = useModeSwitches(form, helpers, setAnswers, readProposals)
    const { controller, ownership, ownPhraseDate, choose } = useFormController(options, switches, deliberateType, readAnswers)
    const isGeneral = helpers.isGeneral
    const supportedLocale = resolveSupportedLocale(locale)
    const localRead = useMemo(() => readTypedHabitPhrase(watched.title, supportedLocale, deliberateType, isGeneral), [deliberateType, isGeneral, supportedLocale, watched.title])
    const readDate = useCallback((title: string, read: HabitPhraseRead) => {
      const dated = today !== null && mode === 'create' && deliberateType !== 'habit' && !isGeneral && lockedGeneral !== true
      return dated ? readHabitPhraseDate(title, read, { referenceDate: today, locale, timeZone }) : null
    }, [deliberateType, isGeneral, locale, lockedGeneral, mode, timeZone, today])
    const typedDate = useMemo(() => readDate(watched.title, localRead), [localRead, readDate, watched.title])

    const port: HabitFlowFormPort = useMemo(() => ({
      setField: (field, value) => form.setField(field, value),
      chooseItemType: switches.chooseItemType,
      setOneTime: switches.setOneTime,
      setRecurring: switches.setRecurring,
      setGeneral: switches.setGeneral,
      setReminderEnabled: (enabled) => controller.setReminderEnabled(enabled),
    }), [controller, form, switches])
    const { holdPhraseDate, releasePhraseDate: releaseTypedDate } = usePhraseDate(form, port, ownPhraseDate)
    const { holdYearDay, settleYearDay } = useYearDayStart(form, port, today)
    const releasePhraseDate = useCallback(() => {
      releaseTypedDate()
      settleYearDay()
    }, [releaseTypedDate, settleYearDay])

    const applyRead = useCallback((read: HabitPhraseRead, date: HabitPhraseDate | null) => {
      controller.readPhrase(true, read)
      if (deliberateType === null && habitPhraseRepeats(read) && form.getValues().itemType !== 'habit') switches.chooseItemType('habit')
      holdPhraseDate(date)
      holdYearDay(read)
    }, [controller, deliberateType, form, holdPhraseDate, holdYearDay, switches])
    useOpeningRead(mode, initialDraftState !== undefined, applyRead, localRead, typedDate)
    usePhraseOwnershipSync(controller, watched.title, watched.itemType, isGeneral, supportedLocale)

    const changeTitle = useCallback((value: string) => {
      form.setField('title', value)
      if (mode === 'edit') return
      const read = readTypedHabitPhrase(value, supportedLocale, deliberateType, isGeneral)
      const date = readDate(value, read)
      applyRead(read, date)
      setAnswers((current) => resetCoveredAnswers(current, readPhraseCoverage(read, date !== null)))
      setProposals((current) => clearTypedProposals(current, read, date !== null))
    }, [applyRead, deliberateType, form, isGeneral, mode, readDate, supportedLocale])

    const steps = remainingHabitFlowSteps({
      mode,
      hasDateOrRepeat: isGeneral || readPhraseCoverage(localRead, typedDate !== null).coversDateOrRepeat,
      hasTime: Boolean(watched.dueTime) && !proposals.time,
      phraseGaveTime: phraseSettlesTime(localRead),
      whenLocked: lockedGeneral === true,
      undated: isGeneral,
      answers,
    })
    const stepsAfter = useCallback((nextAnswers: HabitFlowAnswers) => {
      const values = form.getValues()
      const guessed = readProposals()
      const read = readTypedHabitPhrase(values.title, supportedLocale, deliberateType, Boolean(values.isGeneral))
      return remainingHabitFlowSteps({
        mode,
        hasDateOrRepeat: Boolean(values.isGeneral) || readPhraseCoverage(read, readDate(values.title, read) !== null).coversDateOrRepeat,
        hasTime: Boolean(values.dueTime) && !guessed.time,
        phraseGaveTime: phraseSettlesTime(read),
        whenLocked: lockedGeneral === true,
        undated: Boolean(values.isGeneral),
        answers: nextAnswers,
      })
    }, [deliberateType, form, lockedGeneral, mode, readDate, readProposals, supportedLocale])
    const { current, position, advance, back, open, replace } = useNavigation(mode, steps, answers, options.startStep)
    const live = useLiveFlow(current.step, answers, deliberateType)

    const touched = useRef<HabitFlowAnswers>({ when: false, time: false })
    const touchTime = useCallback(() => { touched.current = { ...touched.current, time: true } }, [])
    const repeatAwaitsStart = useRef(false)
    const startRepeat = useCallback(() => {
      if (!habitRepeatLacksStart(form.getValues())) return
      if (today === null) repeatAwaitsStart.current = true
      else form.setField('dueDate', today)
    }, [form, today])
    useAccountDayArrival(today, useCallback(() => {
      if (typedDate && !readAnswers().when) {
        holdPhraseDate(typedDate)
        setProposals((value) => clearTypedProposals(value, localRead, true))
      }
      if (mode === 'create' && !readAnswers().when) holdYearDay(localRead)
      if (repeatAwaitsStart.current) startRepeat()
    }, [holdPhraseDate, holdYearDay, localRead, mode, readAnswers, setProposals, startRepeat, typedDate]))
    const { answerWhen, keepProposedWhen, chooseDate, readWhenWords, interpretWhenWords, interpretingDate, previewWhenWords, answerTime, answerReminder } = useFlowAnswers({ options, controller, deliberateType, step: current.step, port, today, supportedLocale, readAnswers, setAnswers, setProposals, advance, stepsAfter, startRepeat, releasePhraseDate, holdYearDay, touched, choose })
    const markTypeDeliberate = useCallback((type: 'task' | 'habit') => {
      if (form.getValues().itemType !== type) setProposals((value) => (value.schedule ? { ...value, schedule: false } : value))
      setDeliberateType(type)
    }, [form])
    const emojiPicks = useRef(0)
    const chooseEmoji = useCallback((emoji: string) => {
      emojiPicks.current += 1
      controller.setEmoji(emoji)
      setProposals((value) => ({ ...value, emoji: false }))
    }, [controller])

    const { leavePhrase, suggestEmoji, emojiMiss, reading, readingPhrase, usedAiRead } = usePhraseReads({ options, switches, live, localRead, typedDate, setProposals, ownership, emojiPicks, touched, advance, stepsAfter, startRepeat })
    const suggestSetup = useCallback(async () => {
      if (form.getValues().itemType !== 'habit') switches.chooseItemType('habit')
      controller.releaseCadenceChoice()
      const before = readSchedule(form)
      await controller.askAi()
      startRepeat()
      if (readSchedule(form) !== before) setAnswers((value) => ({ ...value, when: true }))
    }, [controller, form, setAnswers, startRepeat, switches])
    const awaitsProposal = useAwaitsProposal(current.step, readingPhrase)
    useFieldErrorSteps(helpers, open)
    const makeHabit = useCallback(() => {
      if (lockedGeneral !== true && form.getValues().itemType !== 'habit') switches.chooseItemType('habit')
    }, [form, lockedGeneral, switches])
    const answeredController = useAnsweredScheduleController(controller, setProposals, setAnswers, releasePhraseDate, settleYearDay, makeHabit, startRepeat)
    const savedTitle = useCallback((title: string, general: boolean) => (
      mode === 'edit' ? title : general ? title.trim() : getHabitPhraseTitle(title, supportedLocale, ownership.current)
    ), [mode, ownership, supportedLocale])
    const shownProposals = useMemo(() => (proposals.time && !watched.dueTime ? { ...proposals, time: false } : proposals), [proposals, watched.dueTime])

    return {
      answers, answerReminder, keepProposedWhen, chooseDate, chooseEmoji, chooseItemType: switches.chooseItemType, changeTitle, controller: answeredController, markTypeDeliberate, readWhenWords, interpretWhenWords, interpretingDate, previewWhenWords, answerTime, answerWhen, advance, back, current, leavePhrase,
      localRead, mode, offline: !isOnline, open, position, proposals: shownProposals, reading, awaitsProposal, replace, savedTitle, steps, suggestEmoji, suggestSetup, emojiMiss, today, touchTime, usedAiRead,
    }
  }
}
