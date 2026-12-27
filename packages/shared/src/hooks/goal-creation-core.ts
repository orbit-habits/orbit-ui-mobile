import type { CreateGoalRequest, GoalType } from '../types/goal'
import { validateGoalForm } from '../validation/goal-form'
import { buildGoalTitle, getFirstGoalDraftFieldError, getGoalDraftFieldErrorKeys, hasGoalFollowUpAnswer, parseGoalTargetValue } from '../utils/goal-form'
import { getFriendlyErrorMessage } from '../utils/error-utils'
import type { StateHook, StateSetter } from './state-adapter'
import type { SubmitHold, SubmitOutcome } from './submit-hold-core'

export interface CreateGoalSheetProps {
  open: boolean
  onClose: () => void
  initialHabitIds?: string[]
  onCreated?: (goalId: string, habitIds: string[]) => void
  /** The habit the goal starts from, when the habit flow opens it. The guided flow skips "Which habits" and shows this title on the summary. */
  fromHabit?: { title: string }
  /** Opens the goal the guided flow created. The filled action of its result dialog calls it. Absent, that action returns to the caller. */
  onOpenGoal?: (goalId: string) => void
}

interface GoalDraft {
  goalType: GoalType
  description: string
  targetValue: string
  unit: string
  standardUnit?: string
  deadline: string
  habitIds: string[]
}

type GoalField = 'description' | 'targetValue' | 'unit'
type GoalFields = Pick<GoalDraft, GoalField>
type Translate = (key: string) => string

interface GoalBackendErrors {
  fieldErrors: Partial<Record<GoalField, string>>
  clearBackendErrors: () => void
  reportBackendErrors: (error: unknown) => { field: GoalField | undefined; handled: boolean }
}

interface FocusTarget { focus: () => void }
export interface GoalDismissGuard {
  canDismiss: boolean
  showDiscardDialog: boolean
  requestDismiss: () => void
  cancelDismiss: () => void
  confirmDismiss: () => void
}

export interface GoalCreationAdapters<Input extends FocusTarget = FocusTarget> {
  useRef: (initial: null) => { current: Input | null }
  useEffect: (effect: () => void, dependencies: readonly unknown[]) => void
  useDismissGuard: (options: { isDirty: boolean; onDismiss: () => void }) => GoalDismissGuard
  useState: StateHook
  useCreateGoal: () => { mutateAsync: (request: CreateGoalRequest) => Promise<{ id: string }> }
  useSubmitHold: () => SubmitHold
  useBackendFieldErrors: (values: GoalFields, names: Record<GoalField, string>) => GoalBackendErrors
  getAccountGeneration: () => number
  useAccountId?: () => string | null
  /** The account time zone. The draft read works out today when it runs, so a cached render never keeps an old day. */
  useTimeZone?: () => string | null | undefined
  readDraft?: (accountId: string | null, timeZone: string | null | undefined) => GoalDraft | null
  loadDraft?: (accountId: string | null, timeZone: string | null | undefined) => Promise<GoalDraft | null>
  writeDraft?: (accountId: string | null, draft: GoalDraft) => void
  clearDraft?: (accountId: string | null) => void
}

export interface GoalCreationOptions extends CreateGoalSheetProps {
  translate: Translate
  /** The language of the person, which decides how a typed target reads. */
  locale: string
  showError: (message: string) => void
  closeSheet: (afterDismiss: () => void, automatic?: boolean) => void
}

export interface GoalCreationState<Input> extends GoalDraft {
  descriptionRef: { current: Input | null }
  targetRef: { current: Input | null }
  unitRef: { current: Input | null }
  dismissGuard: GoalDismissGuard
  selectingHabits: boolean
  setSelectingHabits: StateSetter<boolean>
  focusRequest: { field: GoalField } | null
  fieldErrors: Record<string, string>
  formError: string
  isSubmitting: boolean
  isStreak: boolean
  isDirty: boolean
  showFollowUps: boolean
  dismiss: () => void
  onSubmit: () => Promise<void>
  setDescription: (value: string) => void
  setTargetValue: (value: string) => void
  setUnit: (value: string) => void
  setDeadline: (value: string) => void
  setHabitIds: (value: string[]) => void
  handleTypeChange: (type: GoalType) => void
}

export function createGoalDraft(habitIds: string[] = []): GoalDraft {
  return { goalType: 'Standard', description: '', targetValue: '', unit: '', deadline: '', habitIds }
}

