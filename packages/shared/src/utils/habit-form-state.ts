import { habitSuggestionCreateValues, habitSuggestionFormState } from '../chat/habit-suggestions'
import type { HabitSuggestionDraft } from '../types/habit-suggestions'
import type { HabitDetail, NormalizedHabit, ScheduledReminderTime, UpdateHabitRequest } from '../types/habit'
import { habitFormSchema, type HabitFormData } from '../validation'
import { formatAPIDate } from './dates'
import { extractBackendErrorCode, getFriendlyErrorMessage } from './error-utils'
import { getHabitDisplayStartDate, type HabitFormValidationContext } from './habit-form-helpers'
import type { buildUpdateHabitRequest as BuildUpdateHabitRequest } from './habit-request-builders'
import { rebaseSelectedIds } from './habits'
import { toTime24 } from './time-field'

export const DEFAULT_REMINDER_TIMES = [0, 15] as const

function editableReminders(habit: NormalizedHabit, detail?: HabitDetail | null) {
  const source = detail ?? habit
  const relative = source.relativeReminders ?? habit.relativeReminders ?? []
  const offsets = [...new Set([
    ...source.reminderTimes,
    ...relative.flatMap((reminder) => reminder.minutesBefore == null ? [] : [reminder.minutesBefore]),
  ])]
  const clocks: ScheduledReminderTime[] = source.dueTime
    ? [...source.scheduledReminders, ...relative.flatMap((reminder) =>
        reminder.when && reminder.time ? [{ when: reminder.when, time: reminder.time }] : [])]
    : source.scheduledReminders
  const scheduledReminders = clocks
    .filter((reminder, index) =>
      clocks.findIndex((other) => other.when === reminder.when && other.time === reminder.time) === index)
    .map((reminder) => ({ ...reminder }))
  return {
    reminderTimes: offsets.length || scheduledReminders.length ? offsets : [...DEFAULT_REMINDER_TIMES],
    scheduledReminders,
  }
}

export type HabitFormMode = 'oneTime' | 'recurring' | 'flexible' | 'general'

export interface HabitFormModeActions {
  setOneTime: () => void
  setRecurring: () => void
  setFlexible: () => void
  setGeneral: () => void
}

export interface HabitFormStateSnapshot {
  formValues: HabitFormData
  mode: HabitFormMode
  reminderTimes: number[]
  selectedGoalIds: string[]
  selectedTagIds: string[]
}

export interface EditHabitFormStateSnapshot extends HabitFormStateSnapshot {
  originalEndDate: string
}

export interface AutoManagedReminderEnabledInput {
  dueTime: string
  scheduledReminderCount: number
  reminderEnabled: boolean
  reminderWasManuallyToggled: boolean
}

export function buildEmptyHabitFormValues(initialDate?: string | null): HabitFormData {
  return {
    itemType: 'task',
    title: '',
    description: '',
    emoji: '',
    frequencyUnit: null,
    frequencyQuantity: null,
    intervalWeeks: 1,
    days: [],
    monthDays: [],
    isBadHabit: false,
    isGeneral: false,
    isFlexible: false,
    dueDate: initialDate ?? formatAPIDate(new Date()),
    dueTime: '',
    dueEndTime: '',
    endDate: '',
    reminderEnabled: false,
    scheduledReminders: [],
    slipAlertEnabled: false,
    checklistItems: [],
  }
}

export function resolveAutoManagedReminderEnabled({
  dueTime,
  scheduledReminderCount,
  reminderEnabled,
  reminderWasManuallyToggled,
}: AutoManagedReminderEnabledInput): boolean | null {
  if (reminderWasManuallyToggled) return null

  if (dueTime) {
    return reminderEnabled ? null : true
  }

  if (scheduledReminderCount === 0) {
    return reminderEnabled ? false : null
  }

  return null
}

