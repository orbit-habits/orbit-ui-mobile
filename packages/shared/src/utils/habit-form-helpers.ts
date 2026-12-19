import type { HabitRecurrence } from './habit-recurrence-phrase'
import { formatWeekdaySchedule } from './weekday-schedule'
import { formatHabitMonthDaySchedule, toggleHabitMonthDay } from './month-days'
import { MAX_HABIT_INTERVAL_WEEKS, type ChecklistItem, type FrequencyUnit, type HabitSetupSuggestion, type NormalizedHabit } from '../types/habit'
import { habitPhraseFormRepeats, type HabitPhraseRead, type HabitPhraseSpan, type HabitPhraseToken } from './habit-phrase-parser'
import type { HabitFormData } from '../validation/habit-form'
import {
  validateGoalSelection,
  validateHabitForm,
  validateReminderSelection,
  validateSubHabits,
  validateTagSelection,
} from '../validation/habit-form'
import { markHabitChoice, releaseHabitChoice, type HabitChosenField } from './suggestion-ownership'
import { applySuggestionChecklist, applySuggestionSchedule, selectSuggestedSubHabitTitles, type SuggestionScheduleTarget } from './apply-suggestion'
import type { HabitSetupRunResult } from '../hooks/habit-setup-stages-core'

export interface HabitFormTranslationAdapter {
  monday: string
  tuesday: string
  wednesday: string
  thursday: string
  friday: string
  saturday: string
  sunday: string
  mondayLong: string
  tuesdayLong: string
  wednesdayLong: string
  thursdayLong: string
  fridayLong: string
  saturdayLong: string
  sundayLong: string
  unitDay: string
  unitWeek: string
  unitMonth: string
  unitYear: string
}

export interface HabitFormValidationContext {
  reminderTimes?: number[]
  selectedGoalIds?: string[]
  selectedTagIds?: string[]
  subHabits?: string[]
}

export const HABIT_REMINDER_PRESETS = [
  { value: 0, key: 'habits.form.reminderAtTime' },
  { value: -5, key: 'habits.form.reminder5minAfter' },
  { value: -15, key: 'habits.form.reminder15minAfter' },
  { value: -30, key: 'habits.form.reminder30minAfter' },
  { value: -60, key: 'habits.form.reminder1hourAfter' },
  { value: 5, key: 'habits.form.reminder5min' },
  { value: 10, key: 'habits.form.reminder10min' },
  { value: 15, key: 'habits.form.reminder15min' },
  { value: 30, key: 'habits.form.reminder30min' },
  { value: 60, key: 'habits.form.reminder1hour' },
  { value: 120, key: 'habits.form.reminder2hours' },
  { value: 360, key: 'habits.form.reminder6hours' },
  { value: 720, key: 'habits.form.reminder12hours' },
  { value: 1440, key: 'habits.form.reminder1day' },
] as const

export function normalizeHabitFormData(values: Partial<HabitFormData>): HabitFormData {
  return {
    itemType: values.itemType,
    datePhrase: values.datePhrase,
    dateIssue: values.dateIssue,
    title: values.title ?? '',
    description: values.description ?? '',
    emoji: values.emoji ?? '',
    frequencyUnit: values.frequencyUnit ?? null,
    frequencyQuantity: values.frequencyQuantity ?? null,
    intervalWeeks: values.intervalWeeks ?? 1,
    days: values.days ?? [],
    monthDays: values.monthDays ?? [],
    isBadHabit: values.isBadHabit ?? false,
    isGeneral: values.isGeneral ?? false,
    isFlexible: values.isFlexible ?? false,
    dueDate: values.dueDate ?? '',
    dueTime: values.dueTime ?? '',
    dueEndTime: values.dueEndTime ?? '',
    endDate: values.endDate ?? '',
    repeatReminder: values.repeatReminder,
    reminderEnabled: values.reminderEnabled ?? false,
    scheduledReminders: values.scheduledReminders ?? [],
    slipAlertEnabled: values.slipAlertEnabled ?? false,
    checklistItems: values.checklistItems ?? [],
  }
}

export function getHabitFormFlags(values: HabitFormData): {
  isOneTime: boolean
  isGeneral: boolean
  isFlexible: boolean
  isRecurring: boolean
  showDayPicker: boolean
  showEndDate: boolean
} {
  const isGeneral = values.isGeneral
  const isFlexible = values.isFlexible
  const frequencyUnit = values.frequencyUnit
  const frequencyQuantity = values.frequencyQuantity
  const isOneTime = !frequencyUnit && !isGeneral && !isFlexible
  const isRecurring = !!frequencyUnit && !isGeneral && !isFlexible
  const showDayPicker = !isFlexible && frequencyUnit === 'Day' && frequencyQuantity === 1
  const showEndDate = !!frequencyUnit && !isGeneral

  return {
    isOneTime,
    isGeneral,
    isFlexible,
    isRecurring,
    showDayPicker,
    showEndDate,
  }
}

