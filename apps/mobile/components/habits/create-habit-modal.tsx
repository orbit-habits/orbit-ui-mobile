import { useAiAllowanceCopy } from '@/hooks/use-ai-allowance-copy'
import { type ComponentType, useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Text } from 'react-native'
import { useIsFocused, useRouter } from 'expo-router'
import { useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useSheetHost } from '@/components/ui/sheet'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { HabitCreateFrame } from './habit-create-frame'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { GuidedHabitFlow, type GuidedHabitCompletion, type GuidedHabitFields } from './guided/guided-habit-flow'
import { HabitResultDialog } from './guided/habit-result-dialog'
import { HabitFlowWaiting } from '@/components/habits/guided/habit-flow-waiting'

import { SubHabitEditor, type SubHabitEntry } from './create-habit-modal/sub-habit-editor'
import { useAppToast } from '@/hooks/use-app-toast'
import { useOverlayBack } from '@/hooks/use-overlay-back'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import type { SubmitOutcome } from '@orbit/shared/hooks'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useHabitCreateNavigationGuard } from '@/hooks/use-habit-create-navigation-guard'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useProfile } from '@/hooks/use-profile'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useCreateSubHabit } from '@/hooks/use-create-sub-habit'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'
import { useAccountId } from '@/lib/account-scope'
import {
  forgetStoredHabitCreationDraft,
  hasPreloadedHabitCreationDraft,
  loadStoredHabitCreationDraft,
  readStoredHabitCreationDraftSync,
  writeStoredHabitCreationDraft,
} from '@/lib/creation-draft-storage'
import { useAuthStore } from '@/stores/auth-store'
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
  optimisticHabitResult,
  createHabitSetupApplication,
  buildSubHabitRequest,
  buildCreateHabitRequest,
  createRepeatKey,
  extractBackendStatus,
  isNetworkUnavailableError,
  isUnknownOutcome,
} from '@orbit/shared/utils'
import { randomUUID } from 'expo-crypto'
import type {
  GuidedHabitFlowInitialDraftState,
  HabitCreationDraft,
  HabitPhraseFormOwnership,
  HabitResultItem,
} from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import type { HabitSuggestionDraft } from '@orbit/shared/types'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { MAX_ACTIVE_HABITS, MAX_GOALS_PER_HABIT, habitFormSchema } from '@orbit/shared/validation'
import { createSuggestionRequestCoordinator, createUseHabitCreationDraftSave, createUseMountedAfterFrame, EMPTY_HABIT_CREATION_FLOW_STATE } from '@orbit/shared/hooks'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const useMountedAfterFrame = createUseMountedAfterFrame({ useState, useEffect, requestFrame: (callback) => requestAnimationFrame(callback) })
const useHabitCreationDraftSave = createUseHabitCreationDraftSave({ useRef, useEffect, useCallback, useMemo })

