import { useAstraAllowanceCopy } from '@/hooks/use-astra-allowance-copy'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { type ComponentType, useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useIsFocused, useRouter } from 'expo-router'
import { useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useSheetHost } from '@/components/ui/sheet'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { HabitCreateActions } from './habit-create-actions'
import { HabitCreateFrame } from './habit-create-frame'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { useFlag } from '@/hooks/use-flag'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { GuidedHabitFlow, type GuidedHabitCompletion, type GuidedHabitFields } from './guided/guided-habit-flow'
import { HabitResultDialog } from './guided/habit-result-dialog'

import { HabitFormFields } from './habit-form-fields'
import {
  applySuggestionChecklist,
  applySuggestionSchedule,
  selectSuggestedSubHabitTitles,
} from './create-habit-modal/apply-suggestion'
import { SubHabitEditor, type SubHabitEntry } from './create-habit-modal/sub-habit-editor'
import { useAppToast } from '@/hooks/use-app-toast'
import { useOverlayBack } from '@/hooks/use-overlay-back'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import type { SubmitOutcome } from '@orbit/shared/hooks'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useHabitCreateNavigationGuard } from '@/hooks/use-habit-create-navigation-guard'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useCreateSubHabit } from '@/hooks/use-create-sub-habit'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'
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
  optimisticHabitResult,
} from '@orbit/shared/utils'
import type { HabitFormProposal, HabitPhraseFormOwnership, HabitResultItem } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import { habitSuggestionCreateValues } from '@orbit/shared/chat'
import type { HabitSuggestionDraft } from '@orbit/shared/types'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import {
  buildSubHabitRequest,
  buildCreateHabitRequest,
} from '@/lib/habit-request-builders'
import { MAX_ACTIVE_HABITS, MAX_GOALS_PER_HABIT, habitFormSchema } from '@orbit/shared/validation'
import { createSuggestionRequestCoordinator } from '@orbit/shared/hooks'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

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
  initialSuggestion?: HabitSuggestionDraft
  initialTitle?: string
  onCreated?: () => void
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

