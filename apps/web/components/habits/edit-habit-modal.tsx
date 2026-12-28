'use client'

import { useAiAllowanceCopy } from '@/hooks/use-ai-allowance-copy'

import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { FlowScreen } from '@/components/ui/flow-screen'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { GuidedHabitFlow, type GuidedHabitCompletion, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { HabitResultDialog } from '@/components/habits/guided/habit-result-dialog'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { useSheetHost } from '@/hooks/use-sheet-host'

import { EditorParentField } from './editor-parent-field'
import { useEditorParent } from '@/hooks/use-editor-parent'
import { useReminderPermission } from '@/hooks/use-reminder-permission'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useProfile } from '@/hooks/use-profile'
import { useOffline } from '@/hooks/use-offline'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import { useAppToast } from '@/hooks/use-app-toast'
import { useHabitEditNavigationGuard } from '@/hooks/use-habit-create-navigation-guard'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useHabitDetail } from '@/hooks/use-habit-queries'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useEditDraft } from '@/lib/edit-draft'
import { isSignedOutFailure } from '@/lib/client-action'
import { useHeldAccountId } from '@/stores/auth-store'
import { DraftBackLine } from '@/components/ui/draft-back-line'
import {
  applyHabitFormMode, applyHabitEmojiSuggestion, buildHabitFormPatchFromSuggestion, buildUpdateHabitRequest, EMPTY_HABIT_FORM_PROPOSAL,
  coalesceFormText, createHabitFormSuggestionRevision, extractBackendErrorCode, extractBackendStatus,
  getFriendlyErrorMessage, getHabitDisplayStartDate, describeEditDetailsError, resolveEditDetails, createHabitSetupApplication,
  type HabitFlowStepKey, type HabitPhraseFormOwnership,
  buildHabitEditDraftValues, buildStoredHabitEditValues, restoreHabitEditDraft, type HabitEditDraftValues,
} from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { MAX_GOALS_PER_HABIT } from '@orbit/shared/validation'
import { createSuggestionRequestCoordinator, createUseEditHabitSessionSync, createUseTrackedEditTagSelection, useHabitGoalSelection, type SubmitOutcome } from '@orbit/shared/hooks'

import type { HabitSuggestionDraft } from '@orbit/shared/types'
import type { HabitFormData } from '@orbit/shared/validation'

const useEditHabitSessionSync = createUseEditHabitSessionSync({ useRef, useEffect, useLayoutEffect })
const useTrackedEditTagSelection = createUseTrackedEditTagSelection({ useMemo })

function SavedHabitResult({ habitId, onLeave }: Readonly<{ habitId: string; onLeave: () => void }>) {
  const router = useRouter()
  return <HabitResultDialog habitId={habitId} change="updated" onClose={onLeave} onOpenDestination={(path) => { onLeave(); router.push(path) }} />
}

interface EditHabitModalProps {
  initialSuggestion?: HabitSuggestionDraft
  open: boolean
  onOpenChange: (open: boolean) => void
  habit: NormalizedHabit | null
  onSaved?: () => void | Promise<void>
  relationshipFieldsLoaded?: boolean
  lockedGeneral?: boolean | null
  startStep?: HabitFlowStepKey
}

function hasEditHabitChanges(
  formDirty: boolean,
  selectedTagIds: readonly string[],
  selectedGoalIds: readonly string[],
  reminderTimes: readonly number[],
  initialTagIds: string,
  initialGoalIds: string,
  initialReminderTimes: string,
): boolean {
  const tagIds = JSON.stringify([...selectedTagIds].sort((left, right) => left.localeCompare(right)))
  const goalIds = JSON.stringify([...selectedGoalIds].sort((left, right) => left.localeCompare(right)))
  return formDirty || tagIds !== initialTagIds || goalIds !== initialGoalIds ||
    JSON.stringify(reminderTimes) !== initialReminderTimes
}

export function EditHabitModal(props: Readonly<EditHabitModalProps>) {
  const generation = useAccountGeneration()
  const [discardRound, setDiscardRound] = useState(0)
  if (!props.open) return null
  return <EditHabitDraft key={`${generation}:${props.habit?.id}:${discardRound}`} {...props} onDraftDiscarded={() => setDiscardRound((round) => round + 1)} />
}