export function resolveHabitFormMode(habit: Pick<NormalizedHabit, 'isGeneral' | 'isFlexible' | 'frequencyUnit'>): HabitFormMode {
  if (habit.isGeneral) return 'general'
  if (habit.isFlexible) return 'flexible'
  if (habit.frequencyUnit) return 'recurring'
  return 'oneTime'
}

export function applyHabitFormMode(
  mode: HabitFormMode,
  actions: HabitFormModeActions,
): void {
  switch (mode) {
    case 'general':
      actions.setGeneral()
      return
    case 'flexible':
      actions.setFlexible()
      return
    case 'recurring':
      actions.setRecurring()
      return
    case 'oneTime':
      actions.setOneTime()
      return
  }
}

export function toggleSelectedId(
  selectedIds: readonly string[],
  id: string,
): string[] {
  const index = selectedIds.indexOf(id)
  if (index >= 0) {
    return selectedIds.filter((selectedId) => selectedId !== id)
  }

  return [...selectedIds, id]
}

export function buildParentHabitFormState(
  parent: NormalizedHabit,
  initialDate?: string | null,
): HabitFormStateSnapshot {
  const mode = resolveHabitFormMode(parent)
  return {
    formValues: {
      itemType: mode === 'general' || mode === 'oneTime' ? 'task' : 'habit',
      title: '',
      description: '',
      emoji: parent.emoji ?? '',
      frequencyUnit: parent.frequencyUnit,
      frequencyQuantity: parent.frequencyQuantity,
      intervalWeeks: parent.intervalWeeks ?? 1,
      days: [...parent.days],
      monthDays: [...(parent.monthDays ?? [])],
      isBadHabit: parent.isBadHabit,
      isGeneral: parent.isGeneral,
      isFlexible: parent.isFlexible,
      dueDate: mode === 'general' ? '' : initialDate ?? parent.dueDate,
      dueTime: toTime24(parent.dueTime),
      dueEndTime: toTime24(parent.dueEndTime),
      endDate: parent.endDate ?? '',
      repeatReminder: parent.repeatReminder,
      reminderEnabled: parent.reminderEnabled,
      scheduledReminders: editableReminders(parent).scheduledReminders,
      slipAlertEnabled: parent.slipAlertEnabled,
      checklistItems: [],
    },
    mode,
    reminderTimes: editableReminders(parent).reminderTimes,
    selectedGoalIds: parent.linkedGoals?.map((goal) => goal.id) ?? [],
    selectedTagIds: parent.tags.map((tag) => tag.id),
  }
}

export function buildEditHabitFormState(
  habit: NormalizedHabit,
  detail?: HabitDetail | null,
): EditHabitFormStateSnapshot {
  const mode = resolveHabitFormMode(habit)
  return {
    formValues: {
      itemType: mode === 'general' || mode === 'oneTime' ? 'task' : 'habit',
      datePhrase: '',
      title: habit.title,
      description: habit.description ?? '',
      emoji: detail?.emoji ?? habit.emoji ?? '',
      frequencyUnit: habit.frequencyUnit,
      frequencyQuantity: habit.frequencyQuantity,
      intervalWeeks: detail?.intervalWeeks ?? habit.intervalWeeks ?? 1,
      days: [...habit.days],
      monthDays: [...(detail?.monthDays ?? habit.monthDays ?? [])],
      isBadHabit: habit.isBadHabit,
      isGeneral: habit.isGeneral,
      isFlexible: habit.isFlexible,
      dueDate: mode === 'general' ? '' : mode === 'oneTime'
        ? detail?.dueDate ?? habit.dueDate
        : detail?.startDate ?? getHabitDisplayStartDate(habit).slice(0, 10),
      dueTime: toTime24(detail?.dueTime ?? habit.dueTime),
      dueEndTime: toTime24(detail?.dueEndTime ?? habit.dueEndTime),
      endDate: detail?.endDate ?? '',
      repeatReminder: detail?.repeatReminder ?? habit.repeatReminder,
      reminderEnabled: habit.reminderEnabled,
      scheduledReminders: editableReminders(habit, detail).scheduledReminders,
      slipAlertEnabled: habit.slipAlertEnabled,
      checklistItems: [...habit.checklistItems],
    },
    mode,
    originalEndDate: detail?.endDate ?? '',
    reminderTimes: editableReminders(habit, detail).reminderTimes,
    selectedGoalIds: habit.linkedGoals?.map((goal) => goal.id) ?? [],
    selectedTagIds: habit.tags.map((tag) => tag.id),
  }
}