// react-doctor-disable-next-line no-giant-component -- form-modal shell already decomposed into create-habit-modal/* and HabitFormFields subcomponents; the remaining body is cohesive submit/suggest/reset orchestration, extraction deferred to avoid regression without device QA https://github.com/thomasluizon/orbit-ui-mobile/issues/243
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
  onClose,
  onCreated,
  initialDate,
  initialTitle = '',
  initialSuggestion,
  presentation = 'sheet',
  deferFields = false,
  leaveGuard,
  fromConversation = false,
  parentHabit,
  recoveryMessage,
}: Readonly<CreateHabitModalProps>) {
  const { t, i18n } = useTranslation()
  const allowanceText = useAstraAllowanceCopy()
  const router = useRouter()
  const isFocused = useIsFocused()
  const translate = allowanceText
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const styles = useMemo(() => createStyles(tokens), [tokens])
  const createHabit = useCreateHabit()
  const createSubHabit = useCreateSubHabit()
  const suggestion = useHabitSuggestion()
  const [isEmojiSuggesting, setIsEmojiSuggesting] = useState(false)
  const [createBoundary, setCreateBoundary] = useState<'habit' | 'pro' | null>(null)
  const [emojiFailure, setEmojiFailure] = useState<{ title: string; message: string; atLimit: boolean } | null>(null)
  const { showError, showSuccess, showInfo } = useAppToast()
  const isSubHabitMode = !!parentHabit
  const guided = useFlag('orbit_guided_flows')
  const [saved, setSaved] = useState<{ id: string; optimistic: HabitResultItem } | null>(null)
  const [flowRun, setFlowRun] = useState(0)
  const fieldsMounted = useMountedAfterFrame(deferFields)
  const [saveError, setSaveError] = useState<string | null>(null)
  const activeView = useUIStore((s) => s.activeView)

  const [pendingChecklistItem, setPendingChecklistItem] = useState('')
  const formHelpers = useHabitForm({
    initialData: {
      dueDate: initialDate ?? '',
    },
  })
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
  const handlePhraseOwnershipChange = useCallback((ownership: HabitPhraseFormOwnership) => {
    phraseOwnershipRef.current = ownership
  }, [])
  const [reminderWasManuallyToggled, setReminderWasManuallyToggled] = useState(false)
  const [expandAdvancedSignal, setExpandAdvancedSignal] = useState(0)
  const flushBufferedInputsRef = useRef<() => void>(() => {})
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
    formDirty: formHelpers.form.formState.isDirty || pendingChecklistItem.length > 0,
    selectedTagIds: tags.selectedTagIds,
    selectedGoalIds,
    subHabits,
    reminderTimes,
    initialTagIds: initialTagIdsSnapshot,
    initialGoalIds: initialGoalIdsSnapshot,
    initialSubHabits: initialSubHabitsSnapshot,
    initialReminderTimes: initialReminderTimesSnapshot,
  })
  const { sheetRef, closeSheet } = useSheetHost()
  const [leaveAction, setLeaveAction] = useState<(() => void) | null>(null)
  const pendingNavigation = useRef<(() => void) | null>(null)
  useEffect(() => { leaveAction?.() }, [leaveAction])
  const { waiting: submissionWaiting, run: runSubmission, release: releaseSubmission } = useSubmitHold()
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
    onDismiss: () => finishClose(saved ? leaveSaved : pendingNavigation.current ?? onClose),
  })
  useHabitCreateNavigationGuard({
    active: open && presentation === 'screen' && isFocused,
    leaving: leaveAction !== null,
    onNavigate: (action) => {
      pendingNavigation.current = action
      dismissGuard.requestDismiss()
    },
  })
  useOverlayBack(open && presentation === 'screen' && isFocused, dismissGuard.requestDismiss)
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

      setInitialTagIdsSnapshot(
        JSON.stringify(
          [...(prefill?.selectedTagIds ?? [])].sort((left, right) =>
            left.localeCompare(right),
          ),
        ),
      )
      setInitialGoalIdsSnapshot(
        JSON.stringify(
          [...(prefill?.selectedGoalIds ?? [])].sort((left, right) =>
            left.localeCompare(right),
          ),
        ),
      )
      setInitialSubHabitsSnapshot(JSON.stringify([]))
      setInitialReminderTimesSnapshot(
        JSON.stringify(initialReminderTimes),
      )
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

    if (
      nextReminderEnabled === null ||
      nextReminderEnabled === watchedReminderEnabled
    ) {
      return
    }

    formHelpers.form.setValue('reminderEnabled', nextReminderEnabled, {
      shouldDirty: true,
    })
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
      formHelpers.form.setValue('reminderEnabled', nextEnabled, {
        shouldDirty: true,
      })
    },
    [formHelpers.form],
  )

  const handleBufferedInputsReady = useCallback((flush: () => void) => {
    flushBufferedInputsRef.current = flush
  }, [])

  const reportCreateFailure = useCallback((error: unknown) => {
    const code = extractBackendErrorCode(error)
    if (code === 'HABIT_LIMIT_REACHED' || code === 'PAY_GATE') {
      setCreateBoundary(code === 'HABIT_LIMIT_REACHED' ? 'habit' : 'pro')
      return
    }
    if (formHelpers.reportBackendErrors(error)) return
    const message = getFriendlyErrorMessage(
      error,
      translate,
      isSubHabitMode ? 'errors.createSubHabit' : 'errors.createHabit',
      isSubHabitMode ? 'subHabit' : 'habit',
    )
    if (guided) setSaveError(message)
    else showError(message)
  }, [formHelpers, guided, isSubHabitMode, showError, translate])

  const submitCreate = useCallback(async (startRequest: () => void, completion?: GuidedHabitCompletion): Promise<SubmitOutcome> => {
    flushBufferedInputsRef.current()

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
    const data = habitFormSchema.parse(formHelpers.form.getValues())

    startRequest()
    try {
      if (isSubHabitMode) {
        const subRequest = buildSubHabitRequest(
          data,
          reminderTimes,
          tags.selectedTagIds,
        )
        await createSubHabit.mutateAsync({
          parentId: parentHabit.id,
          data: subRequest,
        })
      } else {
        const title = getHabitPhraseTitle(data.title, resolveSupportedLocale(i18n.language), phraseOwnershipRef.current, guided)
        const request = buildCreateHabitRequest(
          { ...data, title },
          reminderTimes,
          tags.selectedTagIds,
          selectedGoalIds,
          subHabitValues,
        )
        const created = await createHabit.mutateAsync(request)
        if (guided) {
          captureGuidedFlowCompleted('habit_create', completion?.stepCount ?? 0, completion?.usedAiRead ?? false)
          setSaved({ id: created.id, optimistic: optimisticHabitResult(data) })
          return 'stay'
        }
      }
      finishClose(() => { onClose(); onCreated?.() }, true)
      return 'leave'
    } catch (error: unknown) {
      reportCreateFailure(error)
      return 'stay'
    }
  }, [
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
    guided,
    finishClose,
    onClose,
    onCreated,
    reportCreateFailure,
    showError,
  ])

  const handleSuggestEmoji = useCallback(async () => {
    flushBufferedInputsRef.current()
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
      const response = await suggestion.mutateAsync({ title, language: i18n.language })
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
  }, [allowanceText, formHelpers, i18n.language, suggestionSessionId, showError, showInfo, showSuccess, suggestion, suggestionRequests, suggestionRevision, t])

  const handleSuggest = useCallback(async () => {
    flushBufferedInputsRef.current()
    const currentTitle = coalesceFormText(formHelpers.form.getValues('title'))
    const title = currentTitle.trim()
    if (title.length === 0) return EMPTY_HABIT_FORM_PROPOSAL
    suggestionRequests.updateContext(suggestionSessionId, currentTitle)
    const request = suggestionRequests.begin()
    if (!request) return null
    const requestRevision = suggestionRevision.advance()

    try {
      const response = await suggestion.mutateAsync({ title, language: i18n.language })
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
    onPhraseOwnershipChange: handlePhraseOwnershipChange,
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
        tokens={tokens}
        styles={styles}
      />
    ),
    }
  }

  function renderBody() {
    return guided ? renderGuidedFlow() : renderFormFields()
  }

  function renderFormFields() {
    return (
      <View style={styles.scrollContent}>
        {recoveryMessage ? <Text style={{ color: tokens.fg2 }}>{recoveryMessage} {t('common.syncOrphanedDetail')}</Text> : null}
        <HabitFormFields formHelpers={formHelpers} onFlushBufferedInputsReady={handleBufferedInputsReady} {...buildFieldProps()} />
      </View>
    )
  }

  function renderCreateActions() {
    return (
      <>
          <View accessibilityLiveRegion="polite" style={createBoundary ? { paddingBottom: 12 } : undefined}>
            <CreateBoundaryNotice boundary={createBoundary} onUpgrade={navigateToUpgrade} />
          </View>
          <HabitCreateActions task={formHelpers.form.watch('itemType') === 'task'} presentation={presentation} pending={isPending}
            empty={watchedTitle.trim().length === 0} subHabit={isSubHabitMode}
            onCancel={dismissGuard.requestDismiss} onSubmit={() => void runSubmission(submitCreate)} />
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
        fields={{ ...buildFieldProps(), subHabitTitles: subHabits.map((entry) => entry.value), linkedGoals: parentHabit?.linkedGoals }}
        lockedGeneral={lockedGeneral}
        fromConversation={fromConversation}
        pending={isPending}
        saveError={saveError}
        notice={<><RecoveryNotice message={recoveryMessage} /><CreateBoundaryNotice boundary={createBoundary} onUpgrade={navigateToUpgrade} /></>}
        createLabel={createLabel}
        onSubmit={(completion) => void runSubmission((startRequest) => submitCreate(startRequest, completion))}
        onClose={dismissGuard.requestDismiss}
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
      onCreateAnother={() => { setSaved(null); setSaveError(null); setFlowRun((run) => run + 1) }}
    />
  ) : undefined
  return (
    <>
      {open ? (<HabitCreateFrame
        guided={guided}
        discardSheet={guided ? discardSheet : undefined}
        result={result}
        presentation={presentation}
        fromConversation={fromConversation}
        leaving={leaveAction !== null}
        leaveGuard={leaveGuard}
        ref={sheetRef}
        open
        onClose={dismissGuard.canDismiss ? onClose : undefined}
        onAttemptDismiss={dismissGuard.requestDismiss}
        title={sheetTitle}
        actions={guided ? undefined : renderCreateActions()}

      >
        {fieldsMounted && renderBody()}
      </HabitCreateFrame>) : null}
      {open ? null : result}
      {guided ? null : discardSheet}
    </>
  )
}