function EditHabitDraft({
  open,
  onOpenChange,
  habit,
  onSaved,
  initialSuggestion,
  relationshipFieldsLoaded = true,
  lockedGeneral = null,
  startStep,
  onDraftDiscarded,
}: Readonly<EditHabitModalProps & { onDraftDiscarded: () => void }>) {
  const t = useTranslations()
  const allowanceText = useAiAllowanceCopy()
  const translate = allowanceText
  const locale = useLocale()
  const { isOnline } = useOffline()
  const updateHabit = useUpdateHabit()
  const [saveError, setSaveError] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const [saved, setSaved] = useState(false)
  const { waiting: saving, isRunning: isSubmitting, run: runSubmission, release: releaseSubmission } = useSubmitHold()
  const mountedRef = useRef(true)
  useLayoutEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  const suggestion = useHabitSuggestion()
  const [isEmojiSuggesting, setIsEmojiSuggesting] = useState(false)
  const [emojiFailure, setEmojiFailure] = useState<{ title: string; message: string; atLimit: boolean; habitId: string | null } | null>(null)
  const { showError, showSuccess, showInfo } = useAppToast()

  const { requestPermission: requestReminderPermission } = useReminderPermission(false, () => {})
  const [pendingChecklistItem, setPendingChecklistItem] = useState('')
  const { profile } = useProfile()
  const formHelpers = useHabitForm({ weekStartDay: profile?.weekStartDay })
  const [suggestionRevision] = useState(createHabitFormSuggestionRevision)
  const [suggestionRequests] = useState(createSuggestionRequestCoordinator)
  const phraseOwnershipRef = useRef<HabitPhraseFormOwnership>({ cadence: false, dueTime: false })
  const handlePhraseOwnershipChange = useCallback((ownership: HabitPhraseFormOwnership) => {
    phraseOwnershipRef.current = ownership
  }, [])
  const tags = useTagSelection()
  const relationshipFieldsTouchedRef = useRef({
    goalIds: false,
    tagIds: false,
    slipAlertEnabled: false,
  })
  const trackedTags = useTrackedEditTagSelection(tags, relationshipFieldsTouchedRef)
  const [selectedGoalIds, setSelectedGoalIds] = useState<string[]>([])
  const [originalEndDate, setOriginalEndDate] = useState('')
  const [reminderTimes, setReminderTimes] = useState<number[]>([0, 15])
  const [initialTagIds, setInitialTagIds] = useState('[]')
  const [initialGoalIds, setInitialGoalIds] = useState('[]')
  const [initialReminderTimes, setInitialReminderTimes] = useState('[0,15]')

  const watchedTitle = coalesceFormText(formHelpers.form.watch('title'))

  const atGoalLimit = selectedGoalIds.length >= MAX_GOALS_PER_HABIT
  const fieldsDirty = hasEditHabitChanges(
    formHelpers.form.formState.isDirty || pendingChecklistItem.length > 0 || tags.newTagName.length > 0,
    tags.selectedTagIds,
    selectedGoalIds,
    reminderTimes,
    initialTagIds,
    initialGoalIds,
    initialReminderTimes,
  )
  const {
    data: habitDetail,
    isPending: detailPending,
    isFetching: detailFetching,
    error: detailError,
    refetch: refetchDetail,
    retry: retryDetail,
  } = useHabitDetail(open && habit ? habit.id : null)
  const sessionHabitId = open && habit ? habit.id : null
  const details = resolveEditDetails({ habitId: sessionHabitId, hasDetail: !!habitDetail, pending: detailPending, fetching: detailFetching, error: detailError })
  const detailsFailure = describeEditDetailsError(details.failureShown, details.shownError, translate, () => { void retryDetail() })
  const parent = useEditorParent(habit, habitDetail, formHelpers.isGeneral, lockedGeneral, translate)

  const { closeSheet } = useSheetHost()
  const pendingNavigation = useRef<(() => void) | null>(null)
  const accountId = useHeldAccountId()
  const [storedForm, setStoredForm] = useState<HabitFormData | null>(null)
  const storedReady = Boolean(habitDetail) && relationshipFieldsLoaded && !initialSuggestion
  const draft = useEditDraft<HabitEditDraftValues>({
    accountId,
    flow: 'habit-edit',
    entityId: sessionHabitId,
    returnPath: sessionHabitId ? `/habits/${sessionHabitId}` : undefined,
    stored: storedReady ? buildStoredHabitEditValues(storedForm, { slipAlertEnabled: formHelpers.form.formState.defaultValues?.slipAlertEnabled, tagIdsJson: initialTagIds, goalIdsJson: initialGoalIds, reminderTimesJson: initialReminderTimes }) : null,
    current: buildHabitEditDraftValues(formHelpers.form.watch() as HabitFormData, { tagIds: tags.selectedTagIds, goalIds: selectedGoalIds, reminderTimes, pendingChecklistItem, newTagName: tags.newTagName }),
    restore: (fields) => restoreHabitEditDraft(fields, {
      setFormValue: (name, value) => formHelpers.form.setValue(name, value as never, { shouldDirty: true }),
      touched: relationshipFieldsTouchedRef.current,
      replaceTags: tags.replaceSelectedTags,
      setGoalIds: setSelectedGoalIds,
      setReminderTimes,
      setPendingChecklistItem,
      setNewTagName: tags.setNewTagName,
    }),
  })
  const dismissGuard = useDismissGuard({
    isDirty: fieldsDirty || parent.dirty || uncertain,
    onDismiss: () => { draft.forget(); closeSheet(() => { onOpenChange(false); pendingNavigation.current?.() }) },
  })
  useHabitEditNavigationGuard((action) => {
    if (isSubmitting()) return
    pendingNavigation.current = action
    dismissGuard.requestDismiss()
  })
  const router = useRouter()
  const navigateToUpgrade = useCallback(() => {
    pendingNavigation.current = () => router.push('/upgrade')
    dismissGuard.requestDismiss()
  }, [dismissGuard, router])

  const { toggleGoal, selectCreatedGoal } = useHabitGoalSelection(setSelectedGoalIds, relationshipFieldsTouchedRef)

  const handleSlipAlertEnabledChange = useCallback((nextEnabled: boolean) => {
    relationshipFieldsTouchedRef.current.slipAlertEnabled = true
    formHelpers.form.setValue('slipAlertEnabled', nextEnabled, { shouldDirty: true })
  }, [formHelpers.form])

  const detailToastError = details.toastError
  useEffect(() => {
    if (detailToastError) {
      showError(
        getFriendlyErrorMessage(detailToastError, translate, 'errors.fetchHabitDetails', 'habit'),
      )
    }
  }, [detailToastError, showError, translate])

  useLayoutEffect(() => {
    suggestionRevision.advance()
  }, [sessionHabitId, suggestionRevision])
  useEffect(() => {
    suggestionRequests.updateContext(sessionHabitId, watchedTitle)
  }, [sessionHabitId, suggestionRequests, watchedTitle])
  useEffect(
    () => () => suggestionRequests.updateContext(null, ''),
    [suggestionRequests],
  )
  const prepareSave = useEditHabitSessionSync({
    open,
    habit,
    habitDetail,
    initialSuggestion,
    sessionHabitId,
    relationshipFieldsLoaded,
    relationshipFieldsTouchedRef,
    tags,
    isFormDirty: formHelpers.form.formState.isDirty,
    currentSlipAlertEnabled: formHelpers.form.getValues('slipAlertEnabled'),
    getHasItemType: () => Boolean(formHelpers.form.getValues('itemType')),
    isOneTime: formHelpers.isOneTime,
    originalEndDate,
    reminderTimes,
    selectedGoalIds,
    initialGoalIds,
    initialTagIds,
    isSlipAlertDirty: () => Boolean(formHelpers.form.formState.dirtyFields.slipAlertEnabled),
    buildUpdateRequest: buildUpdateHabitRequest,
    onHabitChanged: () => {
      setPendingChecklistItem('')
      setEmojiFailure(null)
      formHelpers.clearBackendErrors()
    },
    resetModeDrafts: formHelpers.resetModeDrafts,
    resetForm: (values) => formHelpers.form.reset(values),
    resetSlipAlertField: (defaultValue) => formHelpers.form.resetField('slipAlertEnabled', { defaultValue }),
    applyMode: (mode) => { applyHabitFormMode(mode, formHelpers); setStoredForm(formHelpers.form.getValues() as HabitFormData) },
    setOriginalEndDate,
    setReminderTimes,
    setSelectedGoalIds,
    setInitialTagIds,
    setInitialGoalIds,
    setInitialReminderTimes,
    triggerValidation: () => formHelpers.form.trigger(undefined, { shouldFocus: true }),
    openInvalidText: formHelpers.openInvalidText,
    validateAll: formHelpers.validateAll,
    getRawValues: () => formHelpers.form.getValues(),
    prepareParent: parent.prepare,
    onReminderEnabled: requestReminderPermission,
    setSaveError,
  })

  async function verifyUncertainSave(isCurrent: () => boolean) {
    if (!uncertain) return { parentId: parent.baseline }
    const readback = await refetchDetail()
    if (!isCurrent() || !readback.isSuccess || readback.data.parentId === undefined) return null
    setUncertain(false)
    return { parentId: readback.data.parentId }
  }

  async function submitSave(startRequest: () => void, completion?: GuidedHabitCompletion): Promise<SubmitOutcome> {
    if (!habit) return 'stay'
    const generation = getAccountGeneration()
    const isCurrent = () => mountedRef.current && getAccountGeneration() === generation
    const verified = await verifyUncertainSave(isCurrent)
    if (!verified) return 'stay'
    const request = await prepareSave(verified.parentId)
    if (!request || !isCurrent()) return 'stay'
    suggestionRevision.advance()
    startRequest()
    setSaveError(null)
    try {
      await updateHabit.mutateAsync({ habitId: habit.id, data: request })
      if (!isCurrent()) return 'stay'
      draft.forget()
      setUncertain(false)
      captureGuidedFlowCompleted('habit_edit', completion?.stepCount ?? 1, completion?.usedAiRead ?? false)
      setSaved(true)
      return 'leave'
    } catch (error: unknown) {
      if (!isCurrent()) return 'stay'
      if (formHelpers.reportBackendErrors(error)) return 'stay'
      if (isSignedOutFailure(error)) { setSaveError(null); return 'stay' }
      const status = extractBackendStatus(error)
      const unknownOutcome = status === undefined || status >= 500 || status === 408
      setUncertain((previous) => previous || unknownOutcome)
      setSaveError(unknownOutcome ? t('habits.form.saveUncertain') : getFriendlyErrorMessage(error, translate, 'errors.updateHabit', 'habit'))
      if (unknownOutcome) await refetchDetail()
      return 'stay'
    }
  }

  const handleSuggestEmoji = useCallback(async () => {
    if (isSubmitting()) return null
    const currentTitle = coalesceFormText(formHelpers.form.getValues('title'))
    const title = currentTitle.trim()
    if (!title) return EMPTY_HABIT_FORM_PROPOSAL
    suggestionRequests.updateContext(sessionHabitId, currentTitle)
    const request = suggestionRequests.begin()
    if (!request) return null
    const requestRevision = suggestionRevision.advance()
    setIsEmojiSuggesting(true)
    setEmojiFailure(null)
    const isCurrent = () => suggestionRevision.isCurrent(requestRevision) && suggestionRequests.isCurrent(
      request, coalesceFormText(formHelpers.form.getValues('title')),
    )
    try {
      const response = await suggestion.mutateAsync({ title, language: locale, plan: 'schedule-only' })
      if (!isCurrent()) return null
      const patch = buildHabitFormPatchFromSuggestion(response)
      const appliedEmoji = applyHabitEmojiSuggestion(phraseOwnershipRef.current.chose?.emoji ? null : patch.emoji, formHelpers.form.getValues('emoji'), (emoji) => {
        formHelpers.form.setValue('emoji', emoji, { shouldDirty: true })
      })
      if (appliedEmoji) showSuccess(t('habits.form.aiSuggestApplied'))
      else showInfo(t('habits.form.aiSuggestEmpty'))
      return { ...EMPTY_HABIT_FORM_PROPOSAL, setup: appliedEmoji }
    } catch (error: unknown) {
      if (!isCurrent()) return null
      const atLimit = extractBackendErrorCode(error) === 'PAY_GATE'
      const message = atLimit ? allowanceText('habits.form.aiSuggestLimitReached') : t('habits.form.aiSuggestError')
      setEmojiFailure({ title: currentTitle, message, atLimit, habitId: sessionHabitId })
      showError(message)
      return EMPTY_HABIT_FORM_PROPOSAL
    } finally {
      suggestionRequests.finish()
      setIsEmojiSuggesting(false)
    }
  }, [allowanceText, isSubmitting, formHelpers, locale, sessionHabitId, showError, showInfo, showSuccess, suggestion, suggestionRequests, suggestionRevision, t])

  const handleSuggest = useCallback(async () => {
    if (isSubmitting()) return null
    const currentTitle = coalesceFormText(formHelpers.form.getValues('title'))
    const title = currentTitle.trim()
    if (title.length === 0) return EMPTY_HABIT_FORM_PROPOSAL
    suggestionRequests.updateContext(sessionHabitId, currentTitle)
    const request = suggestionRequests.begin()
    if (!request) return null
    const requestRevision = suggestionRevision.advance()
    const isCurrent = () => suggestionRevision.isCurrent(requestRevision) && suggestionRequests.isCurrent(request, coalesceFormText(formHelpers.form.getValues('title')))
    const application = createHabitSetupApplication({
      isCurrent, schedule: formHelpers, getOwnership: () => phraseOwnershipRef.current, translate: (key) => t(key), showError, showSuccess, showInfo,
    })
    try {
      return application.finish(await suggestion.mutateAsync({ title, language: locale, onSchedule: application.applySchedule }))
    } catch (error: unknown) {
      if (!isCurrent()) return null
      showError(
        extractBackendErrorCode(error) === 'PAY_GATE'
          ? allowanceText('habits.form.aiSuggestLimitReached')
          : t('habits.form.aiSuggestError'),
      )
      return EMPTY_HABIT_FORM_PROPOSAL
    } finally {
      suggestionRequests.finish()
    }
  }, [allowanceText, isSubmitting, formHelpers, locale, sessionHabitId, showError, showInfo, showSuccess, suggestion, suggestionRequests, suggestionRevision, t])

  const fieldProps: GuidedHabitFields = {
    pendingChecklistItem,
    onPendingChecklistItemChange: setPendingChecklistItem,
    habitId: sessionHabitId ?? undefined,
    tags: trackedTags,
    selectedGoalIds,
    atGoalLimit,
    onToggleGoal: toggleGoal,
    onGoalCreated: selectCreatedGoal,
    reminderTimes,
    onReminderTimesChange: setReminderTimes,
    onSlipAlertEnabledChange: handleSlipAlertEnabledChange,
    onSuggestionContextChange: suggestionRevision.advance,
    onSuggestSetup: habit?.parentId ? undefined : handleSuggest,
    onSuggestEmoji: handleSuggestEmoji,
    onPhraseOwnershipChange: handlePhraseOwnershipChange,
    onUpgrade: navigateToUpgrade,
    isEmojiSuggesting,
    emojiSuggestionError: emojiFailure?.habitId === sessionHabitId && emojiFailure.title === watchedTitle && !emojiFailure.atLimit ? emojiFailure.message : undefined,
    emojiSuggestionLimitReached: emojiFailure?.habitId === sessionHabitId && emojiFailure.title === watchedTitle && emojiFailure.atLimit,
    isSuggesting: suggestion.isPending,
    lockedGeneral: parent.lockedGeneral,
    parentField: <EditorParentField parent={{ ...parent, select: (id) => { if (!isSubmitting()) parent.select(id) } }} disabled={saving || details.blocked} onRetryDetail={() => void retryDetail()} />,
    defaultExpanded: true,
    startDate: habit && getHabitDisplayStartDate(habit),
  }

  function renderGuidedEdit() {
    const title = t(formHelpers.isOneTime ? 'habits.editTask' : 'habits.editHabit')
    return (
      <FlowScreen label={title} onDismiss={() => { if (!isSubmitting()) dismissGuard.requestDismiss() }}>
        <GuidedHabitFlow
          mode="edit"
          startStep={startStep}
          formHelpers={formHelpers}
          fields={{ ...fieldProps, parentValue: parent.selected ? parent.value : undefined, linkedGoals: habitDetail?.linkedGoals ?? habit?.linkedGoals }}
          lockedGeneral={parent.lockedGeneral}
          fromConversation={Boolean(initialSuggestion)}
          pending={saving}
          detailsLoading={details.loading}
          detailsError={detailsFailure}
          saveError={saveError}
          notice={isOnline ? (draft.restored ? <DraftBackLine onDiscard={() => { draft.discard(); onDraftDiscarded() }} /> : null) : <div role="status"><OfflineRefusal icon="edit" title={t('offline.edit.title')} reason={t('offline.edit.reason')} /></div>}
          createLabel={t('common.save')}
          onSubmit={(completion) => { if (habit && isOnline && !details.blocked) void runSubmission((startRequest) => submitSave(startRequest, completion)) }}
          onClose={() => { if (!isSubmitting()) dismissGuard.requestDismiss() }}
        />
      </FlowScreen>
    )
  }

  function renderEditSheet() {
    if (!open || saved) return null
    return renderGuidedEdit()
  }

  return (
    <>
      {renderEditSheet()}
      {saved && habit ? (
        <SavedHabitResult
          habitId={habit.id}
          onLeave={() => { setSaved(false); releaseSubmission(); onOpenChange(false); void onSaved?.() }}
        />
      ) : null}
      <DiscardChangesSheet
        open={dismissGuard.showDiscardDialog}
        message={uncertain ? t('habits.form.saveUncertain') : undefined}
        onKeepEditing={() => { pendingNavigation.current = null; dismissGuard.cancelDismiss() }}
        onDiscard={dismissGuard.confirmDismiss}
      />
    </>
  )
}
