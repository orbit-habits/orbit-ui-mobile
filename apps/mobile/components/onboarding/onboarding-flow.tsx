import { IconButton } from '@/components/ui/icon-button'
import { SPACING } from '@orbit/shared/theme'
import { useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { I18nManager, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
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
  getOnboardingDisplayStep,
  getOnboardingDisplayTotal,
  getOnboardingCompleteCopy,
  getHabitPhraseTitle,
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
  type ShellDestinationId,
  type ShellDestinationPath,
} from '@orbit/shared/utils'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { FlowShell } from '@/components/shell/flow-shell'
import { Shell412 } from '@/components/shell/shell-412'
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { DESTINATION_ICONS, SHELL_DESTINATION_IDS, SHELL_DESTINATION_PATHS } from '@orbit/shared/utils'
import { DestinationIcon } from '@/components/navigation/destination-icon'
import { ErrorState } from '@/components/ui/error-state'
import { ActionRow } from '@/components/ui/action-row'
import { ArrowLeft, RefreshCw } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { useGuidedStepsHandoff } from './use-guided-steps-handoff'
import { NativeDialog } from '@/components/ui/native-dialog'
import { useOnboardingSuggestion } from '@/hooks/use-onboarding-suggestion'
import { useProfile } from '@/hooks/use-profile'
import { usePushNotifications } from '@/hooks/use-push-notifications'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { accountTimezoneDependency, isQueuedResult } from '@/lib/offline-mutations'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { useUIStore } from '@/stores/ui-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { OnboardingProStep, type OnboardingProExit } from './onboarding-pro-step'
import { setOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { getAccountGeneration } from '@/lib/session-epoch'
import { getAccountId } from '@/lib/account-scope'
import { OnboardingComplete } from './onboarding-complete'
import { OnboardingStepStage } from './onboarding-step-stage'
import { OnboardingCreateHabit } from './onboarding-create-habit'
import { OnboardingRemind } from './onboarding-remind'
import { OnboardingWelcome } from './onboarding-welcome'
import { useOnboardingActions, useOnboardingIsLive } from './onboarding-actions-context'
import { GuidedOnboardingFlow, type GuidedOnboardingProps } from './guided-onboarding-flow'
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

function FlowActions({ primary, secondary, reason }: Readonly<{ primary: ReactNode; secondary?: ReactNode; reason?: ReactNode }>) { return <View style={styles.actions}><ActionRow>{secondary}{primary}</ActionRow>{reason}</View> }

function DoneTabBar({ onSelect }: Readonly<{ onSelect: (id: string) => void }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <BottomTabBar activeId="hoje" label={t('nav.mainNavigation')} onSelect={onSelect}
    items={SHELL_DESTINATION_IDS.map((id) => ({ id, label: t(DESTINATION_ICONS[id].labelKey), icon: ({ active }) => <DestinationIcon destination={id} active={active} color={active ? tokens.primary : tokens.fg3} /> }))} />
}

function DoneScroll({ children }: Readonly<{ children: ReactNode }>) {
  const { width } = useWindowDimensions()
  const clearance = useShellScrollerClearance()
  return <ScrollView style={styles.doneScroll} contentContainerStyle={[styles.done, { maxWidth: width >= 1024 ? 560 : 440 }, { paddingBottom: clearance }]}>{children}</ScrollView>
}

function proStepFrame(body: ReactNode, footer: ReactNode) {
  return <View style={styles.doneScroll}><DoneScroll>{body}</DoneScroll>{footer ? <View style={styles.doneFooter}>{footer}</View> : null}</View>
}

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

function DecisionContent(props: Readonly<OnboardingDecisionProps>) {
  if (props.step === ONBOARDING_WHAT_STEP) return <OnboardingWelcome sentence={props.sentence} marks={props.marks} onChange={props.onSentence} />
  if (props.step === ONBOARDING_WHEN_STEP) return <OnboardingCreateHabit title={getHabitPhraseTitle(props.sentence, props.locale)} emoji={props.emoji} schedule={props.schedule} proposed={props.proposed} correcting={props.correcting} canSaveRepeatWeeks={props.isLive} atLimit={props.atLimit} allowance={props.allowance} allowancePeriod={props.allowancePeriod} onCorrect={props.onCorrect} onToggleDay={props.onToggleDay} onTimeChange={props.onTime} onModeChange={props.onMode} onFrequencyUnitChange={props.onFrequencyUnit} onQuantityChange={props.onQuantity} onIntervalWeeksChange={props.onIntervalWeeks} />
  return <OnboardingRemind state={props.reminderState} title={props.createdTitle} dueTime={props.dueTime} isLive={props.isLive} />
}

function DecisionAction(props: Readonly<OnboardingDecisionProps>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const decisionPending = props.reminderDecision !== 'idle'
  const allowing = props.reminderDecision === 'allowing'
  const declining = props.reminderDecision === 'declining'
  if (props.step === ONBOARDING_WHAT_STEP) {
    const empty = !props.sentence.trim()
    const reason = t('onboarding.flow.what.continueReason')
    return <FlowActions primary={<>
      <PillButton disabled={empty} hint={empty ? reason : undefined} onClick={props.onContinueWhat}>{t('onboarding.flow.continue')}</PillButton>
    </>} reason={empty ? <Text style={[styles.reason, { color: tokens.fg3 }]}>{reason}</Text> : null} secondary={!props.isLive ? <>
      {/* eslint-disable-next-line local/max-button-words -- The granted onboarding drawing uses this account action label. */}
      <PillButton variant="ghost" onClick={props.onAccount}>{t('onboarding.flow.what.haveAccount')}</PillButton>
    </> : undefined} />
  }
  if (props.step === ONBOARDING_WHEN_STEP) return <PillButton loading={props.creating} onClick={props.onSave}>{t(`onboarding.flow.${props.createFailed ? 'retry' : 'create'}`)}</PillButton>
  if (props.reminderState === 'ask') return <FlowActions primary={<PillButton disabled={declining} loading={allowing} onClick={props.onAllow}>{t('onboarding.flow.remind.allow')}</PillButton>} secondary={<PillButton variant="ghost" disabled={decisionPending} loading={declining} onClick={props.onContinueWithout}>{t('onboarding.flow.remind.deny')}</PillButton>} />
  if (props.reminderState === 'failed') return <FlowActions primary={<IconButton label={t('onboarding.flow.retry')} disabled={declining} loading={allowing} onClick={props.onAllow}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>} secondary={<PillButton variant="ghost" disabled={decisionPending} loading={declining} onClick={props.onContinueWithout}>{t('onboarding.flow.remind.continue')}</PillButton>} />
  if (props.reminderState === 'no-time' || props.reminderState === 'no-day') return <FlowActions primary={<PillButton loading={declining} onClick={props.onContinueWithout}>{t('onboarding.flow.remind.continue')}</PillButton>} secondary={<PillButton variant="ghost" disabled={decisionPending} onClick={props.onEditSchedule}>{t(props.reminderState === 'no-day' ? 'onboarding.flow.remind.setDays' : 'onboarding.flow.remind.setTime')}</PillButton>} />
  return <PillButton loading={declining} onClick={props.onContinueWithout}>{t('onboarding.flow.remind.continue')}</PillButton>
}

function FlowHeader({ step, onBack, onSkip }: Readonly<{ step: number; onBack?: () => void; onSkip?: () => void }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const displayStep = getOnboardingDisplayStep(step)
  return <View style={styles.header}>
    <View style={styles.headerStart}>
      {onBack && (step === ONBOARDING_WHEN_STEP || step === ONBOARDING_REMIND_STEP) ? <MotionPressable static accessibilityRole="button" accessibilityLabel={t('onboarding.flow.back')} onPress={onBack}
        style={({ pressed }) => [styles.back, pressed ? { backgroundColor: tokens.bgHover } : null]}>
        <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ transform: [{ translateX: I18nManager.isRTL ? -1 : 1 }, { scaleX: I18nManager.isRTL ? -1 : 1 }] }}>
          <ArrowLeft size={20} color={tokens.fg1} accessible={false} />
        </View>
      </MotionPressable> : null}
      <Text style={[styles.counter, { color: tokens.fg3 }]}>Orbit · <Text style={{ color: tokens.fg1 }}>{String(displayStep).padStart(2, '0')}</Text> / {String(getOnboardingDisplayTotal()).padStart(2, '0')}</Text><Text accessibilityLiveRegion="polite" style={styles.srOnly}>{t('onboarding.flow.step', { current: displayStep, total: getOnboardingDisplayTotal() })}</Text></View>
    <View style={{ flex: 1, minWidth: 0 }}><ActionRow>
      {onSkip ? <PillButton variant="ghost" size="sm" onClick={onSkip}>{t('onboarding.flow.skip')}</PillButton> : null}
    </ActionRow></View>
  </View>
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

interface StepsPhaseProps extends Omit<GuidedOnboardingProps, 'onBack' | 'onSkip'> {
  guided: boolean
  legacy: ReactNode
  resolvingDeferredPush: boolean
  habitCreated: boolean
  onStepBack: () => void
  onLeave: () => void
}

function StepsPhase({ guided, legacy, resolvingDeferredPush, habitCreated, onStepBack, onLeave, ...props }: Readonly<StepsPhaseProps>) {
  if (!guided) return legacy
  return <GuidedOnboardingFlow {...props} onBack={resolvingDeferredPush ? undefined : onStepBack} onSkip={habitCreated ? undefined : onLeave} />
}

/** `guided` is the flag `orbit_guided_flows`: the intro and the one-question flow replace the steps. */
export function OnboardingFlow({ finalStepOnly = false, guided = false }: Readonly<{ finalStepOnly?: boolean; guided?: boolean }>) {
  const { t, i18n } = useTranslation()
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
  const { isOnline } = useOffline()
  const [startedPastSteps] = useState(finalStepOnly || resumed !== null)
  const { handedOver, settle: settleStepsWindow, stepsStep } = useGuidedStepsHandoff({ guided, startedPastSteps, step })
  const end = useSavedEnd(isLive, actions.recordCompletion)
  const endRecorded = () => end.recorded() || profile?.hasCompletedOnboarding === true
  const read = useMemo(() => readHabitPhrase(sentence, locale), [locale, sentence])
  const { dueTime } = schedule
  const allowance = profile?.aiMessagesLimit ?? 5
  const atLimit = isLive && (profile?.aiMessagesUsed ?? 0) >= allowance
  useGuidedRunCompletion([guided, !resumed, step === ONBOARDING_DONE_STEP, Boolean(createdTitle)], onboardingUsedAiRead(suggestionState))

  function finishPhraseRead() {
    setPhraseReads((reads) => reads + 1)
    setStep(ONBOARDING_WHEN_STEP)
  }

  async function continueFromWhat(phrase: string, from: OnboardingSuggestionState = suggestionState) {
    if (!phrase.trim()) return
    const ask = { type: 'ask', phrase, schedule: clampOnboardingRepeatWeeks(buildOnboardingScheduleFromPhrase(phrase, locale, guided), isLive) } as const
    const { revision } = onboardingSuggestionReducer(from, ask)
    const requested = shouldRequestOnboardingSuggestion({ isLive, atLimit, available: suggestion.available })
    dispatchSuggestion(ask)
    finishPhraseRead()
    if (revision === from.revision) return
    if (!requested) { dispatchSuggestion({ type: 'drop' }); return }
    try {
      const result = await suggestion.mutateAsync({ title: phrase, language: locale })
      const proposal = buildOnboardingProposal(result, phrase, locale, guided)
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
    const accountId = getAccountId()
    const generation = getAccountGeneration()
    await actions.finishOnboarding(endRecorded())
    if (getAccountGeneration() !== generation) return
    if (resolvingDeferredPush) useOnboardingDraftStore.getState().reset()
    if (accountId !== null) await setOnboardingProPending(accountId, false)
    if (getAccountGeneration() !== generation) return
    setOverlayOpen(false)
    if (destination) router.navigate(destination)
  }

  function completeAndLeave(destination?: ShellDestinationPath) {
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
  if (step === ONBOARDING_PRO_STEP && handedOver) return <NativeDialog open={overlayOpen} title={t('upgrade.pitchTitle')} onOpenChange={(open) => { if (!open) completeAndLeave() }}><Shell412 tabBar={<DoneTabBar onSelect={(id) => completeAndLeave(SHELL_DESTINATION_PATHS[id as ShellDestinationId])} />}><OnboardingProStep ref={proStepRef} onFinish={finishAndLeave} frame={proStepFrame} /></Shell412></NativeDialog>
  if (step === ONBOARDING_DONE_STEP && handedOver) return <NativeDialog open={overlayOpen} title={t(`onboarding.flow.done.${getOnboardingCompleteCopy({ skipped, signedOut: !isLive, remindersOff, dueToday: createdDueToday, general: createdGeneral }).titleKey}`)} onOpenChange={(open) => { if (!open) completeAndLeave() }}><Shell412 tabBar={<DoneTabBar onSelect={(id) => void completeAndLeave(isLive ? SHELL_DESTINATION_PATHS[id as ShellDestinationId] : undefined)} />}><DoneScroll><OnboardingComplete createdHabit={createdTitle} emoji={emoji || resumed?.emoji || '◎'} remindersOff={remindersOff} skipped={skipped} signedOut={!isLive} continuesToPro={isLive && getCurrentPlan(profile) !== 'Pro'} dueToday={createdDueToday} general={createdGeneral} onFinish={() => void completeAndLeave()} /></DoneScroll></Shell412></NativeDialog>

  const decisionProps: OnboardingDecisionProps = { step, sentence, locale, marks: read.consumed, isLive, emoji: emoji || '◎', schedule, dueTime, proposed, correcting, atLimit, allowance, allowancePeriod: profile?.aiMessagesPeriod, createFailed, creating, suggestionPending: suggestionState.pending, phraseReads, reminderDecision, reminderState, createdTitle, onAccount: () => { useOnboardingDraftStore.getState().markOnboardingLocallyDone(); router.replace('/login') }, onSentence: (value) => { if (value !== sentence) dropOpenRead(); setSentence(value) }, onContinueWhat: () => void continueFromWhat(sentence), onStarter: chooseStarter, onCorrect: () => dispatchSuggestion({ type: 'correct' }), onToggleDay: (day) => editChoice({ kind: 'toggleDay', day }), onTime: (value) => editChoice({ kind: 'time', dueTime: value }), onMode: (mode) => editChoice({ kind: 'mode', mode }), onFrequencyUnit: (frequencyUnit) => editChoice({ kind: 'frequencyUnit', frequencyUnit }), onQuantity: (frequencyQuantity) => editChoice({ kind: 'quantity', frequencyQuantity }), onIntervalWeeks: (intervalWeeks) => editChoice({ kind: 'intervalWeeks', intervalWeeks }), onSave: () => void saveHabit(), onAllow: () => void allowReminders(), onContinueWithout: () => void continueWithoutReminders(), onEditSchedule: () => runStepTransition(() => setStep(ONBOARDING_WHEN_STEP)) }
  return <StepsPhase guided={guided} legacy={<NativeDialog open title={t('onboarding.flow.step', { current: getOnboardingDisplayStep(step), total: getOnboardingDisplayTotal() })} onOpenChange={(open) => { if (!open) runStepTransition(() => { if (resolvingDeferredPush) void finishDeferredPushRecovery(); else if (step > 0) setStep(step - 1) }) }}><FlowShell nav={false} header={<FlowHeader step={step} onBack={resolvingDeferredPush ? undefined : goBack} onSkip={createdId ? undefined : skip} />} action={<DecisionAction {...decisionProps} />} notice={createFailed ? <ErrorState message={t('onboarding.flow.createFailed')} /> : undefined}><View style={styles.content}><OnboardingStepStage step={step}><DecisionContent {...decisionProps} /></OnboardingStepStage>{suggestion.verification}</View></FlowShell></NativeDialog>} {...decisionProps} habitEmoji={emoji} emojiProposed={emojiProposed} onEmoji={(value) => editChoice({ kind: 'emoji', emoji: value })} completionPending={false} offline={!isOnline}
    notices={suggestion.verification} leaveFailed={leaveFailed} resolvingDeferredPush={resolvingDeferredPush} habitCreated={createdId !== null} onStepBack={goBack} onLeave={skip} step={stepsStep} windowOpen={handedOver} onWindowDismissed={settleStepsWindow} />
}

const styles = StyleSheet.create({ header: { alignItems: 'center', flexDirection: 'row', gap: 16, justifyContent: 'space-between', minHeight: 56, paddingHorizontal: SPACING.s12 }, headerStart: { alignItems: 'center', flexDirection: 'row', flexShrink: 0, gap: 8 }, back: { alignItems: 'center', borderRadius: 999, justifyContent: 'center', minHeight: 48, overflow: 'hidden', width: 48 }, counter: { fontFamily: 'GeistMono_500Medium', fontSize: 12, fontVariant: ['tabular-nums'], letterSpacing: 0.48 }, srOnly: { height: 1, opacity: 0, position: 'absolute', width: 1 }, content: { alignSelf: 'center', flexGrow: 1, justifyContent: 'center', maxWidth: 440, width: '100%' }, actions: { gap: 8 }, reason: { fontFamily: 'Geist_400Regular', fontSize: 14, textAlign: 'center' }, doneScroll: { flex: 1 }, doneFooter: { alignSelf: 'center', maxWidth: 440, paddingHorizontal: SPACING.s16, width: '100%' }, done: { alignSelf: 'center', flexGrow: 1, justifyContent: 'center', maxWidth: 440, paddingHorizontal: SPACING.s16, width: '100%' } })