export function buildHabitDaysList(
  translations: HabitFormTranslationAdapter,
  weekStartDay = 1,
): HabitDayOption[] {
  const mondayFirst = [
    { value: 'Monday', label: translations.monday, accessibleLabel: translations.mondayLong },
    { value: 'Tuesday', label: translations.tuesday, accessibleLabel: translations.tuesdayLong },
    { value: 'Wednesday', label: translations.wednesday, accessibleLabel: translations.wednesdayLong },
    { value: 'Thursday', label: translations.thursday, accessibleLabel: translations.thursdayLong },
    { value: 'Friday', label: translations.friday, accessibleLabel: translations.fridayLong },
    { value: 'Saturday', label: translations.saturday, accessibleLabel: translations.saturdayLong },
    { value: 'Sunday', label: translations.sunday, accessibleLabel: translations.sundayLong },
  ]

  if (weekStartDay === 0) {
    return [mondayFirst[6]!, ...mondayFirst.slice(0, 6)]
  }

  return mondayFirst
}

export function buildHabitFrequencyUnits(
  translations: Pick<HabitFormTranslationAdapter, 'unitDay' | 'unitWeek' | 'unitMonth' | 'unitYear'>,
): Array<{ value: FrequencyUnit; label: string }> {
  return [
    { value: 'Day', label: translations.unitDay },
    { value: 'Week', label: translations.unitWeek },
    { value: 'Month', label: translations.unitMonth },
    { value: 'Year', label: translations.unitYear },
  ]
}

export interface HabitFormSuggestionPatch {
  mode: 'oneTime' | 'recurring' | 'flexible'
  emoji: string | null
  frequencyUnit: FrequencyUnit | null
  frequencyQuantity: number | null
  days: string[]
  dueTime: string | null
  subHabitTitles: string[]
  checklistItems: ChecklistItem[]
}

export interface HabitDayOption {
  value: string
  label: string
  accessibleLabel: string
}

export function isHabitDailySchedule(
  days: readonly string[],
  isFlexible: boolean,
  frequencyUnit: FrequencyUnit | null | undefined,
  frequencyQuantity: number | null,
): boolean {
  return days.length === 0 && !isFlexible && frequencyUnit === 'Day' && frequencyQuantity === 1
}

export function toggleHabitDaySelection(
  days: readonly string[],
  day: string,
  allDays: readonly string[],
  daily: boolean,
): string[] {
  const selected = daily ? allDays : days
  const next = selected.includes(day)
    ? selected.filter((selectedDay) => selectedDay !== day)
    : [...selected, day]
  return next.length === allDays.length ? [] : next
}

export interface HabitFormProposal {
  setup: boolean
  checklist: boolean
  subHabits: boolean
  checklistItems: number
  subHabitItems: number
}

export interface HabitFormSuggestionRevision {
  advance: () => number
  isCurrent: (revision: number) => boolean
}

export function createHabitFormSuggestionRevision(): HabitFormSuggestionRevision {
  let currentRevision = 0
  return {
    advance: () => {
      currentRevision += 1
      return currentRevision
    },
    isCurrent: (revision) => revision === currentRevision,
  }
}

export interface HabitFormCommonProps<FormHelpers, TagState, ChildNode> {
  formHelpers: FormHelpers
  habitId?: string
  tags: TagState
  selectedGoalIds: string[]
  atGoalLimit: boolean
  onToggleGoal: (goalId: string) => void
  onGoalCreated?: (goalId: string) => void
  reminderTimes: number[]
  onReminderTimesChange: (times: number[]) => void
  pendingChecklistItem?: string
  onPendingChecklistItemChange?: (text: string) => void
  onReminderEnabledChange?: (nextEnabled: boolean) => void
  onSlipAlertEnabledChange?: (nextEnabled: boolean) => void
  onSuggestionContextChange?: () => void
  onResolveSubHabitProposalReady?: (resolve: () => void) => void
  defaultExpanded?: boolean
  lockedGeneral?: boolean | null
  expandAdvancedSignal?: number
  onSuggestSetup?: () => HabitFormProposal | null | Promise<HabitFormProposal | null>
  onSuggestEmoji?: () => HabitFormProposal | null | Promise<HabitFormProposal | null>
  emojiSuggestionLimitReached?: boolean
  emojiSuggestionError?: string
  isEmojiSuggesting?: boolean
  isSuggesting?: boolean
  readPhraseLocally?: boolean
  onPhraseOwnershipChange?: (ownership: HabitPhraseFormOwnership) => void
  startDate?: string | null
  parentField?: ChildNode
  children?: ChildNode | ((proposedItems: number) => ChildNode)
}

export interface HabitUnderstandingLabels {
  field: string
  placeholder: string
  understood: string
  unresolved: string
  days: string
  less: string
  more: string
  count: (count: number) => string
  repeat: (count: number) => string
  repeatLess: string
  repeatMore: string
  proposed: string
}

export interface HabitScheduleFieldsProps {
  hidden?: boolean
  proposed?: boolean
  unit: FrequencyUnit | null
  quantity: number | null
  flexible: boolean
  disabled: boolean
  onModeChange: (flexible: boolean) => void
  onChange: (unit: FrequencyUnit, quantity: number | null, flexible: boolean) => void
  /** The repeat step of the guided flow asks the mode with its own quick options, so the field shows only the quantity and the unit. */
  hideMode?: boolean
}

export interface HabitRepeatIntervalProps {
  visible: boolean
  intervalWeeks: number
  scheduleLocked?: boolean
  onIntervalWeeksChange: (intervalWeeks: number) => void
  labels: HabitUnderstandingLabels
}