function createStyles(tokens: ReturnType<typeof createTokensV2>) {
  return StyleSheet.create({
    scrollContent: {
      gap: 24,
    },
    subHabitsSection: {
      gap: 8,
    },
    subHabitsList: {
      gap: 8,
    },
    subHabitRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 54,
      borderRadius: 14,
      backgroundColor: tokens.bgField,
      borderWidth: 1,
      borderColor: tokens.borderControl,
      paddingLeft: SPACING.s12,
      paddingRight: SPACING.s4,
    },
    subHabitIndex: {
      width: 16,
      textAlign: 'right',
      fontFamily: 'GeistMono_400Regular',
      fontSize: 12,
      fontVariant: ['tabular-nums'],
      letterSpacing: 0.24,
      color: tokens.fg3,
    },
    subHabitInput: {
      flex: 1,
      minHeight: TOUCH_TARGET_MIN,
      backgroundColor: 'transparent',
      color: tokens.fg1,
      fontFamily: 'Geist_400Regular',
      fontSize: 14,
      borderWidth: 0,
      borderRadius: 0,
      paddingVertical: SPACING.s8,
      paddingHorizontal: SPACING.s0,
    },
    subHabitRemoveButton: {
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addSubHabitButton: {
      minHeight: TOUCH_TARGET_MIN,
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 8,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: tokens.hairline,
      backgroundColor: tokens.bgElev,
    },
    addSubHabitText: {
      fontFamily: 'Geist_500Medium',
      fontSize: 14,
      color: tokens.fg2,
    },
  })
}
