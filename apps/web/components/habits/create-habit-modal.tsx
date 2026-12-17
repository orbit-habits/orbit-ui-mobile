'use client'

import { useAstraAllowanceCopy } from '@/hooks/use-astra-allowance-copy'
import { useFlag } from '@/hooks/use-flag'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { GuidedHabitFlow, type GuidedHabitCompletion, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { HabitResultDialog } from '@/components/habits/guided/habit-result-dialog'

import { useState, useCallback, useEffect, useId, useLayoutEffect, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { completeHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { HabitCreateActions } from './habit-create-actions'
import { HabitCreateFrame } from './habit-create-frame'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { useSheetHost } from '@/components/ui/sheet'

import { HabitFormFields } from './habit-form-fields'
import {
  applySuggestionChecklist,
  applySuggestionSchedule,
  selectSuggestedSubHabitTitles,
} from './create-habit-modal/apply-suggestion'
import { SubHabitEditor, type SubHabitEntry } from './create-habit-modal/sub-habit-editor'
import { useReminderPermission } from '@/hooks/use-reminder-permission'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useAppToast } from '@/hooks/use-app-toast'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useCreateSubHabit } from '@/hooks/use-create-sub-habit'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'
import { useOffline } from '@/hooks/use-offline'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import { useAccountGeneration, useResetOnAccountChange } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import {
  applyHabitFormMode,
  buildEmptyHabitFormValues,
  applyHabitEmojiSuggestion,
  reportRefusedHabitSave,
  buildHabitFormPatchFromSuggestion,
  EMPTY_HABIT_FORM_PROPOSAL,
  buildParentHabitFormState,
  coalesceFormText,
  createHabitFormSuggestionRevision,
  extractBackendErrorCode,
  getFriendlyErrorMessage,
  getHabitPhraseTitle,
  hasHabitFormProposal,
  resolveAutoManagedReminderEnabled,
  resolveSupportedLocale,
  toggleSelectedId,
} from '@orbit/shared/utils'
import type { HabitFormProposal, HabitPhraseFormOwnership } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import { habitSuggestionCreateValues } from '@orbit/shared/chat'
import type { HabitSuggestionDraft } from '@orbit/shared/types'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildSubHabitRequest, buildCreateHabitRequest } from '@/lib/habit-request-builders'
import {
  MAX_ACTIVE_HABITS,
  MAX_GOALS_PER_HABIT,
  habitFormSchema,
} from '@orbit/shared/validation'
import { createSuggestionRequestCoordinator, type SubmitOutcome } from '@orbit/shared/hooks'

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
  initialSuggestion?: HabitSuggestionDraft
  initialTitle?: string
  initialDate?: string | null
  parentHabit?: NormalizedHabit | null
}

// react-doctor-disable-next-line no-giant-component -- create/sub-habit modal orchestrating the shared form, tag/goal/sub-habit/reminder state, AI-suggest, and dismiss-guard as one flow; extraction deferred to avoid regression without visual QA https://github.com/thomasluizon/orbit-ui-mobile/issues/243
/**
 * Mounts the heavy form after the first frame of the screen, with a 100 ms floor for a frame that never comes:
 * https://github.com/vercel-labs/await-interaction-response
 */
function useMountedAfterFrame(deferred: boolean): boolean {
  const [mounted, setMounted] = useState(!deferred)
  useEffect(() => {
    if (mounted) return undefined
    const mount = () => setMounted(true)
    let timer: ReturnType<typeof setTimeout> | undefined
    const floor = setTimeout(mount, 100)
    const frame = requestAnimationFrame(() => { timer = setTimeout(mount, 0) })
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); clearTimeout(floor) }
  }, [mounted])
  return mounted
}

