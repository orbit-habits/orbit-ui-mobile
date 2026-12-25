'use client'

import type { AstraAllowance } from '@orbit/shared/utils'

import { useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import { captureException } from '@sentry/nextjs'
import type { FrequencyUnit } from '@orbit/shared/types/habit'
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
} from '@orbit/shared/utils'
import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { useAppToast } from '@/hooks/use-app-toast'
import { useOnboardingSuggestion } from '@/hooks/use-onboarding-suggestion'
import { useProfile } from '@/hooks/use-profile'
import { updateTimezone } from '@/lib/actions/profile'
import { requestWebPushPermission, subscribeToPushNotifications, usePushNotificationPreferences } from '@/hooks/use-push-notification-preferences'
import { getOnboardingLoginUrl } from '@/lib/onboarding-login-route'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { getHeldAccountId } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { OnboardingProStep, type OnboardingProExit } from './onboarding-pro-step'
import { setOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { getAccountGeneration } from '@/lib/session-epoch'
import { OnboardingComplete } from './onboarding-complete'
import { useOnboardingActions, useOnboardingIsLive } from './onboarding-actions-context'
import { GuidedOnboardingFlow } from './guided-onboarding-flow'
import { useOffline } from '@/hooks/use-offline'
import { captureGuidedFlowCompleted } from '@/lib/posthog'

function initialOnboardingStep(finalStepOnly: boolean, resolvingDeferredPush: boolean, resumed: boolean) {
  if (finalStepOnly) return ONBOARDING_PRO_STEP
  if (resumed) return ONBOARDING_DONE_STEP
  return resolvingDeferredPush ? ONBOARDING_REMIND_STEP : ONBOARDING_WHAT_STEP
}

function DoneContent({ step, proContent, doneContent }: Readonly<{ step: number; proContent: ReactNode; doneContent: ReactNode }>) {
  return step === ONBOARDING_PRO_STEP ? proContent : doneContent
}

type ReminderDecision = 'idle' | 'allowing' | 'declining'
interface SavedOnboardingHabit { sentence: string; emoji: string; schedule: OnboardingSchedule }

export interface OnboardingDecisionProps {
  step: number
  sentence: string
  locale: 'en' | 'pt-BR'
  marks: ReturnType<typeof readHabitPhrase>['consumed']
  isLive: boolean
  emoji: string
  schedule: OnboardingSchedule
  dueTime: string
  proposed: boolean
  correcting: boolean
  atLimit: boolean
  allowancePeriod?: AstraAllowance['aiMessagesPeriod']
  allowance: number
  createFailed: boolean
  creating: boolean
  suggestionPending: boolean
  /** Counts the settled reads of the phrase. A phrase edited from the summary settles with no step change. */
  phraseReads: number
  reminderDecision: ReminderDecision
  reminderState: OnboardingRemindState
  createdTitle: string
  onAccount: () => void
  onSentence: (value: string) => void
  onContinueWhat: () => void
  /** A starter fills the phrase and continues in one press. */
  onStarter: (value: string) => void
  onCorrect: () => void
  onToggleDay: (day: string) => void
  onTime: (value: string) => void
  onMode: (mode: OnboardingScheduleMode) => void
  onFrequencyUnit: (unit: FrequencyUnit) => void
  onQuantity: (quantity: number) => void
  onIntervalWeeks: (intervalWeeks: number) => void
  onSave: () => void
  onAllow: () => void
  onContinueWithout: () => void
  onEditSchedule: () => void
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
  function record(): Promise<void> {
    sending.current ??= recordCompletion().then(() => { recorded.current = true }, (error: unknown) => { sending.current = null; throw error })
    return sending.current
  }
  function save(accountId: string | null) {
    if (!isLive || accountId === null) return
    setOnboardingProPending(accountId, true)
    void record().catch(captureException)
  }
  return { record, save, recorded: () => recorded.current }
}

const TITLE_OF_POPUP = '[data-onboarding-popup] h1, [data-onboarding-popup] [role="heading"]'

function firstFocus(): HTMLElement | true {
  return document.querySelector<HTMLElement>(TITLE_OF_POPUP) ?? true
}

export function OnboardingFlow({ finalStepOnly = false, onExit }: Readonly<{ finalStepOnly?: boolean; onExit?: () => void }>) {
  const t = useTranslations('onboarding.flow')
  const translate = useTranslations()
  const router = useRouter()
  const searchQuery = useSearchParams().toString()
  const loginUrl = getOnboardingLoginUrl(searchQuery)
  const locale = useLocale() === 'pt-BR' ? 'pt-BR' : 'en'
  const actions = useOnboardingActions()
  const { showPersistentError } = useAppToast()
  const isLive = useOnboardingIsLive()
  const end = useSavedEnd(isLive, actions.recordCompletion)
  const deferredPushFailure = useOnboardingDraftStore((state) => isLive && state.pushRegistrationFailed)
  const deferredHabit = useOnboardingDraftStore((state) => deferredPushFailure ? state.habits[0] : undefined)
  const [resolvingDeferredPush] = useState(deferredPushFailure)
  const [resumed] = useState(() => isLive ? null : resumeOnboardingFromDraft(useOnboardingDraftStore.getState().habits[0], new Date(), getClientTimeZone()))
  const { profile, refetch: refetchProfile } = useProfile({ enabled: isLive })
  const suggestion = useOnboardingSuggestion(isLive)
  const push = usePushNotificationPreferences()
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
  const completionInFlight = useRef(false)
  const [completionPending, setCompletionPending] = useState(false)
  const [overlayOpen, setOverlayOpen] = useState(true)
  const [destinationAfterPro, setDestinationAfterPro] = useState<string | undefined>()
  const proStepRef = useRef<OnboardingProExit>(null)
  const { isOnline } = useOffline()
  const modalId = `modal:${useId()}`
  const registerOpenOverlay = useUIStore((state) => state.registerOpenOverlay)
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)
  useEffect(() => {
    if (!overlayOpen) return
    registerOpenOverlay(modalId)
    return () => unregisterOpenOverlay(modalId)
  }, [modalId, overlayOpen, registerOpenOverlay, unregisterOpenOverlay])
  const read = useMemo(() => readHabitPhrase(sentence, locale), [locale, sentence])
  const { dueTime } = schedule
  useGuidedRunCompletion([!resumed, step === ONBOARDING_DONE_STEP, Boolean(createdTitle)], onboardingUsedAiRead(suggestionState))
  const allowance = profile?.aiMessagesLimit ?? 5
  const atLimit = isLive && (profile?.aiMessagesUsed ?? 0) >= allowance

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
    if (!push.supported) return 'unsupported'
    return push.permission === 'denied' ? 'refused' : 'ask'
  }

  async function saveHabit() {
    if (creating) return
    dropOpenRead()
    const intendedAccountId = getHeldAccountId()
    const generation = getAccountGeneration()
    setCreating(true)
    setCreateFailed(false)
    setLeaveFailed(false)
    const input = buildOnboardingHabitInput({ sentence, locale, emoji, reminderEnabled: false, schedule })
    try {
      const accountProfile = isLive ? profile ?? (await refetchProfile()).data : undefined
      if (isLive && !accountProfile) throw new Error('Profile unavailable')
      const accountTimeZone = accountProfile?.timeZone ?? getClientTimeZone()
      if (isLive && accountProfile?.timeZone == null && accountTimeZone && accountTimeZone !== 'UTC') {
        await updateTimezone({ timeZone: accountTimeZone }, intendedAccountId)
      }
      if (createdId) await actions.updateHabit(createdId, { ...input, isGeneral: schedule.isGeneral, isFlexible: schedule.isFlexible })
      else {
        const result = await actions.createHabit(input)
        setCreatedId(result.id)
      }
      if (getAccountGeneration() === generation) end.save(intendedAccountId)
      setCreatedTitle(input.title)
      setSavedHabit({ sentence, emoji, schedule })
      setCreatedDueToday(isOnboardingHabitDueToday(schedule, new Date(), accountTimeZone))
      setCreatedGeneral(schedule.isGeneral)
      setReminderState(resolveReminderState())
      setStep(ONBOARDING_REMIND_STEP)
    } catch {
      setCreateFailed(true)
    } finally {
      setCreating(false)
    }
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

  async function setReminderFailure(outcome: OnboardingRemindState) {
    if (await persistReminderDecision(false)) setReminderState(outcome)
  }

  async function showDone() {
    if (completionInFlight.current) return
    completionInFlight.current = true
    setCompletionPending(true)
    const generation = getAccountGeneration()
    try {
      if (!isLive) useOnboardingDraftStore.getState().markOnboardingLocallyDone()
      else if (getCurrentPlan(profile) !== 'Pro') {
        const accountId = getHeldAccountId()
        if (accountId !== null) setOnboardingProPending(accountId, true)
      } else await end.record()
      if (getAccountGeneration() === generation) setStep(ONBOARDING_DONE_STEP)
    } catch (error) {
      if (!reportsAccountChanged(error)) showPersistentError(t('completionFailed'), translate('errorScreen.reload'))
    } finally {
      completionInFlight.current = false
      setCompletionPending(false)
    }
  }

  async function allowSignedOutReminders() {
    const outcome = await requestWebPushPermission()
    if (outcome !== 'granted') {
      await setReminderFailure(outcome)
      return
    }
    if (!await persistReminderDecision(true)) return
    actions.deferPushRegistration()
    await showDone()
  }

  async function finishRegisteredReminders() {
    if (resolvingDeferredPush) {
      await finishDeferredPushRecovery()
      return
    }
    if (await persistReminderDecision(true)) await showDone()
  }

  async function allowLiveReminders() {
    const result = await subscribeToPushNotifications()
    if (result.status === 'registered') {
      await finishRegisteredReminders()
      return
    }
    const outcome = !result.supported ? 'unsupported' : result.status === 'denied' ? 'denied' : 'failed'
    await setReminderFailure(outcome)
  }

  async function allowReminders() {
    if (reminderDecision !== 'idle') return
    setReminderDecision('allowing')
    try {
      if (isLive) await allowLiveReminders()
      else await allowSignedOutReminders()
    } catch (error) {
      if (reportsAccountChanged(error)) return
      await setReminderFailure('failed')
    } finally {
      setReminderDecision('idle')
    }
  }

  async function finishDeferredPushRecovery() {
    if (getCurrentPlan(profile) === 'Pro') {
      await finishAndLeave()
      return
    }
    const accountId = getHeldAccountId()
    if (accountId !== null) setOnboardingProPending(accountId, true)
    useOnboardingDraftStore.getState().reset()
    setStep(ONBOARDING_PRO_STEP)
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
      await showDone()
    } catch (error) {
      if (!reportsAccountChanged(error)) throw error
    } finally {
      setReminderDecision('idle')
    }
  }

  async function skip() {
    if (completionInFlight.current) return
    end.save(getHeldAccountId())
    dropSuggestion()
    setSkipped(true)
    setCreatedTitle('')
    await showDone()
  }

  function runStepTransition(transition: () => void) {
    if (completionInFlight.current) return
    if (step === ONBOARDING_REMIND_STEP && reminderDecision !== 'idle') return
    transition()
  }

  function goBack() {
    runStepTransition(() => setStep(step - 1))
  }

  const decisionProps: OnboardingDecisionProps = { step, sentence, locale, marks: read.consumed, isLive, emoji: emoji || '◎', schedule, dueTime, proposed, correcting, atLimit, allowance, allowancePeriod: profile?.aiMessagesPeriod, createFailed, creating, suggestionPending: suggestionState.pending, phraseReads, reminderDecision, reminderState, createdTitle, onAccount: () => { useOnboardingDraftStore.getState().markOnboardingLocallyDone(); router.push(loginUrl) }, onSentence: (value) => { if (value !== sentence) dropOpenRead(); setSentence(value) }, onContinueWhat: () => void continueFromWhat(sentence), onStarter: chooseStarter, onCorrect: () => dispatchSuggestion({ type: 'correct' }), onToggleDay: (day) => editChoice({ kind: 'toggleDay', day }), onTime: (value) => editChoice({ kind: 'time', dueTime: value }), onMode: (mode) => editChoice({ kind: 'mode', mode }), onFrequencyUnit: (frequencyUnit) => editChoice({ kind: 'frequencyUnit', frequencyUnit }), onQuantity: (frequencyQuantity) => editChoice({ kind: 'quantity', frequencyQuantity }), onIntervalWeeks: (intervalWeeks) => editChoice({ kind: 'intervalWeeks', intervalWeeks }), onSave: () => void saveHabit(), onAllow: () => void allowReminders(), onContinueWithout: () => void continueWithoutReminders(), onEditSchedule: () => runStepTransition(() => setStep(ONBOARDING_WHEN_STEP)) }

  async function finishAndLeave(destination = destinationAfterPro) {
    const accountId = getHeldAccountId()
    const generation = getAccountGeneration()
    try {
      await actions.finishOnboarding(end.recorded() || profile?.hasCompletedOnboarding === true)
    } catch (error) {
      if (reportsAccountChanged(error) && step !== ONBOARDING_PRO_STEP) return
      throw error
    }
    if (getAccountGeneration() !== generation) return
    if (resolvingDeferredPush) useOnboardingDraftStore.getState().reset()
    if (accountId !== null) setOnboardingProPending(accountId, false)
    setOverlayOpen(false)
    onExit?.()
    if (destination) router.push(destination)
  }

  function completeAndLeave(destination?: string) {
    if (step === ONBOARDING_PRO_STEP) { proStepRef.current?.exit(destination); return }
    if (isLive && step < ONBOARDING_DONE_STEP && getCurrentPlan(profile) !== 'Pro') { void skip(); return }
    if (isLive && step === ONBOARDING_DONE_STEP && getCurrentPlan(profile) !== 'Pro') { setDestinationAfterPro(destination); setStep(ONBOARDING_PRO_STEP); return }
    void finishAndLeave(destination)
  }

  function closeOverlay() {
    runStepTransition(() => void completeAndLeave())
  }

  const overlay = step >= ONBOARDING_DONE_STEP ? (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <DoneContent step={step} proContent={<OnboardingProStep ref={proStepRef} onFinish={finishAndLeave} onLeave={() => { setOverlayOpen(false); onExit?.() }} />} doneContent={<OnboardingComplete createdHabit={createdTitle} remindersOff={remindersOff} skipped={skipped} signedOut={!isLive} continuesToPro={isLive && getCurrentPlan(profile) !== 'Pro'} dueToday={createdDueToday} general={createdGeneral} onFinish={() => completeAndLeave()} />} />
      <UpdateAvailableBanner modalId={modalId} inset={false} /><AppToastHost placement="modal" modalId={modalId} />
    </div>
  ) : (
    <GuidedOnboardingFlow {...decisionProps} habitEmoji={emoji} emojiProposed={emojiProposed} onEmoji={(value) => editChoice({ kind: 'emoji', emoji: value })} completionPending={completionPending} offline={!isOnline}
      notices={<><UpdateAvailableBanner modalId={modalId} inset={false} /><AppToastHost placement="modal" modalId={modalId} />{suggestion.verification}</>}
      leaveFailed={leaveFailed} onBack={resolvingDeferredPush ? undefined : goBack} onSkip={createdId === null ? () => void skip() : undefined} />
  )
  return <OrbitOverlayLayer active={overlayOpen}><Dialog.Root open={overlayOpen} modal disablePointerDismissal onOpenChange={(open) => { if (!open) closeOverlay() }}><Dialog.Portal><Dialog.Viewport className="z-modal fixed inset-0"><Dialog.Popup data-onboarding-popup="" initialFocus={firstFocus} aria-label={translate('onboarding.flow.guided.screenLabel')} className="fixed inset-0 flex flex-col overflow-hidden bg-[var(--bg)] pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]">{overlay}</Dialog.Popup></Dialog.Viewport></Dialog.Portal></Dialog.Root></OrbitOverlayLayer>
}
