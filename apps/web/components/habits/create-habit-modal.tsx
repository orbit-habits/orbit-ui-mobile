'use client'

import { isSignedOutFailure } from '@/lib/client-action'
import { useAiAllowanceCopy } from '@/hooks/use-ai-allowance-copy'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { GuidedHabitFlow, type GuidedHabitCompletion, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { HabitResultDialog } from '@/components/habits/guided/habit-result-dialog'
import { HabitFlowWaiting } from '@/components/habits/guided/habit-flow-waiting'

import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { completeHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { HabitCreateFrame } from './habit-create-frame'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'

import { SubHabitEditor, type SubHabitEntry } from './create-habit-modal/sub-habit-editor'
import { useReminderPermission } from '@/hooks/use-reminder-permission'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useProfile } from '@/hooks/use-profile'
import { useAppToast } from '@/hooks/use-app-toast'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useCreateSubHabit } from '@/hooks/use-create-sub-habit'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'
import { useOffline } from '@/hooks/use-offline'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import { useAccountGeneration, useResetOnAccountChange } from '@/hooks/use-session-reset'
import { useAccountId } from '@/lib/account-scope'
import {
  forgetStoredHabitCreationDraft,
  readStoredHabitCreationDraft,
  writeStoredHabitCreationDraft,
} from '@/lib/creation-draft-storage'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useHeldAccountId } from '@/stores/auth-store'
import {
  applyCreateHabitOpenReset,
  applyHabitFormMode,
  applyHabitEmojiSuggestion,
  buildHabitFormPatchFromSuggestion,
  EMPTY_HABIT_FORM_PROPOSAL,
  coalesceFormText,
  createHabitFormSuggestionRevision,
  extractBackendErrorCode,
  filledSubHabitTitles,
  getAccountDay,
  getHabitPhraseTitle,
  reportCreateHabitModalFailure,
  buildHabitCreationDraft,
  hasHabitCreationDraftContent,
  resolveAutoManagedReminderEnabled,
  resolveHabitFormMode,
  resolveSupportedLocale,
  toggleSelectedId,
  createHabitSetupApplication,
  buildSubHabitRequest,
  buildCreateHabitRequest,
  createRepeatKey,
  extractBackendStatus,
  isUnknownOutcome,
} from '@orbit/shared/utils'
import type {
  GuidedHabitFlowInitialDraftState,
  HabitCreationDraft,
  HabitPhraseFormOwnership,
} from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import type { HabitSuggestionDraft } from '@orbit/shared/types'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import {
  MAX_ACTIVE_HABITS,
  MAX_GOALS_PER_HABIT,
  habitFormSchema,
} from '@orbit/shared/validation'
import { createSuggestionRequestCoordinator, createUseHabitCreationDraftSave, createUseMountedAfterFrame, EMPTY_HABIT_CREATION_FLOW_STATE, type SubmitOutcome } from '@orbit/shared/hooks'

const useMountedAfterFrame = createUseMountedAfterFrame({ useState, useEffect, requestFrame: (callback) => requestAnimationFrame(callback) })
const useHabitCreationDraftSave = createUseHabitCreationDraftSave({ useRef, useEffect, useCallback, useMemo })

function invalidTextError(formHelpers: Pick<ReturnType<typeof useHabitForm>, 'openInvalidText' | 'validateAll'>): string | null {
  return formHelpers.openInvalidText() ? null : formHelpers.validateAll()
}

function CreateBoundaryNotice({ boundary, onUpgrade }: Readonly<{ boundary: 'habit' | 'pro' | null; onUpgrade: () => void }>) {
  const t = useTranslations()
  if (!boundary) return null
  if (boundary === 'pro') return <CapacityNotice
    message={t('habits.form.proRequired')}
    action={<ActionRow><PillButton size="sm" variant="ghost" onClick={onUpgrade}>{t('common.upgrade')}</PillButton></ActionRow>}
  />
  return (
    <CapacityNotice
      message={t('habits.form.capacityTitle')}
      body={t('habits.form.capacityBody', { limit: MAX_ACTIVE_HABITS })}
    />
  )
}

function createSubHabitEntry(value = ''): SubHabitEntry {
  return { id: crypto.randomUUID(), value }
}

interface CreateHabitSnapshot {
  tagIds: string
  goalIds: string
  subHabits: string
  reminderTimes: string
}

