import { useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { FrequencyUnit } from '@orbit/shared/types/habit'
import { API } from '@orbit/shared/api'
import {
  buildOnboardingHabitInput,
  buildOnboardingScheduleFromPhrase,
  buildOnboardingProposal,
  clampOnboardingRepeatWeeks,
  getClientTimeZone,
  getOnboardingDisplayTotal,
  isOnboardingHabitDueToday,
  onboardingScheduleFromSaved,
  resumeOnboardingFromDraft,
  ONBOARDING_DONE_STEP,
  ONBOARDING_PRO_STEP,
  getCurrentPlan,
  ONBOARDING_REMIND_STEP,
  ONBOARDING_WHAT_STEP,
  ONBOARDING_WHEN_STEP,
  readHabitPhrase,
  shouldRequestOnboardingSuggestion,
  createOnboardingSuggestionState,
  onboardingSuggestionReducer,
  onboardingUsedAiRead,
  type OnboardingPersonEdit,
  type OnboardingSuggestionState,
  type OnboardingRemindState,
  type OnboardingSchedule,
  type OnboardingScheduleMode,
  type AstraAllowance,
} from '@orbit/shared/utils'
import { useOnboardingSuggestion } from '@/hooks/use-onboarding-suggestion'
import { useProfile } from '@/hooks/use-profile'
import { usePushNotifications } from '@/hooks/use-push-notifications'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { accountTimezoneDependency, isQueuedResult } from '@/lib/offline-mutations'
import { useUIStore } from '@/stores/ui-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { OnboardingProStep, type OnboardingProExit } from './onboarding-pro-step'
import { setOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { getAccountGeneration } from '@/lib/session-epoch'
import { getAccountId } from '@/lib/account-scope'
import { OnboardingComplete } from './onboarding-complete'
import { useOnboardingActions, useOnboardingIsLive } from './onboarding-actions-context'
import { GuidedOnboardingFlow } from './guided-onboarding-flow'
import { useOffline } from '@/hooks/use-offline'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { captureError } from '@/lib/sentry'

function initialOnboardingStep(finalStepOnly: boolean, resolvingDeferredPush: boolean, resumed: boolean) {
  if (finalStepOnly) return ONBOARDING_PRO_STEP
  if (resumed) return ONBOARDING_DONE_STEP
  return resolvingDeferredPush ? ONBOARDING_REMIND_STEP : ONBOARDING_WHAT_STEP
}

type ReminderDecision = 'idle' | 'allowing' | 'declining'
interface SavedOnboardingHabit { sentence: string; emoji: string; schedule: OnboardingSchedule }

export interface OnboardingDecisionProps {
  step: number; sentence: string; locale: 'en' | 'pt-BR'; marks: ReturnType<typeof readHabitPhrase>['consumed']; isLive: boolean
  emoji: string; schedule: OnboardingSchedule; dueTime: string; proposed: boolean; correcting: boolean
  atLimit: boolean; allowance: number; allowancePeriod?: AstraAllowance['aiMessagesPeriod']; createFailed: boolean; creating: boolean
  suggestionPending: boolean; phraseReads: number; reminderDecision: ReminderDecision; reminderState: OnboardingRemindState; createdTitle: string
  onAccount: () => void; onSentence: (value: string) => void; onContinueWhat: () => void
  /** A starter fills the phrase and continues in one press. */
  onStarter: (value: string) => void
  onCorrect: () => void; onToggleDay: (day: string) => void
  onTime: (value: string) => void; onMode: (mode: OnboardingScheduleMode) => void; onFrequencyUnit: (unit: FrequencyUnit) => void
  onQuantity: (quantity: number) => void; onIntervalWeeks: (intervalWeeks: number) => void
  onSave: () => void; onAllow: () => void
  onContinueWithout: () => void; onEditSchedule: () => void
}

function useGuidedRunCompletion(conditions: readonly boolean[], usedAiRead: boolean) {
  const completed = conditions.every(Boolean)
  useLayoutEffect(() => {
    // WHY: a layout effect runs before the passive cleanup of the QuestionFlow this step unmounts, so its tracker reads a completed run, not an abandoned one. https://react.dev/reference/react/useLayoutEffect
    if (completed) captureGuidedFlowCompleted('onboarding', getOnboardingDisplayTotal(), usedAiRead)
  }, [completed, usedAiRead])
}

function useSavedEnd(isLive: boolean, recordCompletion: () => Promise<void>) {
  const sending = useRef<Promise<void> | null>(null)
  const recorded = useRef(false)
  async function save(accountId: string | null, generation: number) {
    if (!isLive || accountId === null || getAccountGeneration() !== generation) return
    sending.current ??= recordCompletion().then(() => { recorded.current = true }, (error: unknown) => { sending.current = null; captureError(error) })
    await setOnboardingProPending(accountId, true).catch(captureError)
  }
  return { save, recorded: () => recorded.current }
}

/** The first habit as one sentence: the intro, the sentence with its desk, the reminder, the end and the Pro step. */
export function OnboardingFlow({ finalStepOnly = false, covered = false }: Readonly<{ finalStepOnly?: boolean; covered?: boolean }>) {
  const { i18n } = useTranslation()
  const router = useRouter()
  const astraConversationOpen = useUIStore((state) => state.astraConversationOpen)
  const locale = i18n.language === 'pt-BR' ? 'pt-BR' : 'en'
  const actions = useOnboardingActions()
  const isLive = useOnboardingIsLive()
  const deferredPushFailure = useOnboardingDraftStore((state) => isLive && state.pushRegistrationFailed)
  const deferredHabit = useOnboardingDraftStore((state) => deferredPushFailure ? state.habits[0] : undefined)
  const [resolvingDeferredPush] = useState(deferredPushFailure)
  const [resumed] = useState(() => isLive ? null : resumeOnboardingFromDraft(useOnboardingDraftStore.getState().habits[0], new Date(), getClientTimeZone()))
  const { profile, refetch: refetchProfile } = useProfile({ enabled: isLive })
  const suggestion = useOnboardingSuggestion(isLive)
  const push = usePushNotifications()
  const [step, setStep] = useState(initialOnboardingStep(finalStepOnly, resolvingDeferredPush, resumed !== null))
  const [sentence, setSentence] = useState('')
  const [suggestionState, dispatchSuggestion] = useReducer(onboardingSuggestionReducer, undefined, () => createOnboardingSuggestionState(deferredHabit ? onboardingScheduleFromSaved(deferredHabit) : buildOnboardingScheduleFromPhrase('', locale)))
  const { schedule, emoji, emojiProposed, proposed, correcting } = suggestionState
  const [createdId, setCreatedId] = useState<string | null>(resolvingDeferredPush ? 'deferred' : null)
  const [createdTitle, setCreatedTitle] = useState(resumed?.title ?? deferredHabit?.title ?? '')
  const [savedHabit, setSavedHabit] = useState<SavedOnboardingHabit | null>(null)
  const [leaveFailed, setLeaveFailed] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createFailed, setCreateFailed] = useState(false)
  const [reminderState, setReminderState] = useState<OnboardingRemindState>(resolvingDeferredPush ? 'failed' : 'ask')
  const [remindersOff, setRemindersOff] = useState(false)
  const [createdDueToday, setCreatedDueToday] = useState(resumed?.dueToday ?? true)
  const [createdGeneral, setCreatedGeneral] = useState(resumed?.general ?? false)
  const [skipped, setSkipped] = useState(false)
  const [phraseReads, setPhraseReads] = useState(0)
  const [reminderDecision, setReminderDecision] = useState<ReminderDecision>('idle')
  const [overlayOpen, setOverlayOpen] = useState(true)
  const [destinationAfterPro, setDestinationAfterPro] = useState<string | undefined>()
  const proStepRef = useRef<OnboardingProExit>(null)
  const finishing = useRef(false)
  const { isOnline } = useOffline()
  const end = useSavedEnd(isLive, actions.recordCompletion)
  const endRecorded = () => end.recorded() || profile?.hasCompletedOnboarding === true
  const read = useMemo(() => readHabitPhrase(sentence, locale), [locale, sentence])
  const { dueTime } = schedule
  const allowance = profile?.aiMessagesLimit ?? 5
  const atLimit = isLive && (profile?.aiMessagesUsed ?? 0) >= allowance
  useGuidedRunCompletion([!resumed, step === ONBOARDING_DONE_STEP, Boolean(createdTitle)], onboardingUsedAiRead(suggestionState))

  function finishPhraseRead() {
    setPhraseReads((reads) => reads + 1)
    setStep(ONBOARDING_WHEN_STEP)
  }

  async function continueFromWhat(phrase: string, from: OnboardingSuggestionState = suggestionState) {
    if (!phrase.trim()) return
    const ask = { type: 'ask', phrase, schedule: clampOnboardingRepeatWeeks(buildOnboardingScheduleFromPhrase(phrase, locale, true), isLive) } as const
    const { revision } = onboardingSuggestionReducer(from, ask)
    const requested = shouldRequestOnboardingSuggestion({ isLive, atLimit, available: suggestion.available })
    dispatchSuggestion(ask)
    finishPhraseRead()
    if (revision === from.revision) return
    if (!requested) { dispatchSuggestion({ type: 'unread' }); return }
    try {
      const result = await suggestion.mutateAsync({ title: phrase, language: locale })
      const proposal = buildOnboardingProposal(result, phrase, locale, true)
      dispatchSuggestion({ type: 'answer', revision, proposal: { ...proposal, schedule: clampOnboardingRepeatWeeks(proposal.schedule, isLive) } })
    } catch {
      dispatchSuggestion({ type: 'fail', revision })
    }
  }

  function dropSuggestion(): OnboardingSuggestionState {
    dispatchSuggestion({ type: 'drop' })
    suggestion.cancel()
    return onboardingSuggestionReducer(suggestionState, { type: 'drop' })
  }

  function dropOpenRead() {
    if (suggestionState.pending) dropSuggestion()
  }

  function editChoice(edit: OnboardingPersonEdit) {
    dispatchSuggestion({ type: 'edit', edit })
  }

  function chooseStarter(phrase: string) {
    setSentence(phrase)
    const keepsOpenRead = suggestionState.pending && suggestionState.readPhrase === phrase
    void continueFromWhat(phrase, suggestionState.pending && !keepsOpenRead ? dropSuggestion() : suggestionState)
  }

  function resolveReminderState(): OnboardingRemindState {
    if (schedule.isGeneral) return 'no-day'
    if (!dueTime) return 'no-time'
    if (!push.isSupported) return 'unsupported'
    return push.permissionStatus === 'denied' && !push.permissionCanAskAgain ? 'refused' : 'ask'
  }

  async function saveHabit() {
    if (creating) return
    dropOpenRead()
    const intendedAccountId = getAccountId()
    const generation = getAccountGeneration()
    setCreating(true); setCreateFailed(false); setLeaveFailed(false)
    const input = buildOnboardingHabitInput({ sentence, locale, emoji, reminderEnabled: false, schedule })
    try {
      const accountProfile = isLive ? profile ?? (await refetchProfile()).data : undefined
      if (isLive && !accountProfile) throw new Error('Profile unavailable')
      const accountTimeZone = accountProfile?.timeZone ?? getClientTimeZone()
      let timezoneDependency: string | undefined
      if (isLive && accountProfile?.timeZone == null && accountTimeZone && accountTimeZone !== 'UTC') {
        const timezoneResult = await performQueuedApiMutation({ type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone, method: 'PUT', payload: { timeZone: accountTimeZone }, dedupeKey: 'profile-timezone-auto' })
        if (isQueuedResult(timezoneResult)) timezoneDependency = accountTimezoneDependency(timezoneResult.queuedMutationId)
      }
      if (createdId) await actions.updateHabit(createdId, { ...input, isGeneral: schedule.isGeneral, isFlexible: schedule.isFlexible }, ...(timezoneDependency ? [timezoneDependency] : []))
      else { const result = await actions.createHabit(input, ...(timezoneDependency ? [timezoneDependency] : [])); setCreatedId(result.id) }
      await end.save(intendedAccountId, generation)
      setCreatedTitle(input.title)
      setSavedHabit({ sentence, emoji, schedule })
      setCreatedDueToday(isOnboardingHabitDueToday(schedule, new Date(), accountTimeZone))
      setCreatedGeneral(schedule.isGeneral)
      setReminderState(resolveReminderState()); setStep(ONBOARDING_REMIND_STEP)
    } catch { setCreateFailed(true) } finally { setCreating(false) }
  }

  async function persistReminderDecision(enabled: boolean): Promise<boolean> {
    if (!createdId || !savedHabit || resolvingDeferredPush) return true
    const input = buildOnboardingHabitInput({ ...savedHabit, locale, reminderEnabled: enabled })
    try {
      await actions.updateHabit(createdId, input)
      return true
    } catch {
      setReminderState('failed')
      return false
    }
  }

  async function finishDeferredPushRecovery() {
    const generation = getAccountGeneration()
    if (getCurrentPlan(profile) === 'Pro') {
      await actions.finishOnboarding(endRecorded())
      if (getAccountGeneration() === generation) useOnboardingDraftStore.getState().reset()
      return
    }
    const accountId = getAccountId()
    if (accountId !== null) await setOnboardingProPending(accountId, true)
    if (getAccountGeneration() !== generation) return
    useOnboardingDraftStore.getState().reset()
    setStep(ONBOARDING_PRO_STEP)
  }

  async function allowReminders() {
    if (reminderDecision !== 'idle') return
    setReminderDecision('allowing')
    try {
      const outcome = await push.requestPermissionOutcome(isLive)
      if (outcome === 'granted') {
        if (resolvingDeferredPush) {
          await finishDeferredPushRecovery()
          return
        }
        if (!await persistReminderDecision(true)) return
        if (!isLive) actions.deferPushRegistration()
        setStep(ONBOARDING_DONE_STEP)
      }
      else if (await persistReminderDecision(false)) setReminderState(outcome)
    } finally {
      setReminderDecision('idle')
    }
  }
  async function continueWithoutReminders() {
    if (reminderDecision !== 'idle') return
    setReminderDecision('declining')
    setLeaveFailed(false)
    try {
      if (resolvingDeferredPush) {
        await finishDeferredPushRecovery()
        return
      }
      if (!await persistReminderDecision(false)) {
        setLeaveFailed(true)
        return
      }
      setRemindersOff(true)
      setStep(ONBOARDING_DONE_STEP)
    } finally {
      setReminderDecision('idle')
    }
  }
  function skip() { void end.save(getAccountId(), getAccountGeneration()); dropSuggestion(); setSkipped(true); setCreatedTitle(''); setStep(ONBOARDING_DONE_STEP) }

  async function finishAndLeave(destination = destinationAfterPro) {
    if (finishing.current) return
    finishing.current = true
    try {
      const accountId = getAccountId()
      const generation = getAccountGeneration()
      await actions.finishOnboarding(endRecorded())
      if (getAccountGeneration() !== generation) return
      if (resolvingDeferredPush) useOnboardingDraftStore.getState().reset()
      if (accountId !== null) await setOnboardingProPending(accountId, false)
      if (getAccountGeneration() !== generation) return
      setOverlayOpen(false)
      if (destination) router.navigate(destination)
    } finally {
      finishing.current = false
    }
  }

  function completeAndLeave(destination?: string) {
    if (step === ONBOARDING_PRO_STEP) { proStepRef.current?.exit(destination); return }
    if (isLive && step === ONBOARDING_DONE_STEP && getCurrentPlan(profile) !== 'Pro') { setDestinationAfterPro(destination); setStep(ONBOARDING_PRO_STEP); return }
    void finishAndLeave(destination)
  }

  function runStepTransition(transition: () => void) {
    if (step === ONBOARDING_REMIND_STEP && reminderDecision !== 'idle') return
    transition()
  }

  function goBack() {
    runStepTransition(() => { if (step > 0) setStep(step - 1) })
  }

  if (astraConversationOpen) return null
  const decisionProps: OnboardingDecisionProps = { step, sentence, locale, marks: read.consumed, isLive, emoji: emoji || '◎', schedule, dueTime, proposed, correcting, atLimit, allowance, allowancePeriod: profile?.aiMessagesPeriod, createFailed, creating, suggestionPending: suggestionState.pending, phraseReads, reminderDecision, reminderState, createdTitle, onAccount: () => { useOnboardingDraftStore.getState().markOnboardingLocallyDone(); router.replace('/login') }, onSentence: (value) => { if (value !== sentence) dropOpenRead(); setSentence(value) }, onContinueWhat: () => void continueFromWhat(sentence), onStarter: chooseStarter, onCorrect: () => dispatchSuggestion({ type: 'correct' }), onToggleDay: (day) => editChoice({ kind: 'toggleDay', day }), onTime: (value) => editChoice({ kind: 'time', dueTime: value }), onMode: (mode) => editChoice({ kind: 'mode', mode }), onFrequencyUnit: (frequencyUnit) => editChoice({ kind: 'frequencyUnit', frequencyUnit }), onQuantity: (frequencyQuantity) => editChoice({ kind: 'quantity', frequencyQuantity }), onIntervalWeeks: (intervalWeeks) => editChoice({ kind: 'intervalWeeks', intervalWeeks }), onSave: () => void saveHabit(), onAllow: () => void allowReminders(), onContinueWithout: () => void continueWithoutReminders(), onEditSchedule: () => runStepTransition(() => setStep(ONBOARDING_WHEN_STEP)) }
  const ended = step === ONBOARDING_PRO_STEP
    ? <OnboardingProStep ref={proStepRef} onFinish={finishAndLeave} onLeave={() => setOverlayOpen(false)} />
    : step === ONBOARDING_DONE_STEP
      ? <OnboardingComplete createdHabit={createdTitle} remindersOff={remindersOff} skipped={skipped} signedOut={!isLive} continuesToPro={isLive && getCurrentPlan(profile) !== 'Pro'} dueToday={createdDueToday} general={createdGeneral} onFinish={() => void completeAndLeave()} />
      : null
  return <GuidedOnboardingFlow {...decisionProps} habitEmoji={emoji} emojiProposed={emojiProposed} onEmoji={(value) => editChoice({ kind: 'emoji', emoji: value })} completionPending={false} offline={!isOnline}
    notices={suggestion.verification} leaveFailed={leaveFailed} onBack={resolvingDeferredPush ? undefined : goBack} onSkip={createdId === null ? skip : undefined}
    open={overlayOpen && !covered} ended={ended} onEndedDismiss={() => void completeAndLeave()} />
}