export interface HabitUnderstandingProps {
  onSuggestEmoji?: HabitFormCommonProps<unknown, unknown, unknown>['onSuggestEmoji']
  canSuggestEmoji?: boolean
  emojiSuggestionError?: string
  isEmojiSuggesting?: boolean
  emojiSuggestionHint?: string

  value: string
  error?: string
  emoji: string
  days: string[]
  daily?: boolean
  dayOptions: HabitDayOption[]
  quantity: number
  mode: 'fixed' | 'flexible'
  showSchedule?: boolean
  showCountCorrection?: boolean
  sentence: string | null
  consumed: readonly HabitPhraseToken[]
  proposed?: boolean
  /** The emoji well takes its proposed mark apart from the schedule, so a field the person chose carries none. */
  emojiSetupProposed?: boolean
  scheduleLocked?: boolean
  onValueChange: (value: string) => void
  onEmojiSelect: (emoji: string) => void
  onToggleDay: (day: string) => void
  onQuantityChange: (quantity: number) => void
  labels: HabitUnderstandingLabels
}

export const EMPTY_HABIT_FORM_PROPOSAL: HabitFormProposal = {
  setup: false,
  checklist: false,
  subHabits: false,
  checklistItems: 0,
  subHabitItems: 0,
}

export function hasHabitFormProposal(proposal: HabitFormProposal): boolean {
  return proposal.setup || proposal.checklist || proposal.subHabits
}

export function clearHabitFormProposalSection(
  proposal: HabitFormProposal,
  section: 'setup' | 'checklist' | 'subHabits',
): HabitFormProposal {
  if (!proposal[section]) return proposal
  if (section === 'checklist') return { ...proposal, checklist: false, checklistItems: 0 }
  if (section === 'subHabits') return { ...proposal, subHabits: false, subHabitItems: 0 }
  return { ...proposal, setup: false }
}

export function habitFeaturePlan(hasProAccess: boolean): 'pro' | 'free' {
  return hasProAccess ? 'pro' : 'free'
}

export async function requestHabitFormProposal(
  action: HabitFormCommonProps<unknown, unknown, unknown>['onSuggestSetup'],
  atLimit: boolean,
): Promise<HabitFormProposal | null> {
  if (!action || atLimit) return EMPTY_HABIT_FORM_PROPOSAL
  return action()
}

type PhraseField = 'days' | 'dueTime' | 'frequencyQuantity' | 'frequencyUnit' | 'intervalWeeks' | 'monthDays'

export interface HabitPhraseFormTarget {
  setOneTime: () => void
  setRecurring: () => void
  setFlexible: () => void
  setGeneral: () => void
  setField: (field: PhraseField, value: string | number | string[] | number[]) => void
}

export interface HabitPhraseFormOwnership {
  cadence: boolean
  dueTime: boolean
  /** The words of a date the guided flow read in the phrase and holds. The saved title drops them. */
  date?: HabitPhraseSpan | null
  /** What the person chose. No late answer of Orbit writes over it. */
  chose?: Partial<Record<HabitChosenField, true>>
}