function hasCreateHabitChanges(
  saved: boolean,
  formDirty: boolean,
  selectedTagIds: readonly string[],
  selectedGoalIds: readonly string[],
  subHabits: readonly SubHabitEntry[],
  reminderTimes: readonly number[],
  snapshot: CreateHabitSnapshot,
): boolean {
  if (saved) return false
  const tagIds = JSON.stringify([...selectedTagIds].sort((left, right) => left.localeCompare(right)))
  const goalIds = JSON.stringify([...selectedGoalIds].sort((left, right) => left.localeCompare(right)))
  const subHabitValues = JSON.stringify(subHabits.map((entry) => entry.value))
  return formDirty || tagIds !== snapshot.tagIds || goalIds !== snapshot.goalIds ||
    subHabitValues !== snapshot.subHabits || JSON.stringify(reminderTimes) !== snapshot.reminderTimes
}

interface CreateHabitModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  presentation?: 'sheet' | 'screen'
  deferFields?: boolean
  fromConversation?: boolean
  onCreated?: () => void
  onHabitMade?: (habitId: string) => void
  initialSuggestion?: HabitSuggestionDraft
  initialTitle?: string
  initialDate?: string | null
  parentHabit?: NormalizedHabit | null
}

// react-doctor-disable-next-line no-giant-component -- create and sub-habit modal coordinates the guided form, tag, goal, sub-habit, reminder, AI-suggest, and dismiss-guard state as one flow https://github.com/orbit-habits/orbit-ui-mobile/issues/243
export function CreateHabitModal({
  open,
  onOpenChange,
  onCreated,
  onHabitMade,
  initialDate,
  initialTitle = '',
  initialSuggestion,
  presentation = 'sheet',
  deferFields = false,
  fromConversation = false,
  parentHabit,
}: Readonly<CreateHabitModalProps>) {
  const accountGeneration = useAccountGeneration()
  const scopedAccountId = useAccountId()
  const heldAccountId = useHeldAccountId()
  const accountId = scopedAccountId ?? heldAccountId
  const [openedAccountGeneration, setOpenedAccountGeneration] = useState(accountGeneration)
  const [previousOpen, setPreviousOpen] = useState(open)
  const [flowRun, setFlowRun] = useState(0)
  const [draftSession, setDraftSession] = useState(0)
  const [restoredFlowState, setRestoredFlowState] = useState<GuidedHabitFlowInitialDraftState | undefined>(undefined)
  if (previousOpen !== open) {
    setPreviousOpen(open)
    setFlowRun(0)
    setOpenedAccountGeneration(accountGeneration)
  }
  const t = useTranslations()
  const allowanceText = useAiAllowanceCopy()
  const translate = allowanceText
  const locale = useLocale()
  const createHabit = useCreateHabit()
  const createSubHabit = useCreateSubHabit()
  const suggestion = useHabitSuggestion()
  const [isEmojiSuggesting, setIsEmojiSuggesting] = useState(false)
  const [createBoundary, setCreateBoundary] = useState<'habit' | 'pro' | null>(null)
  const [emojiFailure, setEmojiFailure] = useState<{ title: string; message: string; atLimit: boolean } | null>(null)
  const { isOnline } = useOffline()
  const { showError, showSuccess, showInfo } = useAppToast()
  const isSubHabitMode = !!parentHabit
  const [savedHabitId, setSavedHabitId] = useState<string | null>(null)
  const fieldsMounted = useMountedAfterFrame(deferFields)
  const [saveError, setSaveError] = useState<string | null>(null)
  const activeView = useUIStore((s) => s.activeView)

  const { requestPermission: requestReminderPermission } = useReminderPermission(false, () => {})
  const [pendingChecklistItem, setPendingChecklistItem] = useState('')
  const { profile } = useProfile()
  const today = getAccountDay(new Date(), profile?.timeZone)
  const formHelpers = useHabitForm({
    initialData: {
      dueDate: initialDate ?? '',
    },
    weekStartDay: profile?.weekStartDay,
  })

  const hasOwnContent = fromConversation || Boolean(parentHabit) || Boolean(initialDate) ||
    (flowRun === 0 && (Boolean(initialSuggestion) || initialTitle.trim().length > 0))
  const usesDraft = !hasOwnContent

  const tags = useTagSelection()
  const [selectedGoalIds, setSelectedGoalIds] = useState<string[]>([])
  const [subHabits, setSubHabits] = useState<SubHabitEntry[]>([])
  const subHabitsRef = useRef<SubHabitEntry[]>([])
  const replaceSubHabits = useCallback((nextSubHabits: SubHabitEntry[]) => {
    subHabitsRef.current = nextSubHabits
    setSubHabits(nextSubHabits)
  }, [])
  const [reminderTimes, setReminderTimes] = useState<number[]>([0, 15])
  const phraseOwnershipRef = useRef<HabitPhraseFormOwnership>({ cadence: false, dueTime: false })

  useLayoutEffect(() => {
    if (open) phraseOwnershipRef.current = { cadence: false, dueTime: false }
  }, [open])
  const [reminderWasManuallyToggled, setReminderWasManuallyToggled] = useState(false)
  const draftSave = useHabitCreationDraftSave({
    open, usesDraft, accountId, saved: savedHabitId !== null, baselineDueDate: initialDate ?? '', form: formHelpers.form, readSubHabits: () => subHabitsRef.current,
    tags, selectedGoalIds, reminderTimes, pendingChecklistItem, reminderWasManuallyToggled, phraseOwnership: phraseOwnershipRef,
    write: writeStoredHabitCreationDraft,
  })
  const [expandAdvancedSignal, setExpandAdvancedSignal] = useState(0)
  const resolveSubHabitProposalRef = useRef<() => void>(() => {})
  const [initialSnapshot, setInitialSnapshot] = useState({
    tagIds: '[]',
    goalIds: '[]',
    subHabits: '[]',
    reminderTimes: '[0,15]',
  })

  const watchedTitle = coalesceFormText(formHelpers.form.watch('title'))
  const watchedDueTime = formHelpers.form.watch('dueTime') ?? ''
  const watchedReminderEnabled = formHelpers.form.watch('reminderEnabled') ?? false
  const watchedScheduledReminders = formHelpers.form.watch('scheduledReminders') ?? []
  const currentDraftHasContent = usesDraft && restoredFlowState !== undefined && hasHabitCreationDraftContent(buildHabitCreationDraft({
    values: formHelpers.form.getValues(), subHabits, tags, selectedGoalIds, reminderTimes, pendingChecklistItem, flow: restoredFlowState,
  }), initialDate ?? '')

  const atGoalLimit = selectedGoalIds.length >= MAX_GOALS_PER_HABIT
  const isDirty = hasCreateHabitChanges(
    savedHabitId !== null,
    formHelpers.form.formState.isDirty || currentDraftHasContent || pendingChecklistItem.length > 0 || Boolean(tags.newTagName),
    tags.selectedTagIds,
    selectedGoalIds,
    subHabits,
    reminderTimes,
    initialSnapshot,
  )
  const { closeSheet } = useSheetHost()
  const [leaveAction, setLeaveAction] = useState<(() => void) | null>(null)
  const router = useRouter()
  const pendingNavigation = useRef<(() => void) | null>(null)
  useEffect(() => { if (leaveAction) completeHabitCreateNavigation(leaveAction) }, [leaveAction])
  const { waiting: submissionWaiting, isRunning: isSubmitting, run: runSubmission, release: releaseSubmission } = useSubmitHold()
  const [createKeys] = useState(() => createRepeatKey(() => crypto.randomUUID()))
  const finishClose = useCallback((action: () => void) => {
    if (presentation === 'screen') setLeaveAction(() => action)
    else closeSheet(() => { releaseSubmission(); action() })
  }, [closeSheet, presentation, releaseSubmission])
  const leaveSaved = () => { setSavedHabitId(null); onOpenChange(false); onCreated?.() }
  const dismissGuard = useDismissGuard({
    isDirty,
    onDismiss: () => {
      draftSave.stop()
      if (usesDraft) forgetStoredHabitCreationDraft(accountId)
      finishClose(savedHabitId ? leaveSaved : pendingNavigation.current ?? (() => onOpenChange(false)))
    },
  })
  const requestClose = () => { if (!isSubmitting()) dismissGuard.requestDismiss() }
  const navigateToUpgrade = useCallback(() => {
    pendingNavigation.current = () => {
      if (presentation === 'sheet') onOpenChange(false)
      router.push('/upgrade')
    }
    dismissGuard.requestDismiss()
  }, [dismissGuard, onOpenChange, presentation, router])
  const [suggestionRevision] = useState(createHabitFormSuggestionRevision)
  const [suggestionRequests] = useState(createSuggestionRequestCoordinator)
  const suggestionSessionId = open ? (parentHabit?.id ?? 'root') : null
  useLayoutEffect(() => {
    suggestionRevision.advance()
  }, [suggestionRevision, suggestionSessionId])
  useEffect(() => {
    suggestionRequests.updateContext(suggestionSessionId, watchedTitle)
  }, [suggestionRequests, suggestionSessionId, watchedTitle])
  useEffect(
    () => () => suggestionRequests.updateContext(null, ''),
    [suggestionRequests],
  )

  const toggleGoal = useCallback((goalId: string) => {
    setSelectedGoalIds((prev) => toggleSelectedId(prev, goalId))
  }, [])

  useResetOnAccountChange(() => {
    draftSave.stop()
    onOpenChange(false)
  })

  const restoreStoredDraft = useCallback((stored: HabitCreationDraft, formHelpers: ReturnType<typeof useHabitForm>, tags: ReturnType<typeof useTagSelection>) => {
    applyHabitFormMode(resolveHabitFormMode({ ...stored.formValues, frequencyUnit: stored.formValues.frequencyUnit ?? null }), formHelpers)
    formHelpers.form.reset(stored.formValues, { keepDefaultValues: true })
    setPendingChecklistItem(stored.pendingChecklistItem)
    tags.resetTags(stored.selectedTagIds)
    if (stored.newTagName) tags.setNewTagName(stored.newTagName)
    setSelectedGoalIds(stored.selectedGoalIds)
    replaceSubHabits(stored.subHabits.map((value) => createSubHabitEntry(value)))
    setReminderTimes(stored.reminderTimes)
    setReminderWasManuallyToggled(stored.reminderWasManuallyToggled === true)
    phraseOwnershipRef.current = stored.phraseOwnership ?? { cadence: false, dueTime: false }
    draftSave.setFlowState({ answers: stored.answers, deliberateType: stored.deliberateType ?? null })
    setRestoredFlowState({
      answers: stored.answers,
      deliberateType: stored.deliberateType ?? null,
      phraseOwnership: stored.phraseOwnership,
    })
    setDraftSession((value) => value + 1)
    setInitialSnapshot({
      tagIds: '[]',
      goalIds: '[]',
      subHabits: '[]',
      reminderTimes: '[0,15]',
    })
  }, [draftSave, replaceSubHabits])

  const resetOnOpenRef = useRef({ initialDate, initialTitle, initialSuggestion, parentHabit, activeView, formHelpers, tags, usesDraft, accountId, today })
  useEffect(() => {
    resetOnOpenRef.current = { initialDate, initialTitle, initialSuggestion, parentHabit, activeView, formHelpers, tags, usesDraft, accountId, today }
  })

  useEffect(() => {
    draftSave.stop()
    if (!open) return
    let cancelled = false

    void Promise.resolve().then(() => {
      if (cancelled) return
      draftSave.stop()
      const { usesDraft, accountId, today, ...opening } = resetOnOpenRef.current
      setInitialSnapshot(applyCreateHabitOpenReset({
        flowRun,
        ...opening,
        resetModalState: () => {
          setPendingChecklistItem('')
          setEmojiFailure(null)
          setCreateBoundary(null)
          setSaveError(null)
          setReminderWasManuallyToggled(false)
          setExpandAdvancedSignal(0)
        },
        setSelectedGoalIds,
        replaceSubHabits: () => replaceSubHabits([]),
        setReminderTimes,
        setReminderWasManuallyToggled,
      }))
      draftSave.setFlowState(EMPTY_HABIT_CREATION_FLOW_STATE)
      setRestoredFlowState(undefined)

      const stored = usesDraft ? readStoredHabitCreationDraft(accountId, today) : null
      if (stored) restoreStoredDraft(stored, opening.formHelpers, opening.tags)
      draftSave.saveFor(usesDraft ? accountId : null)
    })
    return () => { cancelled = true }
    // react-doctor-disable-next-line exhaustive-deps -- reset-on-open must run once per open transition or account resolution, never re-fire on formHelpers/tags/parentHabit reference churn while already open; latest values are read from resetOnOpenRef, updated every render https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  }, [open, draftSave, replaceSubHabits, restoreStoredDraft, flowRun, accountId])

  useEffect(() => {
    if (!open) return
    const nextReminderEnabled = resolveAutoManagedReminderEnabled({
      dueTime: watchedDueTime,
      scheduledReminderCount: watchedScheduledReminders.length,
      reminderEnabled: watchedReminderEnabled,
      reminderWasManuallyToggled,
    })
    if (nextReminderEnabled !== null && nextReminderEnabled !== watchedReminderEnabled) {
      formHelpers.form.setValue('reminderEnabled', nextReminderEnabled, { shouldDirty: true })
    }
  }, [formHelpers.form, open, reminderWasManuallyToggled, watchedDueTime, watchedReminderEnabled, watchedScheduledReminders.length])

  const handleReminderEnabledChange = useCallback((nextEnabled: boolean) => {
    setReminderWasManuallyToggled(true)
    formHelpers.form.setValue('reminderEnabled', nextEnabled, { shouldDirty: true })
  }, [formHelpers.form])

  const reportCreateFailure = useCallback((error: unknown) => {
    // WHY: a create with no answer may have saved, so the person sees that the result is unknown, and the next press with the same answers sends the same key, https://github.com/orbit-habits/orbit-tickets/issues/3167
    if (isUnknownOutcome(extractBackendStatus(error))) {
      setSaveError(t('habits.form.saveUncertain'))
      return
    }
    reportCreateHabitModalFailure({
      error,
      isSubHabitMode,
      translate,
      reportBackendErrors: formHelpers.reportBackendErrors,
      setCreateBoundary,
      setSaveError,
    })
  }, [formHelpers, isSubHabitMode, t, translate])

  const clearSavedDraft = useCallback(() => {
    draftSave.stop()
    if (usesDraft) forgetStoredHabitCreationDraft(accountId)
  }, [accountId, draftSave, usesDraft])

  const submitCreate = useCallback(
    async (startRequest: () => void, completion?: GuidedHabitCompletion): Promise<SubmitOutcome> => {
      if (savedHabitId) return 'stay'
      const submittingAccount = getAccountGeneration()

      const subHabitValues = filledSubHabitTitles(subHabits.map((entry) => entry.value))
      if (!await formHelpers.form.trigger(undefined, { shouldFocus: true })) {
        setSaveError(invalidTextError(formHelpers))
        return 'stay'
      }
      const error = formHelpers.validateAll({
        reminderTimes,
        selectedGoalIds,
        selectedTagIds: tags.selectedTagIds,
        subHabits: subHabitValues,
      })

      if (error) {
        setSaveError(error)
        return 'stay'
      }

      setSaveError(null)
      if (!isOnline) return 'stay'
      const data = habitFormSchema.parse(formHelpers.form.getValues())
      if (data.reminderEnabled) requestReminderPermission()

      startRequest()
      try {
        const title = data.isGeneral
          ? data.title.trim()
          : getHabitPhraseTitle(data.title, resolveSupportedLocale(locale), phraseOwnershipRef.current)
        if (isSubHabitMode) {
          const subRequest = buildSubHabitRequest({ ...data, title }, reminderTimes, tags.selectedTagIds)
          await createSubHabit.mutateAsync({ parentId: parentHabit.id, data: subRequest, idempotencyKey: createKeys.keyFor({ parentId: parentHabit.id, subRequest }) })
          createKeys.forget()
        } else {
          const request = buildCreateHabitRequest({ ...data, title }, reminderTimes, tags.selectedTagIds, selectedGoalIds, subHabitValues)
          const created = await createHabit.mutateAsync({ request, idempotencyKey: createKeys.keyFor(request) })
          createKeys.forget()
          if (getAccountGeneration() === submittingAccount) {
            clearSavedDraft()
            captureGuidedFlowCompleted('habit_create', completion?.stepCount ?? 0, completion?.usedAiRead ?? false)
            setSavedHabitId(created.id)
            onHabitMade?.(created.id)
            return 'stay'
          }
        }
        if (getAccountGeneration() !== submittingAccount) return 'stay'
        finishClose(() => {
          if (getAccountGeneration() === submittingAccount) { onOpenChange(false); onCreated?.() }
        })
        return 'leave'
      } catch (error: unknown) {
        if (getAccountGeneration() === submittingAccount && !isSignedOutFailure(error)) reportCreateFailure(error)
        return 'stay'
      }
    },
    [createKeys, clearSavedDraft, savedHabitId, reportCreateFailure, requestReminderPermission, finishClose, createHabit, createSubHabit, formHelpers, isOnline, isSubHabitMode, locale, onCreated, onHabitMade, onOpenChange, parentHabit, reminderTimes, selectedGoalIds, subHabits, tags],
  )

  const handleSuggestEmoji = useCallback(async () => {
    const currentTitle = coalesceFormText(formHelpers.form.getValues('title'))
    const title = currentTitle.trim()
    if (!title) return EMPTY_HABIT_FORM_PROPOSAL
    suggestionRequests.updateContext(suggestionSessionId, currentTitle)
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
      setEmojiFailure({ title: currentTitle, message, atLimit })
      showError(message)
      return EMPTY_HABIT_FORM_PROPOSAL
    } finally {
      suggestionRequests.finish()
      setIsEmojiSuggesting(false)
    }
  }, [allowanceText, formHelpers, locale, suggestionSessionId, showError, showInfo, showSuccess, suggestion, suggestionRequests, suggestionRevision, t])

  const handleSuggest = useCallback(
    async () => {
      const currentTitle = coalesceFormText(formHelpers.form.getValues('title'))
      const title = currentTitle.trim()
      if (title.length === 0) return EMPTY_HABIT_FORM_PROPOSAL
      suggestionRequests.updateContext(suggestionSessionId, currentTitle)
      const request = suggestionRequests.begin()
      if (!request) return null
      const requestRevision = suggestionRevision.advance()
      const isCurrent = () => suggestionRevision.isCurrent(requestRevision) && suggestionRequests.isCurrent(request, coalesceFormText(formHelpers.form.getValues('title')))
      const application = createHabitSetupApplication({
        isCurrent, schedule: formHelpers, getOwnership: () => phraseOwnershipRef.current, translate: (key) => t(key), showError, showSuccess, showInfo,
        subHabits: { read: () => subHabitsRef.current, replace: replaceSubHabits, create: createSubHabitEntry },
        showLists: () => setExpandAdvancedSignal((value) => value + 1),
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
    },
    [allowanceText, formHelpers, locale, replaceSubHabits, showError, showInfo, showSuccess, suggestion, suggestionRequests, suggestionRevision, suggestionSessionId, t],
  )


  const isPending = submissionWaiting

  const updateSubHabitValue = useCallback((id: string, value: string) => {
    resolveSubHabitProposalRef.current()
    replaceSubHabits(subHabitsRef.current.map((subHabit) => subHabit.id === id ? { ...subHabit, value } : subHabit))
  }, [replaceSubHabits])

  const removeSubHabit = useCallback((id: string) => {
    resolveSubHabitProposalRef.current()
    replaceSubHabits(subHabitsRef.current.filter((subHabit) => subHabit.id !== id))
  }, [replaceSubHabits])

  const addSubHabit = useCallback(() => {
    resolveSubHabitProposalRef.current()
    replaceSubHabits([...subHabitsRef.current, createSubHabitEntry()])
  }, [replaceSubHabits])
  const handleResolveSubHabitProposalReady = useCallback((resolve: () => void) => {
    resolveSubHabitProposalRef.current = resolve
  }, [])

  const fieldProps: GuidedHabitFields = {
    pendingChecklistItem,
    onPendingChecklistItemChange: setPendingChecklistItem,
    tags,
    selectedGoalIds,
    atGoalLimit,
    onToggleGoal: toggleGoal,
    reminderTimes,
    onReminderTimesChange: setReminderTimes,
    onResolveSubHabitProposalReady: handleResolveSubHabitProposalReady,
    onReminderEnabledChange: handleReminderEnabledChange,
    onSuggestionContextChange: suggestionRevision.advance,
    onPhraseOwnershipChange: draftSave.onPhraseOwnershipChange,
    onUpgrade: navigateToUpgrade,
    expandAdvancedSignal,
    onSuggestSetup: isSubHabitMode ? undefined : handleSuggest,
    onSuggestEmoji: handleSuggestEmoji,
    isEmojiSuggesting,
    emojiSuggestionError: emojiFailure?.title === watchedTitle && !emojiFailure.atLimit ? emojiFailure.message : undefined,
    emojiSuggestionLimitReached: emojiFailure?.title === watchedTitle && emojiFailure.atLimit,
    isSuggesting: suggestion.isPending,
    readPhraseLocally: true,
    lockedGeneral: parentHabit?.isGeneral ?? null,
    children: isSubHabitMode ? undefined : (proposedItemCount: number) => (
      <SubHabitEditor
        task={formHelpers.form.watch('itemType') === 'task'}
        subHabits={subHabits}
        proposedItemCount={proposedItemCount}
        onUpdateSubHabit={updateSubHabitValue}
        onRemoveSubHabit={removeSubHabit}
        onAddSubHabit={addSubHabit}
      />
    ),
  }

  function renderBody() {
    return fieldsMounted ? renderGuidedFlow() : <HabitFlowWaiting onClose={requestClose} />
  }

  function renderGuidedFlow() {
    const task = formHelpers.form.watch('itemType') === 'task'
    const createLabel = isSubHabitMode ? t('common.create') : t(task ? 'habits.createTask' : 'habits.createHabit')
    return (
      <GuidedHabitFlow
        key={`${flowRun}-${draftSession}`}
        initialDraftState={restoredFlowState}
        onFlowStateChange={draftSave.onFlowStateChange}
        formHelpers={formHelpers}
        fields={{ ...fieldProps, subHabitTitles: subHabits.map((entry) => entry.value), linkedGoals: parentHabit?.linkedGoals }}
        lockedGeneral={parentHabit?.isGeneral ?? null}
        fromConversation={fromConversation}
        pending={isPending || savedHabitId !== null}
        saveError={saveError}
        notice={<>
          {isOnline ? null : <div role="status"><OfflineRefusal icon="create" title={t('offline.create.title')} reason={t('offline.create.reason')} /></div>}
          <CreateBoundaryNotice boundary={createBoundary} onUpgrade={navigateToUpgrade} />
        </>}
        createLabel={createLabel}
        onSubmit={(completion) => void runSubmission((startRequest) => submitCreate(startRequest, completion))}
        onClose={requestClose}
      />
    )
  }

  function renderCreateSheet() {
    if (!open || openedAccountGeneration !== accountGeneration) return null
    return (
      <HabitCreateFrame
        presentation={presentation}
        leaving={leaveAction !== null}
        onReturn={() => onOpenChange(false)}
        onNavigate={(action) => {
          if (isSubmitting()) return
          pendingNavigation.current = action
          dismissGuard.requestDismiss()
        }}
        onClose={dismissGuard.canDismiss ? () => onOpenChange(false) : undefined}
        onAttemptDismiss={requestClose}
        title={isSubHabitMode ? t('habits.createSubHabit') : t(formHelpers.form.watch('itemType') === 'task' ? 'habits.form.newTask' : 'habits.form.newHabit')}
      >
        {renderBody()}
      </HabitCreateFrame>
    )
  }

  return (
    <>
      {renderCreateSheet()}
      {savedHabitId ? (
        <HabitResultDialog
          habitId={savedHabitId}
          change="created"
          onClose={() => { setSavedHabitId(null); finishClose(leaveSaved) }}
          onOpenDestination={(path) => {
            setSavedHabitId(null)
            finishClose(() => {
              onCreated?.()
              if (presentation === 'screen') router.replace(path)
              else { onOpenChange(false); router.push(path) }
            })
          }}
          onCreateAnother={() => {
            phraseOwnershipRef.current = { cadence: false, dueTime: false }
            setSavedHabitId(null)
            setSaveError(null)
            setRestoredFlowState(undefined)
            setFlowRun((run) => run + 1)
          }}
        />
      ) : null}
      <DiscardChangesSheet
        open={dismissGuard.showDiscardDialog}
        onKeepEditingStart={() => {
          pendingNavigation.current = null
          dismissGuard.beginCancelDismiss()
        }}
        onKeepEditing={() => {
          if (!dismissGuard.isCancelling) pendingNavigation.current = null
          dismissGuard.cancelDismiss()
        }}
        onDiscard={dismissGuard.confirmDismiss}
      />
    </>
  )
}