export function selectHabitGoal(goalIds: string[], goalId: string): string[] {
  return goalIds.includes(goalId) ? goalIds : [...goalIds, goalId]
}

const MODE_FIELDS = ['frequencyUnit', 'frequencyQuantity', 'intervalWeeks', 'days', 'monthDays', 'isGeneral', 'isFlexible', 'dueDate', 'datePhrase', 'dateIssue', 'dueTime', 'dueEndTime', 'endDate', 'repeatReminder', 'reminderEnabled', 'scheduledReminders', 'isBadHabit', 'slipAlertEnabled'] as const

export class HabitModeDrafts {
  habitMode: 'recurring' | 'flexible' = 'recurring'
  taskMode: 'oneTime' | 'general' = 'oneTime'
  private drafts = new Map<HabitFormMode, Partial<HabitFormData>>()

  switch(values: HabitFormData, nextMode: HabitFormMode): Partial<HabitFormData> | undefined {
    const previousMode = resolveHabitFormMode({ ...values, frequencyUnit: values.frequencyUnit ?? null })
    if (previousMode === 'recurring' || previousMode === 'flexible') this.habitMode = previousMode
    else this.taskMode = previousMode
    if (nextMode === 'recurring' || nextMode === 'flexible') this.habitMode = nextMode
    else this.taskMode = nextMode
    if (previousMode === nextMode) return undefined
    this.drafts.set(previousMode, Object.fromEntries(MODE_FIELDS.map((field) => [field, values[field]])))
    return this.drafts.get(nextMode)
  }

  clear(): void { this.drafts.clear(); this.habitMode = 'recurring'; this.taskMode = 'oneTime' }
}

const serializeSortedIds = (ids: readonly string[]) =>
  JSON.stringify([...ids].sort((left, right) => left.localeCompare(right)))