export function isGoalDraftDirty(draft: GoalDraft, initialHabitIds: string[]): boolean {
  return draft.goalType !== 'Standard' || draft.description.trim().length > 0 ||
    draft.targetValue.trim().length > 0 || draft.unit.trim().length > 0 ||
    draft.deadline.length > 0 || draft.habitIds.join() !== initialHabitIds.join()
}

export function getGoalCreationError(draft: GoalDraft, locale: string): { key: string; field: GoalField | '_form'; focusField: GoalField | undefined } | null {
  const key = validateGoalForm(draft.description, parseGoalTargetValue(draft.targetValue, locale), draft.unit)
  if (!key) return null
  const first = getFirstGoalDraftFieldError(getGoalDraftFieldErrorKeys(draft.description, draft.targetValue, draft.unit, locale))
  const fields: Record<string, GoalField> = {
    'goals.form.titleRequired': 'description', 'goals.form.titleTooLong': 'description',
    'goals.form.targetValueRequired': 'targetValue', 'goals.form.unitRequired': 'unit', 'goals.form.unitTooLong': 'unit',
  }
  return { key, field: fields[key] ?? '_form', focusField: key === 'goals.form.titleRequired' ? 'description' : first?.field }
}

/** The streak has its own unit. The unit that the person typed comes back with the standard type. */
export function changeGoalDraftType(draft: GoalDraft, goalType: GoalType, streakUnit: string): GoalDraft {
  if (draft.goalType === goalType) return draft
  return goalType === 'Streak'
    ? { ...draft, goalType, unit: streakUnit, standardUnit: draft.unit }
    : { ...draft, goalType, unit: draft.standardUnit ?? '' }
}

export function buildGoalCreationRequest(draft: GoalDraft, locale: string): CreateGoalRequest {
  return {
    title: buildGoalTitle(draft.description, draft.targetValue, draft.unit),
    targetValue: parseGoalTargetValue(draft.targetValue, locale) ?? 0,
    unit: draft.unit.trim(),
    type: draft.goalType,
    habitIds: draft.habitIds,
    ...(draft.deadline ? { deadline: draft.deadline } : {}),
  }
}