let subHabitCounter = 0
function CreateBoundaryNotice({ boundary, onUpgrade }: Readonly<{ boundary: 'habit' | 'pro' | null; onUpgrade: () => void }>) {
  const { t } = useTranslation()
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

function RecoveryNotice({ message }: Readonly<{ message?: string }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  if (!message) return null
  return <Text style={{ color: tokens.fg2 }}>{message} {t('common.syncOrphanedDetail')}</Text>
}

function createSubHabitEntry(value = ''): SubHabitEntry {
  subHabitCounter += 1
  return { id: `sub-${subHabitCounter}-${Date.now()}`, value }
}

function hasCreateHabitChanges({
  saved,
  formDirty,
  selectedTagIds,
  selectedGoalIds,
  subHabits,
  reminderTimes,
  initialTagIds,
  initialGoalIds,
  initialSubHabits,
  initialReminderTimes,
}: Readonly<{
  saved: boolean
  formDirty: boolean
  selectedTagIds: string[]
  selectedGoalIds: string[]
  subHabits: SubHabitEntry[]
  reminderTimes: number[]
  initialTagIds: string
  initialGoalIds: string
  initialSubHabits: string
  initialReminderTimes: string
}>): boolean {
  if (saved) return false
  const tagSnapshot = JSON.stringify([...selectedTagIds].sort((a, b) => a.localeCompare(b)))
  const goalSnapshot = JSON.stringify([...selectedGoalIds].sort((a, b) => a.localeCompare(b)))
  const subHabitSnapshot = JSON.stringify(subHabits.map((entry) => entry.value))
  return formDirty || tagSnapshot !== initialTagIds || goalSnapshot !== initialGoalIds ||
    subHabitSnapshot !== initialSubHabits || JSON.stringify(reminderTimes) !== initialReminderTimes
}

interface CreateHabitModalProps {
  open: boolean
  onClose: () => void
  presentation?: 'sheet' | 'screen'
  deferFields?: boolean
  leaveGuard?: ComponentType<{ leaving: boolean; requestLeave: () => void }>
  fromConversation?: boolean
  ownContent?: boolean
  initialSuggestion?: HabitSuggestionDraft
  initialTitle?: string
  onCreated?: () => void
  onHabitMade?: (habitId: string) => void
  initialDate?: string | null
  parentHabit?: NormalizedHabit | null
  recoveryMessage?: string
}

function resolveCreateSheetTitle(
  isSubHabitMode: boolean,
  t: (key: string) => string,
  task: boolean,
): string {
  return t(isSubHabitMode ? 'habits.createSubHabit' : task ? 'habits.form.newTask' : 'habits.form.newHabit')
}

async function readOpeningHabitDraft(
  usesDraft: boolean,
  accountId: string | null,
  today: string,
): Promise<HabitCreationDraft | null> {
  if (!usesDraft || !accountId) return null
  return hasPreloadedHabitCreationDraft(accountId)
    ? readStoredHabitCreationDraftSync(accountId, today)
    : await loadStoredHabitCreationDraft(accountId, today)
}

// react-doctor-disable-next-line no-giant-component -- create and sub-habit modal coordinates the guided form, tag, goal, sub-habit, reminder, AI-suggest, and dismiss-guard state as one flow https://github.com/orbit-habits/orbit-ui-mobile/issues/243
export function CreateHabitModal({
  open,
  onClose,
  onCreated,
  onHabitMade,
  initialDate,
  initialTitle = '',
  initialSuggestion,
  presentation = 'sheet',
  deferFields = false,
  leaveGuard,
  fromConversation = false,
  ownContent,
  parentHabit,
  recoveryMessage,
}: Readonly<CreateHabitModalProps>) {
  const { t, i18n } = useTranslation()
  const allowanceText = useAiAllowanceCopy()
  const router = useRouter()
  const isFocused = useIsFocused()
  const translate = allowanceText
  const scopedAccountId = useAccountId()
  const authUserId = useAuthStore((state) => state.user?.userId ?? null)
  const accountId = scopedAccountId ?? authUserId
  const createHabit = useCreateHabit()
  const createSubHabit = useCreateSubHabit()
  const suggestion = useHabitSuggestion()
  const [isEmojiSuggesting, setIsEmojiSuggesting] = useState(false)
  const [createBoundary, setCreateBoundary] = useState<'habit' | 'pro' | null>(null)
  const [emojiFailure, setEmojiFailure] = useState<{ title: string; message: string; atLimit: boolean } | null>(null)
  const { showError, showSuccess, showInfo } = useAppToast()
  const isSubHabitMode = !!parentHabit
  const [saved, setSaved] = useState<{ id: string; optimistic: HabitResultItem } | null>(null)
  const [flowRun, setFlowRun] = useState(0)
  const [draftSession, setDraftSession] = useState(0)
  const [restoredFlowState, setRestoredFlowState] = useState<GuidedHabitFlowInitialDraftState | undefined>(undefined)
  const [previousOpen, setPreviousOpen] = useState(open)
  if (previousOpen !== open) {
    setPreviousOpen(open)
    setFlowRun(0)
  }
  const fieldsMounted = useMountedAfterFrame(deferFields)
  const [saveError, setSaveError] = useState<string | null>(null)
  const activeView = useUIStore((s) => s.activeView)

  const [pendingChecklistItem, setPendingChecklistItem] = useState('')
  const { profile } = useProfile()
  const today = getAccountDay(new Date(), profile?.timeZone)
  const formHelpers = useHabitForm({
    initialData: {
      dueDate: initialDate ?? '',
    },
    weekStartDay: profile?.weekStartDay,
  })
  const hasOwnContent = Boolean(ownContent) || fromConversation || Boolean(parentHabit) || Boolean(recoveryMessage) ||
    (flowRun === 0 && (Boolean(initialSuggestion) || initialTitle.trim().length > 0)) ||
    (Boolean(initialDate) && (ownContent === undefined || initialDate !== today))
  const usesDraft = !hasOwnContent

  const [suggestionRevision] = useState(createHabitFormSuggestionRevision)
  const [suggestionRequests] = useState(createSuggestionRequestCoordinator)
  const suggestionSessionId = open ? (parentHabit?.id ?? 'root') : null
  useLayoutEffect(() => {
    suggestionRevision.advance()
  }, [suggestionRevision, suggestionSessionId])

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
    open, usesDraft, accountId, saved: saved !== null, baselineDueDate: initialDate ?? '', form: formHelpers.form, readSubHabits: () => subHabitsRef.current,
    tags, selectedGoalIds, reminderTimes, pendingChecklistItem, reminderWasManuallyToggled, phraseOwnership: phraseOwnershipRef,
    write: writeStoredHabitCreationDraft,
  })
  const [expandAdvancedSignal, setExpandAdvancedSignal] = useState(0)
  const resolveSubHabitProposalRef = useRef<() => void>(() => {})
  const [initialTagIdsSnapshot, setInitialTagIdsSnapshot] = useState('[]')
  const [initialGoalIdsSnapshot, setInitialGoalIdsSnapshot] = useState('[]')
  const [initialSubHabitsSnapshot, setInitialSubHabitsSnapshot] = useState('[]')
  const [initialReminderTimesSnapshot, setInitialReminderTimesSnapshot] =
    useState('[0,15]')

  const watchedTitle = coalesceFormText(
    useWatch({
      control: formHelpers.form.control,
      name: 'title',
    }),
  )
  const watchedDueTime =
    useWatch({ control: formHelpers.form.control, name: 'dueTime' }) ?? ''
  const watchedReminderEnabled =
    useWatch({
      control: formHelpers.form.control,
      name: 'reminderEnabled',
    }) ?? false
  const watchedScheduledReminders =
    useWatch({
      control: formHelpers.form.control,
      name: 'scheduledReminders',
    }) ?? []
  const currentDraftHasContent = usesDraft && restoredFlowState !== undefined && hasHabitCreationDraftContent(buildHabitCreationDraft({
    values: formHelpers.form.getValues(), subHabits, tags, selectedGoalIds, reminderTimes, pendingChecklistItem, flow: restoredFlowState,
  }), initialDate ?? '')

  useEffect(() => {
    suggestionRequests.updateContext(suggestionSessionId, watchedTitle)
  }, [suggestionRequests, suggestionSessionId, watchedTitle])
  useEffect(
    () => () => suggestionRequests.updateContext(null, ''),
    [suggestionRequests],
  )

  const atGoalLimit = selectedGoalIds.length >= MAX_GOALS_PER_HABIT
  const isDirty = hasCreateHabitChanges({
    saved: saved !== null,
    formDirty: formHelpers.form.formState.isDirty || currentDraftHasContent || pendingChecklistItem.length > 0 || Boolean(tags.newTagName),
    selectedTagIds: tags.selectedTagIds,
    selectedGoalIds,
    subHabits,
    reminderTimes,
    initialTagIds: initialTagIdsSnapshot,
    initialGoalIds: initialGoalIdsSnapshot,
    initialSubHabits: initialSubHabitsSnapshot,
    initialReminderTimes: initialReminderTimesSnapshot,
  })
  const { closeSheet } = useSheetHost()
  const [leaveAction, setLeaveAction] = useState<(() => void) | null>(null)
  const pendingNavigation = useRef<(() => void) | null>(null)
  useEffect(() => { leaveAction?.() }, [leaveAction])
  const { waiting: submissionWaiting, isRunning: isSubmitting, run: runSubmission, release: releaseSubmission } = useSubmitHold()
  const finishClose = useCallback((action: () => void, automatic = false) => {
    if (presentation === 'screen') {
      setLeaveAction(() => action)
      return
    }
    const leave = () => { releaseSubmission(); action() }
    if (automatic) closeSheet(leave, leave)
    else closeSheet(leave)
  }, [closeSheet, presentation, releaseSubmission])
  const leaveSaved = () => { setSaved(null); onClose(); onCreated?.() }
  const dismissGuard = useDismissGuard({
    isDirty,
    onDismiss: () => {
      draftSave.stop()
      if (usesDraft) forgetStoredHabitCreationDraft(accountId)
      finishClose(saved ? leaveSaved : pendingNavigation.current ?? onClose)
    },
  })
  useHabitCreateNavigationGuard({
    active: open && presentation === 'screen' && isFocused,
    leaving: leaveAction !== null,
    onNavigate: (action) => {
      if (isSubmitting()) return
      pendingNavigation.current = action
      dismissGuard.requestDismiss()
    },
  })
  const requestClose = () => { if (!isSubmitting()) dismissGuard.requestDismiss() }
  const stepBack = useRef<(() => void) | null>(null)
  const pressBack = () => {
    if (isSubmitting()) return
    if (saved || !stepBack.current) dismissGuard.requestDismiss()
    else stepBack.current()
  }
  useOverlayBack(open && presentation === 'screen' && isFocused, pressBack)
  const navigateToUpgrade = useCallback(() => {
    if (presentation === 'screen') {
      pendingNavigation.current = () => {
        pendingNavigation.current = null
        setLeaveAction(null)
        router.push('/upgrade')
      }
      dismissGuard.requestDismiss()
      return
    }
    pendingNavigation.current = () => {
      pendingNavigation.current = null
      onClose()
      router.push('/upgrade')
    }
    dismissGuard.requestDismiss()
  }, [dismissGuard, onClose, presentation, router])

  const toggleGoal = useCallback((goalId: string) => {
    setSelectedGoalIds((prev) => toggleSelectedId(prev, goalId))
  }, [])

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
    setInitialTagIdsSnapshot('[]')
    setInitialGoalIdsSnapshot('[]')
    setInitialSubHabitsSnapshot('[]')
    setInitialReminderTimesSnapshot('[0,15]')
  }, [draftSave, replaceSubHabits])

  const resetOnOpenRef = useRef({ initialDate, initialTitle, initialSuggestion, parentHabit, activeView, formHelpers, tags, usesDraft, accountId, today })
  useEffect(() => {
    resetOnOpenRef.current = { initialDate, initialTitle, initialSuggestion, parentHabit, activeView, formHelpers, tags, usesDraft, accountId, today }
  })

  useEffect(() => {
    draftSave.stop()
    if (!open) return
    let cancelled = false

    void Promise.resolve().then(async () => {
      draftSave.stop()
      const { usesDraft, accountId, today, ...opening } = resetOnOpenRef.current
      const snapshot = applyCreateHabitOpenReset({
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
      })
      setInitialTagIdsSnapshot(snapshot.tagIds)
      setInitialGoalIdsSnapshot(snapshot.goalIds)
      setInitialSubHabitsSnapshot(snapshot.subHabits)
      setInitialReminderTimesSnapshot(snapshot.reminderTimes)
      draftSave.setFlowState(EMPTY_HABIT_CREATION_FLOW_STATE)
      setRestoredFlowState(undefined)

      const stored = await readOpeningHabitDraft(usesDraft, accountId, today)
      if (cancelled) return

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
  }, [
    formHelpers.form,
    open,
    reminderWasManuallyToggled,
    watchedDueTime,
    watchedReminderEnabled,
    watchedScheduledReminders.length,
  ])

  const handleReminderEnabledChange = useCallback(
    (nextEnabled: boolean) => {
      setReminderWasManuallyToggled(true)
      formHelpers.form.setValue('reminderEnabled', nextEnabled, { shouldDirty: true })
    },
    [formHelpers.form],
  )

  const reportCreateFailure = useCallback((error: unknown) => {
    const status = extractBackendStatus(error)
    if (status === undefined ? isNetworkUnavailableError(error) : isUnknownOutcome(status)) {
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

  // WHY: a second press with the same answers sends the same Idempotency-Key, so the API keeps one habit when the first request arrived and its answer was lost, https://github.com/orbit-habits/orbit-tickets/issues/3167
  const [createKey] = useState(() => createRepeatKey(randomUUID))
  const submitCreate = useCallback(async (startRequest: () => void, completion?: GuidedHabitCompletion): Promise<SubmitOutcome> => {
    if (saved) return 'stay'

    const subHabitValues = filledSubHabitTitles(subHabits.map((entry) => entry.value))
    if (!await formHelpers.form.trigger(undefined, { shouldFocus: true })) {
      if (!formHelpers.openInvalidText()) setSaveError(formHelpers.validateAll())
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
    const data = habitFormSchema.parse(formHelpers.form.getValues())

    startRequest()
    try {
      const title = data.isGeneral
        ? data.title.trim()
        : getHabitPhraseTitle(data.title, resolveSupportedLocale(i18n.language), phraseOwnershipRef.current)
      if (isSubHabitMode) {
        const subRequest = buildSubHabitRequest(
          { ...data, title },
          reminderTimes,
          tags.selectedTagIds,
        )
        await createSubHabit.mutateAsync({
          parentId: parentHabit.id,
          data: subRequest,
          __idempotencyKey: createKey.keyFor({ parentId: parentHabit.id, subRequest }),
        })
        createKey.forget()
      } else {
        const request = buildCreateHabitRequest(
          { ...data, title },
          reminderTimes,
          tags.selectedTagIds,
          selectedGoalIds,
          subHabitValues,
        )
        const created = await createHabit.mutateAsync({ ...request, __idempotencyKey: createKey.keyFor(request) })
        createKey.forget()
        clearSavedDraft()
        captureGuidedFlowCompleted('habit_create', completion?.stepCount ?? 0, completion?.usedAiRead ?? false)
        setSaved({ id: created.id, optimistic: optimisticHabitResult(data) })
        onHabitMade?.(created.id)
        return 'stay'
      }
      finishClose(() => { onClose(); onCreated?.() }, true)
      return 'leave'
    } catch (error: unknown) {
      reportCreateFailure(error)
      return 'stay'
    }
  }, [
    clearSavedDraft,
    createKey,
    saved,
    formHelpers,
    i18n.language,
    isSubHabitMode,
    parentHabit,
    tags,
    selectedGoalIds,
    subHabits,
    reminderTimes,
    createHabit,
    createSubHabit,
    finishClose,
    onClose,
    onCreated,
    onHabitMade,
    reportCreateFailure,
  ])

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
      const response = await suggestion.mutateAsync({ title, language: i18n.language, plan: 'schedule-only' })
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
  }, [allowanceText, formHelpers, i18n.language, suggestionSessionId, showError, showInfo, showSuccess, suggestion, suggestionRequests, suggestionRevision, t])

  const handleSuggest = useCallback(async () => {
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
      return application.finish(await suggestion.mutateAsync({ title, language: i18n.language, onSchedule: application.applySchedule }))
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
  }, [allowanceText, formHelpers, i18n.language, replaceSubHabits, showError, showInfo, showSuccess, suggestion, suggestionRequests, suggestionRevision, suggestionSessionId, t])


  const isPending = submissionWaiting

  const updateSubHabitValue = useCallback((id: string, value: string) => {
    resolveSubHabitProposalRef.current()
    replaceSubHabits(
      subHabitsRef.current.map((subHabit) => subHabit.id === id ? { ...subHabit, value } : subHabit),
    )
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
  const sheetTitle = resolveCreateSheetTitle(isSubHabitMode, t, formHelpers.form.watch('itemType') === 'task')
  const lockedGeneral = parentHabit?.isGeneral ?? null

  function buildFieldProps(): GuidedHabitFields {
    return {
    pendingChecklistItem,
    onPendingChecklistItemChange: setPendingChecklistItem,
    tags,
    selectedGoalIds,
    atGoalLimit,
    onToggleGoal: toggleGoal,
    reminderTimes,
    onReminderTimesChange: setReminderTimes,
    onReminderEnabledChange: handleReminderEnabledChange,
    onSuggestionContextChange: suggestionRevision.advance,
    onPhraseOwnershipChange: draftSave.onPhraseOwnershipChange,
    onResolveSubHabitProposalReady: handleResolveSubHabitProposalReady,
    expandAdvancedSignal,
    onSuggestSetup: isSubHabitMode ? undefined : handleSuggest,
    onSuggestEmoji: handleSuggestEmoji,
    isEmojiSuggesting,
    emojiSuggestionError: emojiFailure?.title === watchedTitle && !emojiFailure.atLimit ? emojiFailure.message : undefined,
    emojiSuggestionLimitReached: emojiFailure?.title === watchedTitle && emojiFailure.atLimit,
    isSuggesting: suggestion.isPending,
    readPhraseLocally: true,
    lockedGeneral,
    onUpgrade: navigateToUpgrade,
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
        fields={{ ...buildFieldProps(), subHabitTitles: subHabits.map((entry) => entry.value), linkedGoals: parentHabit?.linkedGoals }}
        lockedGeneral={lockedGeneral}
        fromConversation={fromConversation}
        pending={isPending}
        saveError={saveError}
        notice={<><RecoveryNotice message={recoveryMessage} /><CreateBoundaryNotice boundary={createBoundary} onUpgrade={navigateToUpgrade} /></>}
        createLabel={createLabel}
        onSubmit={(completion) => void runSubmission((startRequest) => submitCreate(startRequest, completion))}
        onClose={requestClose}
        stepBack={stepBack}
      />
    )
  }

  const discardSheet = (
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
      onDismissDuringClose={dismissGuard.requestDismiss}
      onDiscard={dismissGuard.confirmDismiss}
    />
  )

  const result = saved ? (
    <HabitResultDialog
      habitId={saved.id}
      optimistic={saved.optimistic}
      change="created"
      onClose={() => { setSaved(null); finishClose(leaveSaved) }}
      onOpenDestination={(path) => {
        setSaved(null)
        finishClose(() => {
          onCreated?.()
          if (presentation === 'screen') router.replace(path)
          else { onClose(); router.push(path) }
        })
      }}
      onCreateAnother={() => {
        phraseOwnershipRef.current = { cadence: false, dueTime: false }
        setSaved(null)
        setSaveError(null)
        setRestoredFlowState(undefined)
        setFlowRun((run) => run + 1)
      }}
    />
  ) : undefined
  return (
    <>
      {open ? (<HabitCreateFrame
        discardSheet={discardSheet}
        result={result}
        presentation={presentation}
        leaving={leaveAction !== null}
        leaveGuard={leaveGuard}
        onAttemptDismiss={requestClose}
        onBackPress={pressBack}
        title={sheetTitle}
      >
        {renderBody()}
      </HabitCreateFrame>) : null}
      {open ? null : result}
    </>
  )
}