export function CreateHabitModal({
  open,
  onOpenChange,
  onCreated,
  initialDate,
  initialTitle = '',
  initialSuggestion,
  presentation = 'sheet',
  deferFields = false,
  fromConversation = false,
  parentHabit,
}: Readonly<CreateHabitModalProps>) {
  const accountGeneration = useAccountGeneration()
  const [openedAccountGeneration, setOpenedAccountGeneration] = useState(accountGeneration)
  const [previousOpen, setPreviousOpen] = useState(open)
  if (previousOpen !== open) {
    setPreviousOpen(open)
    setOpenedAccountGeneration(accountGeneration)
  }
  const t = useTranslations()
  const allowanceText = useAstraAllowanceCopy()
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
  const guided = useFlag('orbit_guided_flows')
  const [savedHabitId, setSavedHabitId] = useState<string | null>(null)
  const [flowRun, setFlowRun] = useState(0)
  const fieldsMounted = useMountedAfterFrame(deferFields)
  const [saveError, setSaveError] = useState<string | null>(null)
  const activeView = useUIStore((s) => s.activeView)

  const { requestPermission: requestReminderPermission } = useReminderPermission(false, () => {})
  const [pendingChecklistItem, setPendingChecklistItem] = useState('')
  const formHelpers = useHabitForm({
    initialData: {
      dueDate: initialDate ?? '',
    },
  })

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
  const handlePhraseOwnershipChange = useCallback((ownership: HabitPhraseFormOwnership) => {
    phraseOwnershipRef.current = ownership
  }, [])
  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const [reminderWasManuallyToggled, setReminderWasManuallyToggled] = useState(false)
  const [expandAdvancedSignal, setExpandAdvancedSignal] = useState(0)
  const resolveSubHabitProposalRef = useRef<() => void>(() => {})
  const [initialSnapshot, setInitialSnapshot] = useState({
    tagIds: '[]',
    goalIds: '[]',
    subHabits: '[]',
    reminderTimes: '[0,15]',
  })

  const formId = useId()
  const watchedTitle = coalesceFormText(formHelpers.form.watch('title'))
  const watchedDueTime = formHelpers.form.watch('dueTime') ?? ''
  const watchedReminderEnabled = formHelpers.form.watch('reminderEnabled') ?? false
  const watchedScheduledReminders = formHelpers.form.watch('scheduledReminders') ?? []

  const atGoalLimit = selectedGoalIds.length >= MAX_GOALS_PER_HABIT
  const isDirty = hasCreateHabitChanges(
    savedHabitId !== null,
    formHelpers.form.formState.isDirty || pendingChecklistItem.length > 0,
    tags.selectedTagIds,
    selectedGoalIds,
    subHabits,
    reminderTimes,
    initialSnapshot,
  )
  const { sheetRef, closeSheet } = useSheetHost()
  const [leaveAction, setLeaveAction] = useState<(() => void) | null>(null)
  const router = useRouter()
  const pendingNavigation = useRef<(() => void) | null>(null)
  useEffect(() => { if (leaveAction) completeHabitCreateNavigation(leaveAction) }, [leaveAction])
  const { waiting: submissionWaiting, run: runSubmission, release: releaseSubmission } = useSubmitHold()
  const finishClose = useCallback((action: () => void) => {
    if (presentation === 'screen') setLeaveAction(() => action)
    else closeSheet(() => { releaseSubmission(); action() })
  }, [closeSheet, presentation, releaseSubmission])
  const leaveSaved = () => { setSavedHabitId(null); onOpenChange(false); onCreated?.() }
  const dismissGuard = useDismissGuard({
    isDirty,
    onDismiss: () => finishClose(savedHabitId ? leaveSaved : pendingNavigation.current ?? (() => onOpenChange(false))),
  })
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
    onOpenChange(false)
  })

  const resetOnOpenRef = useRef({ initialDate, initialTitle, initialSuggestion, parentHabit, activeView, formHelpers, tags })
  useEffect(() => {
    resetOnOpenRef.current = { initialDate, initialTitle, initialSuggestion, parentHabit, activeView, formHelpers, tags }
  })

  useEffect(() => {
    if (!open) return

    void Promise.resolve().then(() => {
      const { initialDate, initialTitle, initialSuggestion, parentHabit, activeView, formHelpers, tags } = resetOnOpenRef.current
      const fallbackDate = initialDate ?? ''

      setPendingChecklistItem('')
      setEmojiFailure(null)
      setCreateBoundary(null)
      setSaveError(null)
      setReminderWasManuallyToggled(false)
      setExpandAdvancedSignal(0)
      formHelpers.clearBackendErrors()
      formHelpers.resetModeDrafts()
      formHelpers.form.reset({ ...buildEmptyHabitFormValues(fallbackDate), title: initialTitle })
      tags.resetTags()
      setSelectedGoalIds([])
      replaceSubHabits([])
      setReminderTimes([0, 15])

      let initialReminderTimes = [0, 15]
      let prefill: ReturnType<typeof buildParentHabitFormState> | null = null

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

      setInitialSnapshot({
        tagIds: JSON.stringify(
          [...(prefill?.selectedTagIds ?? [])].sort((left, right) => left.localeCompare(right)),
        ),
        goalIds: JSON.stringify(
          [...(prefill?.selectedGoalIds ?? [])].sort((left, right) => left.localeCompare(right)),
        ),
        subHabits: JSON.stringify([]),
        reminderTimes: JSON.stringify(initialReminderTimes),
      })
    })
    // react-doctor-disable-next-line exhaustive-deps -- reset-on-open must run once per open transition only, never re-fire on formHelpers/tags/parentHabit reference churn while already open; latest values are read from resetOnOpenRef, updated every render https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  }, [open, replaceSubHabits, flowRun])

  useEffect(() => {
    if (!open) return

    const nextReminderEnabled = resolveAutoManagedReminderEnabled({
      dueTime: watchedDueTime,
      scheduledReminderCount: watchedScheduledReminders.length,
      reminderEnabled: watchedReminderEnabled,
      reminderWasManuallyToggled,
    })

    if (nextReminderEnabled === null || nextReminderEnabled === watchedReminderEnabled) {
      return
    }

    formHelpers.form.setValue('reminderEnabled', nextReminderEnabled, {
      shouldDirty: true,
    })
  }, [formHelpers.form, open, reminderWasManuallyToggled, watchedDueTime, watchedReminderEnabled, watchedScheduledReminders.length])

  const handleReminderEnabledChange = useCallback((nextEnabled: boolean) => {
    setReminderWasManuallyToggled(true)
    formHelpers.form.setValue('reminderEnabled', nextEnabled, {
      shouldDirty: true,
    })
  }, [formHelpers.form])

  const createErrorKey = isSubHabitMode ? 'errors.createSubHabit' : 'errors.createHabit'
  const createErrorEntity = isSubHabitMode ? 'subHabit' : 'habit'

  const reportCreateFailure = useCallback((error: unknown) => {
    const code = extractBackendErrorCode(error)
    if (code === 'HABIT_LIMIT_REACHED' || code === 'PAY_GATE') {
      setCreateBoundary(code === 'HABIT_LIMIT_REACHED' ? 'habit' : 'pro')
      return
    }
    if (formHelpers.reportBackendErrors(error)) return
    const message = getFriendlyErrorMessage(error, translate, createErrorKey, createErrorEntity)
    if (guided) setSaveError(message)
    else showError(message)
  }, [formHelpers, guided, showError, translate, createErrorKey, createErrorEntity])

  const submitCreate = useCallback(
    async (startRequest: () => void, completion?: GuidedHabitCompletion): Promise<SubmitOutcome> => {
      const submittingAccount = getAccountGeneration()

      const subHabitValues = subHabits.map((entry) => entry.value)
      if (!await formHelpers.form.trigger(undefined, { shouldFocus: true })) return 'stay'
      const error = formHelpers.validateAll({
        reminderTimes,
        selectedGoalIds,
        selectedTagIds: tags.selectedTagIds,
        subHabits: subHabitValues,
      })

      if (error) {
        reportRefusedHabitSave(error, { guided, showSaveError: setSaveError, getFieldState: formHelpers.form.getFieldState, showError })
        return 'stay'
      }

      setSaveError(null)
      if (!isOnline) return 'stay'
      const data = habitFormSchema.parse(formHelpers.form.getValues())
      if (data.reminderEnabled) requestReminderPermission()

      startRequest()
      try {
        if (isSubHabitMode) {
          const subRequest = buildSubHabitRequest(data, reminderTimes, tags.selectedTagIds)
          await createSubHabit.mutateAsync({ parentId: parentHabit.id, data: subRequest })
        } else {
          const title = getHabitPhraseTitle(data.title, resolveSupportedLocale(locale), phraseOwnershipRef.current, guided)
          const request = buildCreateHabitRequest({ ...data, title }, reminderTimes, tags.selectedTagIds, selectedGoalIds, subHabitValues)
          const created = await createHabit.mutateAsync(request)
          if (guided && getAccountGeneration() === submittingAccount) {
            captureGuidedFlowCompleted('habit_create', completion?.stepCount ?? 0, completion?.usedAiRead ?? false)
            setSavedHabitId(created.id)
            return 'stay'
          }
        }
        if (getAccountGeneration() !== submittingAccount) return 'stay'
        finishClose(() => {
          if (getAccountGeneration() === submittingAccount) { onOpenChange(false); onCreated?.() }
        })
        return 'leave'
      } catch (error: unknown) {
        if (getAccountGeneration() === submittingAccount) reportCreateFailure(error)
        return 'stay'
      }
    },
    [guided, reportCreateFailure, showError, requestReminderPermission, finishClose, createHabit, createSubHabit, formHelpers, isOnline, isSubHabitMode, locale, onCreated, onOpenChange, parentHabit, reminderTimes, selectedGoalIds, subHabits, tags],
  )

  const handleSubmit = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    event.stopPropagation()
    void runSubmission(submitCreate)
  }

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
      const response = await suggestion.mutateAsync({ title, language: locale })
      if (!isCurrent()) return null
      const patch = buildHabitFormPatchFromSuggestion(response)
      const appliedEmoji = applyHabitEmojiSuggestion(patch.emoji, formHelpers.form.getValues('emoji'), (emoji) => {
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
      try {
        const response = await suggestion.mutateAsync({ title, language: locale })
        if (!suggestionRevision.isCurrent(requestRevision) || !suggestionRequests.isCurrent(
          request,
          coalesceFormText(formHelpers.form.getValues('title')),
        )) return null
        const patch = buildHabitFormPatchFromSuggestion(
          response,
        )

        const appliedSetup = applySuggestionSchedule(patch, formHelpers)

        const appliedChecklistItems = applySuggestionChecklist(patch, formHelpers.form)
        const appliedChecklist = appliedChecklistItems > 0

        const filledSubHabits = subHabitsRef.current.filter((entry) => entry.value.trim().length > 0)
        const suggestedSubHabitTitles = selectSuggestedSubHabitTitles(
          filledSubHabits.map((entry) => entry.value),
          patch.subHabitTitles,
        )
        const appliedSubHabits = suggestedSubHabitTitles.length > 0
        if (appliedSubHabits) {
          replaceSubHabits([
            ...filledSubHabits,
            ...suggestedSubHabitTitles.map((subHabitTitle) => createSubHabitEntry(subHabitTitle)),
          ])
        }

        if (appliedChecklist || appliedSubHabits) {
          setExpandAdvancedSignal((value) => value + 1)
        }

        const proposal: HabitFormProposal = {
          setup: appliedSetup,
          checklist: appliedChecklist,
          subHabits: appliedSubHabits,
          checklistItems: appliedChecklistItems,
          subHabitItems: suggestedSubHabitTitles.length,
        }
        const appliedAnything = hasHabitFormProposal(proposal)
        if (appliedAnything) {
          showSuccess(t('habits.form.aiSuggestApplied'))
        } else {
          showInfo(t('habits.form.aiSuggestEmpty'))
        }
        return proposal
      } catch (error: unknown) {
        if (!suggestionRevision.isCurrent(requestRevision) || !suggestionRequests.isCurrent(
          request,
          coalesceFormText(formHelpers.form.getValues('title')),
        )) return null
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
    onPhraseOwnershipChange: handlePhraseOwnershipChange,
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

  function renderFormFields() {
    return (
      <form id={formId} onSubmit={handleSubmit}>
        {fieldsMounted ? <HabitFormFields formHelpers={formHelpers} titleInputRef={titleInputRef} {...fieldProps} /> : null}
      </form>
    )
  }

  function renderCreateActions() {
    return (
      <>
          <div role="status" className={createBoundary ? 'pb-3' : undefined}>
            <CreateBoundaryNotice boundary={createBoundary} onUpgrade={navigateToUpgrade} />
          </div>
          <HabitCreateActions task={formHelpers.form.watch('itemType') === 'task'} presentation={presentation} pending={isPending}
            empty={watchedTitle.trim().length === 0} subHabit={isSubHabitMode}
            onCancel={dismissGuard.requestDismiss} online={isOnline} formId={formId} />
      </>
    )
  }

  function renderGuidedFlow() {
    const task = formHelpers.form.watch('itemType') === 'task'
    const createLabel = isSubHabitMode ? t('common.create') : t(task ? 'habits.createTask' : 'habits.createHabit')
    return (
      <GuidedHabitFlow
        key={flowRun}
        formHelpers={formHelpers}
        fields={{ ...fieldProps, subHabitTitles: subHabits.map((entry) => entry.value), linkedGoals: parentHabit?.linkedGoals }}
        lockedGeneral={parentHabit?.isGeneral ?? null}
        fromConversation={fromConversation}
        pending={isPending}
        saveError={saveError}
        notice={<>
          {isOnline ? null : <div role="status"><OfflineRefusal icon="create" title={t('offline.create.title')} reason={t('offline.create.reason')} /></div>}
          <CreateBoundaryNotice boundary={createBoundary} onUpgrade={navigateToUpgrade} />
        </>}
        createLabel={createLabel}
        onSubmit={(completion) => void runSubmission((startRequest) => submitCreate(startRequest, completion))}
        onClose={dismissGuard.requestDismiss}
      />
    )
  }

  function renderCreateSheet() {
    if (!open || openedAccountGeneration !== accountGeneration) return null
    return (
      <HabitCreateFrame
        guided={guided}
        presentation={presentation}
        fromConversation={fromConversation}
        leaving={leaveAction !== null}
        actionRefreshKey={`${isPending}:${isOnline}:${watchedTitle.trim().length === 0}:${createBoundary}:${formHelpers.form.watch('itemType')}`}
        onReturn={() => onOpenChange(false)}
        onNavigate={(action) => {
          pendingNavigation.current = action
          dismissGuard.requestDismiss()
        }}
        ref={sheetRef}
        open
        onClose={dismissGuard.canDismiss ? () => onOpenChange(false) : undefined}
        onAttemptDismiss={dismissGuard.requestDismiss}
        title={isSubHabitMode ? t('habits.createSubHabit') : t(formHelpers.form.watch('itemType') === 'task' ? 'habits.form.newTask' : 'habits.form.newHabit')}
        actions={guided ? undefined : renderCreateActions()}

      >
        {guided ? (fieldsMounted ? renderGuidedFlow() : null) : renderFormFields()}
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
          onCreateAnother={() => { setSavedHabitId(null); setSaveError(null); setFlowRun((run) => run + 1) }}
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