export function applyCreateHabitOpenReset({
  flowRun,
  initialDate,
  initialTitle: rawInitialTitle,
  initialSuggestion: rawInitialSuggestion,
  parentHabit,
  activeView,
  formHelpers,
  tags,
  resetModalState,
  setSelectedGoalIds,
  replaceSubHabits,
  setReminderTimes,
  setReminderWasManuallyToggled,
}: {
  flowRun: number
  initialDate?: string | null
  initialTitle: string
  initialSuggestion?: HabitSuggestionDraft
  parentHabit?: NormalizedHabit | null
  activeView?: string
  formHelpers: HabitFormModeActions & {
    clearBackendErrors: () => void
    resetModeDrafts: () => void
    form: {
      reset: (values: Partial<HabitFormData>) => void
      getValues: () => Partial<HabitFormData>
    }
  }
  tags: { resetTags: (tagIds?: string[]) => void }
  resetModalState: () => void
  setSelectedGoalIds: (ids: string[]) => void
  replaceSubHabits: () => void
  setReminderTimes: (times: number[]) => void
  setReminderWasManuallyToggled: (toggled: boolean) => void
}) {
  const initialTitle = flowRun === 0 ? rawInitialTitle : ''
  const initialSuggestion = flowRun === 0 ? rawInitialSuggestion : undefined
  const fallbackDate = initialDate ?? ''

  resetModalState()
  formHelpers.clearBackendErrors()
  formHelpers.resetModeDrafts()
  formHelpers.form.reset({ ...buildEmptyHabitFormValues(fallbackDate), title: initialTitle })
  tags.resetTags()
  setSelectedGoalIds([])
  replaceSubHabits()
  setReminderTimes([0, 15])

  let initialReminderTimes = [0, 15]
  let prefill: HabitFormStateSnapshot | null = null

  if (parentHabit) {
    prefill = buildParentHabitFormState(parentHabit, fallbackDate)
    formHelpers.form.reset(prefill.formValues)
    applyHabitFormMode(prefill.mode, formHelpers)
    tags.resetTags(prefill.selectedTagIds)
    setSelectedGoalIds(prefill.selectedGoalIds)
    initialReminderTimes = prefill.reminderTimes
    setReminderTimes(initialReminderTimes)
  } else if (initialSuggestion) {
    formHelpers.form.reset(habitSuggestionCreateValues(initialSuggestion))
    applyHabitFormMode(initialSuggestion.type === 'Task' ? 'oneTime' : 'recurring', formHelpers)
    initialReminderTimes = initialSuggestion.reminderMinutesBefore === null ? [] : [initialSuggestion.reminderMinutesBefore]
    setReminderTimes(initialReminderTimes)
    setReminderWasManuallyToggled(true)
  } else if (activeView === 'general') {
    formHelpers.setGeneral()
  }
  formHelpers.form.reset(formHelpers.form.getValues())

  return {
    tagIds: serializeSortedIds(prefill?.selectedTagIds ?? []),
    goalIds: serializeSortedIds(prefill?.selectedGoalIds ?? []),
    subHabits: JSON.stringify([]),
    reminderTimes: JSON.stringify(initialReminderTimes),
  }
}

export function reportCreateHabitModalFailure({
  error,
  isSubHabitMode,
  translate,
  reportBackendErrors,
  setCreateBoundary,
  setSaveError,
}: {
  error: unknown
  isSubHabitMode: boolean
  translate: (key: string, values?: Record<string, string | number | Date>) => string
  reportBackendErrors: (error: unknown) => boolean
  setCreateBoundary: (boundary: 'habit' | 'pro') => void
  setSaveError: (message: string) => void
}): void {
  const code = extractBackendErrorCode(error)
  if (code === 'HABIT_LIMIT_REACHED' || code === 'PAY_GATE') {
    setCreateBoundary(code === 'HABIT_LIMIT_REACHED' ? 'habit' : 'pro')
    return
  }
  if (reportBackendErrors(error)) return
  setSaveError(
    getFriendlyErrorMessage(
      error,
      translate,
      isSubHabitMode ? 'errors.createSubHabit' : 'errors.createHabit',
      isSubHabitMode ? 'subHabit' : 'habit',
    ),
  )
}

export interface EditRelationshipRefs {
  touched: { goalIds: boolean; tagIds: boolean; slipAlertEnabled: boolean }
  baseline: { goalIds: string[]; tagIds: string[] }
  hydrated: { current: boolean }
  sessionHabitId: { current: string | null }
  previousLoaded: { current: boolean }
}