/** The form's one ownership record. The controller reads it with no render in between, and the proposed marks subscribe to it. */
export function createHabitPhraseOwnershipStore(): {
  read: () => HabitPhraseFormOwnership
  write: (next: HabitPhraseFormOwnership) => void
  subscribe: (listener: () => void) => () => void
} {
  let current: HabitPhraseFormOwnership = { cadence: false, dueTime: false }
  const listeners = new Set<() => void>()
  return {
    read: () => current,
    write: (next) => {
      current = next
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export function releaseHabitPhraseOwnership(
  ownership: HabitPhraseFormOwnership,
  field: keyof HabitPhraseFormOwnership,
): HabitPhraseFormOwnership {
  return ownership[field] ? { ...ownership, [field]: false } : ownership
}

interface HabitCadenceCorrectionTarget {
  setRecurring: () => void
  setFlexible: () => void
  setGeneral: () => void
  setField: <Field extends 'frequencyQuantity' | 'frequencyUnit'>(
    field: Field,
    value: HabitFormData[Field],
  ) => void
}

type HabitControllerField =
  | PhraseField
  | 'emoji'
  | 'checklistItems'
  | 'dueEndTime'
  | 'reminderEnabled'
  | 'slipAlertEnabled'
  | 'title'

interface HabitFormControllerTarget {
  setOneTime: () => void
  setRecurring: (restoreDraft?: boolean) => void
  setFlexible: (restoreDraft?: boolean) => void
  setGeneral: () => void
  getOwnership: () => HabitPhraseFormOwnership
  setOwnership: (ownership: HabitPhraseFormOwnership) => void
  updateProposal: (update: (proposal: HabitFormProposal) => HabitFormProposal) => void
  hasSchedule?: () => boolean
  setField: <Field extends HabitControllerField>(field: Field, value: HabitFormData[Field], validate?: boolean) => void
  toggleDay: (day: string, daily?: boolean) => void
}

export interface HabitFormControllerOptions {
  action: HabitFormCommonProps<unknown, unknown, unknown>['onSuggestSetup']
  atLimit: boolean
  lockedGeneral: boolean | null
  onReminderEnabledChange?: (enabled: boolean) => void
  onSlipAlertEnabledChange?: (enabled: boolean) => void
  onSuggestionContextChange?: () => void
  /** Only the guided flow sets it: a bare interval such as `every 2 weeks` becomes the repeat. The full form keeps the words in the title. */
  readsBareInterval?: boolean
  target: HabitFormControllerTarget
}

export interface HabitFormController {
  askAstra: () => Promise<void>
  clearProposal: () => void
  resolveChecklistProposal: () => void
  resolveSetupProposal: () => void
  resolveSubHabitProposal: () => void
  releaseDueTime: () => void
  releaseEmojiChoice: () => void
  reconcilePhraseOwnership: (read: HabitPhraseRead) => void
  readPhrase: (enabled: boolean, read: HabitPhraseRead) => void
  setDueTime: (dueTime: string) => void
  clearDueTime: () => void
  setChecklistItems: (items: ChecklistItem[]) => void
  setReminderEnabled: (enabled: boolean) => void
  setSlipAlertEnabled: (enabled: boolean) => void
  setTitle: (title: string) => void
  setEmoji: (emoji: string) => void
  setIntervalWeeks: (intervalWeeks: number) => void
  toggleDay: (day: string, daily?: boolean, selectedDays?: readonly string[]) => void
  toggleMonthDay: (day: number, anchorDay: number, selectedMonthDays: readonly number[]) => void
  setQuantity: (quantity: number) => void
  setScheduleMode: (flexible: boolean) => void
  setSchedule: (unit: FrequencyUnit, quantity: number | null, flexible: boolean) => void
  setRecurrence: (schedule: HabitRecurrence) => void
}

export function createHabitFormController({
  action,
  atLimit,
  lockedGeneral,
  onReminderEnabledChange,
  onSlipAlertEnabledChange,
  onSuggestionContextChange,
  readsBareInterval = false,
  target,
}: HabitFormControllerOptions): HabitFormController {
  const resolveSection = (section: 'setup' | 'checklist' | 'subHabits') => {
    target.updateProposal((proposal) => clearHabitFormProposalSection(proposal, section))
  }
  const releaseOwnership = (field: keyof HabitPhraseFormOwnership) => {
    target.setOwnership(releaseHabitPhraseOwnership(target.getOwnership(), field))
  }
  const choose = (field: 'cadence' | 'dueTime') => {
    target.setOwnership(markHabitChoice(releaseHabitPhraseOwnership(target.getOwnership(), field), field))
  }
  const setScheduleMode = (flexible: boolean): void => {
    if (lockedGeneral === true) return
    resolveSection('setup')
    choose('cadence')
    if (flexible) target.setFlexible()
    else target.setRecurring()
  }

  return {
    askAstra: async (): Promise<void> => {
      const proposal = await requestHabitFormProposal(action, atLimit)
      if (!proposal) return
      if (proposal.setup) {
        const { chose } = target.getOwnership()
        target.setOwnership({ cadence: false, dueTime: false, ...(chose && { chose }) })
      }
      target.updateProposal(() => proposal)
    },
    clearProposal: (): void => target.updateProposal(() => EMPTY_HABIT_FORM_PROPOSAL),
    resolveChecklistProposal: (): void => resolveSection('checklist'),
    resolveSetupProposal: (): void => resolveSection('setup'),
    resolveSubHabitProposal: (): void => resolveSection('subHabits'),
    releaseDueTime: (): void => releaseOwnership('dueTime'),
    releaseEmojiChoice: (): void => target.setOwnership(releaseHabitChoice(target.getOwnership(), 'emoji')),
    reconcilePhraseOwnership: (read): void => {
      const ownership = target.getOwnership()
      target.setOwnership({ ...ownership, cadence: ownership.cadence && habitPhraseFormRepeats(read, readsBareInterval), dueTime: ownership.dueTime && read.dueTime !== null })
    },
    readPhrase: (enabled, read) => readOwnedHabitPhrase(enabled, read, lockedGeneral, target, readsBareInterval),
    setDueTime: (dueTime: string): void => {
      choose('dueTime')
      target.setField('dueTime', dueTime)
    },
    clearDueTime: (): void => {
      choose('dueTime')
      target.setField('dueTime', '')
      target.setField('dueEndTime', '')
    },
    setChecklistItems: (items: ChecklistItem[]): void => {
      resolveSection('checklist')
      target.setField('checklistItems', items)
    },
    setReminderEnabled: (enabled: boolean): void => {
      if (onReminderEnabledChange) onReminderEnabledChange(enabled)
      else target.setField('reminderEnabled', enabled)
    },
    setSlipAlertEnabled: (enabled: boolean): void => {
      if (onSlipAlertEnabledChange) onSlipAlertEnabledChange(enabled)
      else target.setField('slipAlertEnabled', enabled)
    },
    setTitle: (title: string): void => {
      onSuggestionContextChange?.()
      target.updateProposal(() => EMPTY_HABIT_FORM_PROPOSAL)
      target.setField('title', title, true)
    },
    setEmoji: (emoji: string): void => {
      resolveSection('setup')
      target.setOwnership(markHabitChoice(target.getOwnership(), 'emoji'))
      target.setField('emoji', emoji)
    },
    toggleDay: (day: string, daily = false, selectedDays = []): void => {
      resolveSection('setup')
      choose('cadence')
      if (!daily && selectedDays.length === 1 && selectedDays.includes(day)) {
        applyHabitQuantityCorrection(3, lockedGeneral, target)
        return
      }
      if (applyHabitDayCorrection(lockedGeneral, target)) target.toggleDay(day, daily)
    },
    toggleMonthDay: (day, anchorDay, selectedMonthDays): void => {
      if (lockedGeneral === true) return
      resolveSection('setup')
      choose('cadence')
      target.setField('monthDays', toggleHabitMonthDay(selectedMonthDays, day, anchorDay))
    },
    setQuantity: (quantity: number): void => {
      resolveSection('setup')
      choose('cadence')
      applyHabitQuantityCorrection(quantity, lockedGeneral, target)
    },
    setScheduleMode,
    setRecurrence: (schedule): void => {
      if (lockedGeneral === true) return
      resolveSection('setup')
      choose('cadence')
      if (schedule.flexible) target.setFlexible(false)
      else target.setRecurring(false)
      target.setField('frequencyUnit', schedule.unit)
      target.setField('frequencyQuantity', schedule.quantity)
      target.setField('days', schedule.days)
      target.setField('monthDays', schedule.monthDays)
      target.setField('intervalWeeks', schedule.intervalWeeks)
    },
    setSchedule: (unit, quantity, flexible): void => {
      if (lockedGeneral === true) return
      setScheduleMode(flexible)
      target.setField('frequencyUnit', unit)
      target.setField('frequencyQuantity', quantity)
      if (flexible || unit !== 'Day' || quantity !== 1) target.setField('days', [])
    },
    setIntervalWeeks: (intervalWeeks): void => {
      resolveSection('setup')
      choose('cadence')
      if (lockedGeneral === true) {
        target.setGeneral()
        return
      }
      if (target.hasSchedule?.() === false) applyHabitDayCorrection(false, target)
      target.setField('intervalWeeks', Math.max(1, Math.min(MAX_HABIT_INTERVAL_WEEKS, intervalWeeks)))
    },
  }
}

function readOwnedHabitPhrase(
  enabled: boolean,
  read: HabitPhraseRead,
  lockedGeneral: boolean | null,
  target: HabitFormControllerTarget,
  readsBareInterval: boolean,
): void {
  target.setOwnership(applyHabitPhraseRead(enabled, read, lockedGeneral, target.getOwnership(), target, readsBareInterval))
}

export function applyHabitDayCorrection(
  lockedGeneral: boolean | null,
  target: HabitCadenceCorrectionTarget,
): boolean {
  if (lockedGeneral === true) {
    target.setGeneral()
    return false
  }
  target.setRecurring()
  target.setField('frequencyUnit', 'Day')
  target.setField('frequencyQuantity', 1)
  return true
}

export function applyHabitQuantityCorrection(
  quantity: number,
  lockedGeneral: boolean | null,
  target: HabitCadenceCorrectionTarget,
): boolean {
  if (lockedGeneral === true) {
    target.setGeneral()
    return false
  }
  target.setFlexible()
  target.setField('frequencyUnit', 'Week')
  target.setField('frequencyQuantity', quantity)
  return true
}

export function applyHabitPhraseRead(
  enabled: boolean,
  read: HabitPhraseRead,
  lockedGeneral: boolean | null,
  ownership: HabitPhraseFormOwnership,
  target: HabitPhraseFormTarget,
  readsBareInterval = false,
): HabitPhraseFormOwnership {
  if (!enabled) return ownership
  if (lockedGeneral === true) {
    target.setGeneral()
    return { cadence: true, dueTime: true, ...(ownership.chose && { chose: ownership.chose }) }
  }

  const nextOwnership = { ...ownership }
  if (read.dueTime) {
    target.setField('dueTime', read.dueTime)
    nextOwnership.dueTime = true
  } else if (ownership.dueTime) {
    target.setField('dueTime', '')
  }
  if (!habitPhraseFormRepeats(read, readsBareInterval)) {
    if (ownership.cadence) target.setOneTime()
    return nextOwnership
  }
  nextOwnership.cadence = true
  if (read.cadence === null) {
    target.setRecurring()
    target.setField('intervalWeeks', 1)
    target.setField('frequencyUnit', 'Week')
    target.setField('frequencyQuantity', Math.min(MAX_HABIT_INTERVAL_WEEKS, read.intervalWeeks ?? 1))
    target.setField('days', [])
    return nextOwnership
  }
  target.setField('intervalWeeks', Math.min(MAX_HABIT_INTERVAL_WEEKS, read.intervalWeeks ?? 1))
  if (read.cadence === 'flexible') {
    target.setFlexible()
    target.setField('frequencyUnit', 'Week')
    target.setField('frequencyQuantity', read.frequencyQuantity!)
    target.setField('days', [])
    return nextOwnership
  }
  if (read.cadence === 'monthly') {
    target.setRecurring()
    target.setField('frequencyUnit', 'Month')
    target.setField('frequencyQuantity', 1)
    target.setField('days', [])
    target.setField('monthDays', read.monthDays)
    return nextOwnership
  }

  target.setRecurring()
  target.setField('frequencyUnit', 'Day')
  target.setField('frequencyQuantity', 1)
  target.setField('days', read.days)
  return nextOwnership
}

type UnderstandingTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string

export function buildHabitUnderstandingLabels(
  translate: UnderstandingTranslator,
  itemType?: HabitFormData['itemType'],
): HabitUnderstandingLabels {
  return {
    field: translate(itemType === 'task' ? 'habits.form.taskDescribe' : 'habits.form.describe'),
    placeholder: translate(itemType === 'task' ? 'habits.form.taskDescribePlaceholder' : 'habits.form.describePlaceholder'),
    understood: translate('habits.form.understood'),
    unresolved: translate('habits.form.unresolved'),
    days: translate('habits.form.activeDays'),
    less: translate('habits.form.lessOften'),
    more: translate('habits.form.moreOften'),
    count: (count) => translate('habits.form.timesAWeekCount', { count }),
    repeat: (count) => translate('habits.form.repeatWeeks', { count }),
    repeatLess: translate('habits.form.repeatLess'),
    repeatMore: translate('habits.form.repeatMore'),
    proposed: translate('habits.form.proposedByAstra'),
  }
}

export function buildHabitAstraFallbackCopy(
  translate: UnderstandingTranslator,
  allowance: number,
): {
  limitMessage: string
  readingLabel: string
  askLabel: string
  costLabel: string
} {
  return {
    limitMessage: translate('habits.form.localReadLimit', { allowance }),
    readingLabel: translate('habits.form.astraReading'),
    askLabel: translate('habits.form.askAstra'),
    costLabel: translate('habits.form.askAstraCost', { allowance }),
  }
}

function getHabitRecurringIntervalUnderstandingKey(
  frequencyUnit: FrequencyUnit | null | undefined,
  quantity: number,
): string | null {
  if (frequencyUnit === 'Day') return 'habits.form.understoodEveryNDays'
  if (frequencyUnit === 'Week') return quantity === 1 ? 'habits.form.understoodEveryWeek' : 'habits.form.understoodEveryNWeeks'
  if (frequencyUnit === 'Month') {
    return quantity === 1 ? 'habits.form.understoodEveryMonth' : 'habits.form.understoodEveryNMonths'
  }
  if (frequencyUnit === 'Year') {
    return quantity === 1 ? 'habits.form.understoodEveryYear' : 'habits.form.understoodEveryNYears'
  }
  return null
}

function getHabitFlexibleIntervalUnderstandingKey(
  frequencyUnit: FrequencyUnit | null | undefined,
  quantity: number,
): string | null {
  if (frequencyUnit === 'Day') return quantity === 1 ? 'habits.form.understoodDayOnce' : 'habits.form.understoodDayCount'
  if (frequencyUnit === 'Month') {
    return quantity === 1 ? 'habits.form.understoodMonthOnce' : 'habits.form.understoodMonth'
  }
  if (frequencyUnit === 'Year') {
    return quantity === 1 ? 'habits.form.understoodYearOnce' : 'habits.form.understoodYear'
  }
  return null
}

function getHabitWeekdayUnderstanding(
  days: string[],
  dayOptions: { value: string; label: string }[],
  locale: string,
  translate: UnderstandingTranslator,
  intervalWeeks: number,
): { key: string; values: Record<string, string | number> } {
  const selectedDays = dayOptions.filter((day) => days.includes(day.value)).map((day) => day.value)
  const key = intervalWeeks > 1 ? 'habits.form.understoodIntervalDays'
    : selectedDays.length === 1 ? 'habits.form.understoodDay' : 'habits.form.understoodDays'
  const values: Record<string, string | number> = {
    days: formatWeekdaySchedule(selectedDays, locale, translate, selectedDays.length > 1 || intervalWeeks > 1),
  }
  if (intervalWeeks > 1) values.count = intervalWeeks
  return { key, values }
}

export function buildHabitUnderstandingSentence(
  days: string[],
  dayOptions: { value: string; label: string }[],
  isFlexible: boolean,
  frequencyUnit: FrequencyUnit | null | undefined,
  quantity: number,
  dueTime: string,
  locale: string,
  translate: UnderstandingTranslator,
  intervalWeeks = 1,
  monthDays: readonly number[] = [],
): string | null {
  const chosenMonthDays = !isFlexible && frequencyUnit === 'Month' && Number.isInteger(quantity) && quantity >= 1 && monthDays.length > 0
  return chosenMonthDays
    ? buildMonthDayUnderstandingSentence(monthDays, quantity, dueTime, translate)
    : buildCadenceUnderstandingSentence(days, dayOptions, isFlexible, frequencyUnit, quantity, dueTime, locale, translate, intervalWeeks)
}

function buildMonthDayUnderstandingSentence(monthDays: readonly number[], quantity: number, dueTime: string, translate: UnderstandingTranslator): string {
  const schedule = formatHabitMonthDaySchedule(monthDays, quantity, translate)
  return dueTime ? translate('habits.form.understoodMonthDaysAt', { schedule, time: dueTime }) : schedule
}

function buildCadenceUnderstandingSentence(
  days: string[],
  dayOptions: { value: string; label: string }[],
  isFlexible: boolean,
  frequencyUnit: FrequencyUnit | null | undefined,
  quantity: number,
  dueTime: string,
  locale: string,
  translate: UnderstandingTranslator,
  intervalWeeks: number,
): string | null {
  if ((isFlexible || frequencyUnit) && (!Number.isInteger(quantity) || quantity < 1)) return ''
  let key: string
  let values: Record<string, string | number> = {}
  const intervalKey = isFlexible
    ? getHabitFlexibleIntervalUnderstandingKey(frequencyUnit, quantity)
    : getHabitRecurringIntervalUnderstandingKey(frequencyUnit, quantity)
  if (!isFlexible && frequencyUnit === 'Day' && quantity === 1 &&
    (days.length === 0 || (days.length === 7 && new Set(days).size === 7))) {
    key = 'habits.form.understoodDaily'
  } else if (days.length > 0) {
    const weekdayUnderstanding = getHabitWeekdayUnderstanding(days, dayOptions, locale, translate, intervalWeeks)
    key = weekdayUnderstanding.key
    values = weekdayUnderstanding.values
  } else if (intervalKey) {
    key = intervalKey
    values.count = quantity
  } else if (isFlexible || frequencyUnit) {
    key = 'habits.form.understoodCount'
    values.count = quantity
  } else if (dueTime) {
    return translate('habits.form.understoodTime', { time: dueTime })
  } else {
    return null
  }

  if (dueTime) {
    values = { ...values, time: dueTime }
    key = `${key}At`
  }
  const sentence = translate(key, values)
  return intervalWeeks > 1
    && !key.startsWith('habits.form.understoodIntervalDays')
    ? translate('habits.form.understoodRepeatWeeks', { schedule: sentence, count: intervalWeeks })
    : sentence
}

/** A default or saved schedule keeps the control. Only a schedule the person chose by hand hides it. */
export function shouldShowHabitAstraFallback(
  title: string,
  scheduleChosen: boolean,
  action: unknown,
  proposal: HabitFormProposal,
): boolean {
  return title.trim().length > 0 && !scheduleChosen && typeof action === 'function' && !hasHabitFormProposal(proposal)
}

export function isHabitAstraLimitReached(used: number, allowance: number): boolean {
  return used >= allowance
}

export function getHabitDisplayStartDate(habit: Pick<NormalizedHabit, 'startDate' | 'createdAtUtc'>): string {
  // Preserve older API responses until #227 step 3 removes this fallback: https://github.com/thomasluizon/orbit-tickets/issues/227
  return habit.startDate ?? habit.createdAtUtc
}

export function formatHabitReminderLabel(
  minutes: number,
  translate: (key: string) => string,
): string {
  const preset = HABIT_REMINDER_PRESETS.find((item) => item.value === minutes)
  if (preset) return translate(preset.key)
  if (minutes < 60) return `${minutes} ${translate('habits.form.reminderMinutes')}`
  if (minutes < 1440) {
    const hours = Math.floor(minutes / 60)
    return `${hours} ${translate(hours === 1 ? 'habits.form.reminderHour' : 'habits.form.reminderHours')}`
  }
  const days = Math.floor(minutes / 1440)
  return `${days} ${translate(days === 1 ? 'habits.form.reminderDay' : 'habits.form.reminderDays')}`
}

/**
 * Keeps suggested weekdays only for a daily (Day, quantity 1) schedule, carries the due
 * time, surfaces the sub-habit titles, and maps the checklist strings to unchecked checklist
 * items (distinct from sub-habits).
 */
export function buildHabitFormPatchFromSuggestion(
  suggestion: HabitSetupSuggestion,
): HabitFormSuggestionPatch {
  const checklistItems: ChecklistItem[] = suggestion.checklistItems.map((text) => ({
    text,
    isChecked: false,
  }))

  if (suggestion.isFlexible) {
    return {
      mode: 'flexible',
      emoji: suggestion.emoji,
      frequencyUnit: suggestion.frequencyUnit,
      frequencyQuantity: suggestion.flexibleTarget ?? 1,
      days: [],
      dueTime: suggestion.dueTime,
      subHabitTitles: suggestion.subHabits,
      checklistItems,
    }
  }

  const isRecurring = suggestion.frequencyUnit !== null
  const frequencyQuantity = isRecurring ? (suggestion.frequencyQuantity ?? 1) : null
  const keepsDays =
    isRecurring && suggestion.frequencyUnit === 'Day' && frequencyQuantity === 1

  return {
    mode: isRecurring ? 'recurring' : 'oneTime',
    emoji: suggestion.emoji,
    frequencyUnit: suggestion.frequencyUnit,
    frequencyQuantity,
    days: keepsDays ? suggestion.days : [],
    dueTime: suggestion.dueTime,
    subHabitTitles: suggestion.subHabits,
    checklistItems,
  }
}

export interface HabitSetupApplicationTarget<Entry extends { value: string }> {
  isCurrent: () => boolean
  schedule: SuggestionScheduleTarget & { form: { formState: { defaultValues?: { dueTime?: string } } } }
  getOwnership: () => HabitPhraseFormOwnership
  /** Only the create form holds sub-habits. */
  subHabits?: { read: () => readonly Entry[]; replace: (entries: Entry[]) => void; create: (title: string) => Entry }
  showLists?: () => void
  translate: (key: string) => string
  showError: (message: string) => void
  showSuccess: (message: string) => void
  showInfo: (message: string) => void
}

/**
 * Applies one setup run in two steps: the schedule with its first answer, then the lists.
 * A list the person changed between the two keeps their value, their choice drops the proposed mark, and a stale run writes nothing.
 * A time the person typed, picked or opened the form with stays, because the time field has no proposed mark.
 */
export function createHabitSetupApplication<Entry extends { value: string }>(target: HabitSetupApplicationTarget<Entry>): { applySchedule: (answer: HabitSetupSuggestion) => void; finish: (answer: HabitSetupRunResult) => HabitFormProposal | null } {
  const filled = () => target.subHabits?.read().filter((entry) => entry.value.trim()) ?? []
  const readLists = () => ({
    checklist: JSON.stringify(target.schedule.form.getValues('checklistItems') ?? []),
    subHabits: JSON.stringify(filled().map((entry) => entry.value)),
  })
  const applyFirst = (answer: HabitSetupSuggestion) => {
    const ownership = target.getOwnership()
    const { form } = target.schedule
    const held = form.getValues('dueTime')
    const keepsHeldTime = held && (ownership.dueTime || held === form.formState.defaultValues?.dueTime) ? markHabitChoice(ownership, 'dueTime') : ownership
    const setup = applySuggestionSchedule(buildHabitFormPatchFromSuggestion(answer), target.schedule, keepsHeldTime)
    return { setup, lists: readLists(), chose: ownership.chose }
  }
  let first: ReturnType<typeof applyFirst> | undefined

  return {
    applySchedule: (answer: HabitSetupSuggestion): void => {
      if (target.isCurrent()) first = applyFirst(answer)
    },
    finish: (answer: HabitSetupRunResult): HabitFormProposal | null => {
      if (!target.isCurrent()) return null
      const held = first ?? applyFirst(answer)
      const patch = buildHabitFormPatchFromSuggestion(answer)
      const lists = readLists()
      const untouched = (list: keyof typeof lists) => lists[list] === '[]' || lists[list] === held.lists[list]
      const checklistItems = untouched('checklist') ? applySuggestionChecklist(patch, target.schedule.form) : 0
      const kept = filled()
      const titles = target.subHabits && untouched('subHabits')
        ? selectSuggestedSubHabitTitles(kept.map((entry) => entry.value), patch.subHabitTitles)
        : []
      if (titles.length > 0) target.subHabits?.replace([...kept, ...titles.map(target.subHabits.create)])
      if (checklistItems > 0 || titles.length > 0) target.showLists?.()

      const proposal: HabitFormProposal = {
        setup: held.setup, checklist: checklistItems > 0, subHabits: titles.length > 0,
        checklistItems, subHabitItems: titles.length,
      }
      if (answer.detailsFailed) target.showError(target.translate('habits.form.aiSuggestError'))
      else if (hasHabitFormProposal(proposal)) target.showSuccess(target.translate('habits.form.aiSuggestApplied'))
      else target.showInfo(target.translate('habits.form.aiSuggestEmpty'))
      return { ...proposal, setup: held.setup && target.getOwnership().chose === held.chose }
    },
  }
}

/**
 * `watch` / `useWatch` / `getValues` type a required string field (e.g. the habit title) as
 * `string`, but return `undefined` before RHF applies `defaultValues`, so callers pass the
 * `string`-typed read into this honest `string | undefined` boundary rather than guarding a
 * value the type claims is always present..
 */
export function coalesceFormText(value: string | undefined): string {
  return value ?? ''
}

export function formatHabitTimeInput(value: string): string {
  let nextValue = value.replaceAll(/\D/g, '')
  if (nextValue.length > 4) nextValue = nextValue.slice(0, 4)
  if (nextValue.length >= 3) nextValue = nextValue.slice(0, 2) + ':' + nextValue.slice(2)
  return nextValue
}

export function validateHabitFormInput(
  values: Partial<HabitFormData>,
  context: HabitFormValidationContext = {},
): string | null {
  const normalizedValues = normalizeHabitFormData(values)

  const habitError = validateHabitForm(normalizedValues)
  if (habitError) return habitError

  const reminderError = normalizedValues.repeatReminder ? null : validateReminderSelection(
    normalizedValues.reminderEnabled,
    normalizedValues.dueTime,
    context.reminderTimes ?? [],
    normalizedValues.scheduledReminders,
  )
  if (reminderError) return reminderError

  const goalError = validateGoalSelection(context.selectedGoalIds ?? [])
  if (goalError) return goalError

  const tagError = validateTagSelection(context.selectedTagIds ?? [])
  if (tagError) return tagError

  const subHabitError = validateSubHabits(context.subHabits ?? [])
  if (subHabitError) return subHabitError

  return null
}

export function applyHabitEmojiSuggestion(
  emoji: string | null,
  currentEmoji: string | undefined,
  onApply: (emoji: string) => void,
): boolean {
  if (!emoji || emoji === currentEmoji) return false
  onApply(emoji)
  return true
}

export interface HabitSaveRefusalTarget {
  guided: boolean
  showSaveError: (message: string) => void
  getFieldState: (field: 'itemType' | 'datePhrase') => { invalid: boolean }
  showError: (message: string) => void
}

export function reportRefusedHabitSave(refusal: string, target: HabitSaveRefusalTarget): void {
  if (target.guided) {
    target.showSaveError(refusal)
    return
  }
  if (target.getFieldState('itemType').invalid || target.getFieldState('datePhrase').invalid) return
  target.showError(refusal)
}

export function buildHabitEmojiSuggestionAvailability(
  title: string,
  atLimit: boolean,
  labels: { titleRequired: string; limitReached: string },
): { canSuggest: boolean; hint?: string } {
  if (!title.trim()) return { canSuggest: false, hint: labels.titleRequired }
  if (atLimit) return { canSuggest: false, hint: labels.limitReached }
  return { canSuggest: true }
}