export function createUseGoalCreation<Input extends FocusTarget>({
  useState, useRef, useEffect, useDismissGuard, useCreateGoal, useSubmitHold, useBackendFieldErrors, getAccountGeneration,
  useAccountId, useTimeZone, readDraft, loadDraft, writeDraft, clearDraft,
}: GoalCreationAdapters<Input>) {
  return function useGoalCreation({ open, fromHabit, initialHabitIds = [], translate, locale, showError, closeSheet, onClose, onCreated }: GoalCreationOptions): GoalCreationState<Input> {
    const accountId = useAccountId?.() ?? null
    const timeZone = useTimeZone?.()
    const usesDraft = open && !fromHabit && initialHabitIds.length === 0
    const [initialStored] = useState(() => usesDraft && accountId ? readDraft?.(accountId, timeZone) ?? null : null)
    const [draft, setDraft] = useState(() => initialStored ?? createGoalDraft(initialHabitIds))
    const [selectingHabits, setSelectingHabits] = useState(false)
    const [submitted, setSubmitted] = useState(false)
    const [formError, setFormError] = useState('')
    const [focusRequest, setFocusRequest] = useState<{ field: GoalField } | null>(null)
    const [showFollowUps, setShowFollowUps] = useState(() => initialStored ? hasGoalFollowUpAnswer(initialStored) : false)
    const [persistence] = useState(() => ({
      edited: false,
      hydratedAccount: initialStored ? accountId : null,
      saveActive: Boolean(usesDraft && accountId && (initialStored !== null || !loadDraft)),
    }))
    const updateDraft = (change: Partial<GoalDraft>) => {
      persistence.edited = true
      setDraft((current) => ({ ...current, ...change }))
      if (hasGoalFollowUpAnswer({ ...draft, ...change })) setShowFollowUps(true)
    }
    const descriptionRef = useRef(null)
    const targetRef = useRef(null)
    const unitRef = useRef(null)
    useEffect(() => {
      const targets = { description: descriptionRef, targetValue: targetRef, unit: unitRef }
      if (focusRequest) targets[focusRequest.field].current?.focus()
    }, [focusRequest])
    useEffect(() => {
      if (!usesDraft || !accountId) return
      if (persistence.hydratedAccount === accountId) {
        persistence.saveActive = true
        return
      }
      const syncStored = readDraft?.(accountId, timeZone) ?? null
      if (syncStored) {
        persistence.hydratedAccount = accountId
        if (!persistence.edited) {
          setDraft(syncStored)
          setShowFollowUps(hasGoalFollowUpAnswer(syncStored))
        }
        persistence.saveActive = true
        return
      }
      if (!loadDraft) {
        persistence.hydratedAccount = accountId
        persistence.saveActive = true
        return
      }
      const targetAccount = accountId
      void loadDraft(targetAccount, timeZone).then((loaded) => {
        if (persistence.hydratedAccount === targetAccount) return
        persistence.hydratedAccount = targetAccount
        if (loaded && !persistence.edited) {
          setDraft(loaded)
          setShowFollowUps(hasGoalFollowUpAnswer(loaded))
        }
        persistence.saveActive = true
      })
    }, [accountId, persistence, timeZone, usesDraft])
    useEffect(() => {
      if (!usesDraft || !accountId || !persistence.saveActive) return
      if (isGoalDraftDirty(draft, [])) writeDraft?.(accountId, draft)
      else clearDraft?.(accountId)
    }, [accountId, draft, persistence, usesDraft])
    const mutation = useCreateGoal()
    const backend = useBackendFieldErrors(draft, { description: 'Title', targetValue: 'TargetValue', unit: 'Unit' })
    const error = getGoalCreationError(draft, locale)
    const fieldErrors = { ...(submitted && error ? { [error.field]: translate(error.key) } : {}), ...backend.fieldErrors }
    const resetForm = () => {
      setDraft(createGoalDraft(initialHabitIds))
      setSubmitted(false)
      setFormError('')
      setShowFollowUps(false)
      backend.clearBackendErrors()
    }
    const dismiss = () => {
      persistence.saveActive = false
      if (usesDraft) clearDraft?.(accountId)
      const generation = getAccountGeneration()
      closeSheet(() => {
        if (getAccountGeneration() !== generation) return
        resetForm()
        onClose()
      })
    }
    const submission = useSubmitHold()
    const submitGoal = async (startRequest: () => void): Promise<SubmitOutcome> => {
      setSubmitted(true)
      setShowFollowUps(true)
      setFormError('')
      if (error) {
        showError(translate(error.key))
        if (error.focusField) setFocusRequest({ field: error.focusField })
        return 'stay'
      }
      const generation = getAccountGeneration()
      startRequest()
      try {
        const created = await mutation.mutateAsync(buildGoalCreationRequest(draft, locale))
        if (getAccountGeneration() !== generation) return 'stay'
        persistence.saveActive = false
        if (usesDraft) clearDraft?.(accountId)
        closeSheet(() => {
          submission.release()
          if (getAccountGeneration() !== generation) return
          onCreated?.(created.id, draft.habitIds)
          onClose()
          resetForm()
        }, true)
        return 'leave'
      } catch (failure: unknown) {
        if (getAccountGeneration() !== generation) return 'stay'
        const { field, handled } = backend.reportBackendErrors(failure)
        if (field) setFocusRequest({ field })
        if (!handled) setFormError(getFriendlyErrorMessage(failure, translate, 'goals.form.createError', 'goal'))
        return 'stay'
      }
    }
    const onSubmit = () => submission.run(submitGoal)
    const isDirty = isGoalDraftDirty(draft, initialHabitIds)
    const dismissGuard = useDismissGuard({ isDirty, onDismiss: dismiss })
    return {
      descriptionRef, targetRef, unitRef, dismissGuard,
      ...draft, selectingHabits, setSelectingHabits, focusRequest, fieldErrors, formError,
      isSubmitting: submission.waiting, isStreak: draft.goalType === 'Streak',
      isDirty, showFollowUps, dismiss, onSubmit,
      setDescription: (description: string) => updateDraft({ description }),
      setTargetValue: (targetValue: string) => updateDraft({ targetValue }),
      setUnit: (unit: string) => updateDraft({ unit }),
      setDeadline: (deadline: string) => updateDraft({ deadline }),
      setHabitIds: (habitIds: string[]) => { persistence.edited = true; setDraft((current) => ({ ...current, habitIds })) },
      handleTypeChange: (goalType: GoalType) => {
        persistence.edited = true
        setShowFollowUps(true)
        setDraft((current) => changeGoalDraftType(current, goalType, translate('goals.form.streakUnit')))
      },
    }
  }
}