export function hydrateEditHabitRelationships({
  open,
  habit,
  habitDetail,
  sessionHabitId,
  relationshipFieldsLoaded,
  refs,
  tags,
  setSelectedGoalIds,
  setInitialTagIds,
  setInitialGoalIds,
  resetSlipAlertField,
}: {
  open: boolean
  habit: NormalizedHabit | null
  habitDetail: HabitDetail | undefined
  sessionHabitId: string | null
  relationshipFieldsLoaded: boolean
  refs: EditRelationshipRefs
  tags: { selectedTagIds: readonly string[]; replaceSelectedTags: (ids: string[]) => void }
  setSelectedGoalIds: (updater: (current: string[]) => string[]) => void
  setInitialTagIds: (json: string) => void
  setInitialGoalIds: (json: string) => void
  resetSlipAlertField: (defaultValue: boolean) => void
}): void {
  if (sessionHabitId !== refs.sessionHabitId.current) {
    refs.sessionHabitId.current = sessionHabitId
    refs.previousLoaded.current = relationshipFieldsLoaded
    refs.touched.goalIds = false
    refs.touched.tagIds = false
    refs.touched.slipAlertEnabled = false
    refs.baseline.goalIds = []
    refs.baseline.tagIds = []
    return
  }
  const authorityArrived = !refs.previousLoaded.current && relationshipFieldsLoaded
  refs.previousLoaded.current = relationshipFieldsLoaded
  if (!authorityArrived || !open || !habit) return

  const prefill = buildEditHabitFormState(habit, habitDetail)
  const authoritativeTagIds = prefill.selectedTagIds
  const authoritativeGoalIds = prefill.selectedGoalIds
  tags.replaceSelectedTags(
    refs.touched.tagIds
      ? rebaseSelectedIds(authoritativeTagIds, refs.baseline.tagIds, [...tags.selectedTagIds])
      : authoritativeTagIds,
  )
  setSelectedGoalIds((currentGoalIds) =>
    refs.touched.goalIds
      ? rebaseSelectedIds(authoritativeGoalIds, refs.baseline.goalIds, currentGoalIds)
      : authoritativeGoalIds,
  )
  setInitialTagIds(serializeSortedIds(authoritativeTagIds))
  setInitialGoalIds(serializeSortedIds(authoritativeGoalIds))
  refs.baseline.goalIds = authoritativeGoalIds
  refs.baseline.tagIds = authoritativeTagIds
  if (!refs.touched.slipAlertEnabled) resetSlipAlertField(prefill.formValues.slipAlertEnabled)
  refs.hydrated.current = true
}

export function syncEditHabitSessionPrefill({
  open,
  habit,
  habitDetail,
  initialSuggestion,
  sessionHabitId,
  sessionDetailId,
  relationshipFieldsLoaded,
  previousSessionRef,
  refs,
  isFormDirty,
  currentSlipAlertEnabled,
  onHabitChanged,
  resetModeDrafts,
  resetForm,
  applyMode,
  setOriginalEndDate,
  setReminderTimes,
  setSelectedGoalIds,
  setInitialTagIds,
  setInitialGoalIds,
  setInitialReminderTimes,
  tags,
}: {
  open: boolean
  habit: NormalizedHabit | null
  habitDetail: HabitDetail | undefined
  initialSuggestion?: HabitSuggestionDraft
  sessionHabitId: string | null
  sessionDetailId: string | null
  relationshipFieldsLoaded: boolean
  previousSessionRef: { current: { habitId: string | null; detailId: string | null } }
  refs: Pick<EditRelationshipRefs, 'touched' | 'baseline' | 'hydrated'>
  isFormDirty: boolean
  currentSlipAlertEnabled: boolean | undefined
  onHabitChanged: () => void
  resetModeDrafts: () => void
  resetForm: (values: HabitFormData) => void
  applyMode: (mode: HabitFormMode) => void
  setOriginalEndDate: (date: string) => void
  setReminderTimes: (times: number[]) => void
  setSelectedGoalIds: (ids: string[]) => void
  setInitialTagIds: (json: string) => void
  setInitialGoalIds: (json: string) => void
  setInitialReminderTimes: (json: string) => void
  tags: { resetTags: (ids?: string[]) => void; replaceSelectedTags: (ids: string[]) => void }
}): void {
  const previousSession = previousSessionRef.current
  if (sessionHabitId === previousSession.habitId && sessionDetailId === previousSession.detailId) return
  const habitChanged = sessionHabitId !== previousSession.habitId
  previousSessionRef.current = { habitId: sessionHabitId, detailId: sessionDetailId }
  if (!open || !habit) return
  if (!habitChanged && isFormDirty) return

  const prefill = habitSuggestionFormState(buildEditHabitFormState(habit, habitDetail), initialSuggestion)
  const formValues = refs.touched.slipAlertEnabled
    ? { ...prefill.formValues, slipAlertEnabled: Boolean(currentSlipAlertEnabled) }
    : prefill.formValues
  if (habitChanged) onHabitChanged()
  resetModeDrafts()
  resetForm(formValues)
  setOriginalEndDate(prefill.originalEndDate)
  setReminderTimes(prefill.reminderTimes)
  if (!refs.touched.tagIds) {
    if (habitChanged) tags.resetTags(prefill.selectedTagIds)
    else tags.replaceSelectedTags(prefill.selectedTagIds)
    refs.baseline.tagIds = prefill.selectedTagIds
    setInitialTagIds(serializeSortedIds(prefill.selectedTagIds))
  }
  if (!refs.touched.goalIds) {
    setSelectedGoalIds(prefill.selectedGoalIds)
    refs.baseline.goalIds = prefill.selectedGoalIds
    setInitialGoalIds(serializeSortedIds(prefill.selectedGoalIds))
  }
  setInitialReminderTimes(JSON.stringify(prefill.reminderTimes))
  refs.hydrated.current = relationshipFieldsLoaded
  applyMode(prefill.mode)
}

export async function buildValidatedEditHabitRequest({
  parentBaseline,
  getHasItemType,
  triggerValidation,
  openInvalidText,
  validateAll,
  getRawValues,
  isOneTime,
  originalEndDate,
  reminderTimes,
  selectedGoalIds,
  selectedTagIds,
  initialGoalIds,
  initialTagIds,
  isSlipAlertDirty,
  relationshipFieldsHydrated,
  buildUpdateRequest,
  prepareParent,
  onReminderEnabled,
  setSaveError,
}: {
  parentBaseline: HabitDetail['parentId']
  getHasItemType: () => boolean
  triggerValidation: () => Promise<boolean>
  openInvalidText: () => boolean
  validateAll: (context?: HabitFormValidationContext) => string | null
  getRawValues: () => unknown
  isOneTime: boolean
  originalEndDate: string
  reminderTimes: number[]
  selectedGoalIds: string[]
  selectedTagIds: readonly string[]
  initialGoalIds: string
  initialTagIds: string
  isSlipAlertDirty: () => boolean
  relationshipFieldsHydrated: boolean
  buildUpdateRequest: typeof BuildUpdateHabitRequest
  prepareParent: (isGeneral: boolean, baseline: HabitDetail['parentId']) => { change: Partial<UpdateHabitRequest>; error: string | null }
  onReminderEnabled?: () => void
  setSaveError: (message: string | null) => void
}): Promise<UpdateHabitRequest | null> {
  if (!getHasItemType()) {
    validateAll()
    return null
  }
  if (!await triggerValidation()) {
    if (!openInvalidText()) setSaveError(validateAll())
    return null
  }
  const error = validateAll({
    reminderTimes,
    selectedGoalIds,
    selectedTagIds: [...selectedTagIds],
  })
  if (error) {
    setSaveError(error)
    return null
  }
  const data = habitFormSchema.parse(getRawValues())
  const parentDraft = prepareParent(data.isGeneral, parentBaseline)
  if (parentDraft.error) {
    setSaveError(parentDraft.error)
    return null
  }
  if (data.reminderEnabled) onReminderEnabled?.()

  const request = buildUpdateRequest(data, isOneTime, originalEndDate, reminderTimes, selectedGoalIds)
  const goalIdsChanged = serializeSortedIds(selectedGoalIds) !== initialGoalIds
  const tagIdsChanged = serializeSortedIds(selectedTagIds) !== initialTagIds
  if (!relationshipFieldsHydrated && !goalIdsChanged) delete request.goalIds
  if (!relationshipFieldsHydrated && !isSlipAlertDirty()) delete request.slipAlertEnabled
  if (relationshipFieldsHydrated || tagIdsChanged) request.tagIds = [...selectedTagIds]
  return { ...request, ...parentDraft.change }
}
