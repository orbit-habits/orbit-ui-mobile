import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { MAX_HABIT_INTERVAL_WEEKS, type FrequencyUnit } from '@orbit/shared/types/habit'
import {
  createAstraAllowanceTranslator,
  canRepeatOnboardingScheduleWeeks,
  getHabitPhraseTitle,
  getOnboardingScheduleMode,
  isOnboardingIntroScreen,
  ONBOARDING_INTRO_SCREENS,
  ONBOARDING_MODE_OPTIONS,
  ONBOARDING_STARTERS,
  ONBOARDING_UNIT_OPTIONS,
  onboardingBackTarget,
  onboardingGuidedPosition,
  onboardingModeDetailSteps,
  onboardingNeedsCadence,
  onboardingRunningStatusKey,
  onboardingStepAfterAnswer,
  sceneObjectOf,
  sceneObjectOfPhrase,
  type OnboardingIntroScreen,
  type OnboardingQuestionStep,
  type OnboardingScheduleMode,
  getOnboardingDisplayTotal,
  plainTitle,
} from '@orbit/shared/utils'
import { useGuidedRunTracking } from '@/hooks/use-guided-run-tracking'
import { createUseGuidedOnboardingNavigation } from '@orbit/shared/hooks'
import { PhraseField } from '@/components/habits/guided/phrase-field'
import { HabitEmojiSelector } from '@/components/habits/habit-form-fields/habit-emoji-selector'
import { Answers } from '@/components/kit/answers'
import { BelowPage } from '@/components/kit/below-page'
import { Desk } from '@/components/kit/desk'
import { HourRuler } from '@/components/kit/hour-ruler'
import { NumberStepper } from '@/components/kit/number-stepper'
import { Press } from '@/components/kit/press'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { FlowTop, TopBar } from '@/components/kit/top-bar'
import { useScreen } from '@/components/kit/use-screen'
import { useKeyboardOpen } from '@/lib/use-keyboard-open'
import { Ways } from '@/components/kit/ways'
import { ErrorText } from '@/components/kit/words'
import { usePaperTokens } from '@/components/kit/paper'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { FlowScreen } from '@/components/ui/flow-screen'
import { PillButton } from '@/components/ui/pill-button'
import { WeekdayPicker } from '@/components/ui/weekday-picker'
import { useTimeFormat } from '@/hooks/use-time-format'
import { createStyles as createFormStyles } from '@/components/habits/habit-form-fields/styles'
import { useAppTheme } from '@/lib/use-app-theme'
import { KIT_FONT_SCALE, createTokensV2, kitType } from '@/lib/theme'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import type { OnboardingDecisionProps } from './onboarding-flow'
import { OnboardingRemindScreen } from './onboarding-moments'
import { HabitSentence, useSentenceText } from './onboarding-sentence'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const WEEK_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
const WEEKDAYS: readonly string[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const STARTER_OBJECTS = ['glass', 'shoe', 'book', 'house'] as const
const WHAT_SCENE: SceneSpec = { act: 'system', options: { target: 'sky', size: 1.4, with: STARTER_OBJECTS.map((name, n) => ({ act: 'thing', options: { target: 'thing', name, n, size: 1.15, yaw: -0.3 } })) } }
const withObject = (object: string | undefined, act: SceneSpec): SceneSpec => ({ act: object ? 'prize' : 'system', options: object ? { target: 'sky', name: object, with: [act] } : { target: 'sky', size: 1.4, with: [act] }, flip: true })
const daysScene = (object: string | undefined) => withObject(object, { act: 'walk', options: { target: 'week-day', size: 0.42, high: 0.8, beat: 1.1 } })
const timeScene = (object: string | undefined) => withObject(object, { act: 'perch', options: { target: 'ruler-now', x: 0.5, size: 0.5 } })
const WHAT_SCENE_TYPING: SceneSpec = { act: 'system', options: { target: 'sky', size: 1.4 } }
const SHOW_CREATING_AFTER = 350
const TIME_NONE = 'none'
const DEFAULT_TIME = '08:00'
const useGuidedNavigation = createUseGuidedOnboardingNavigation({ useState })

export interface GuidedOnboardingProps extends OnboardingDecisionProps {
  /** The emoji of the habit: the one the model proposed or the one the person chose, or empty. */
  habitEmoji: string
  /** True while the emoji is the proposal of the model. A choice of the person clears it. */
  emojiProposed: boolean
  onEmoji: (emoji: string) => void
  completionPending: boolean
  offline: boolean
  /** The current shell notices: the create failure and the read verification. */
  notices: ReactNode
  /** Absent while a deferred push registration is recovered. */
  onBack?: () => void
  /** Leaves onboarding. Absent once the habit exists. */
  onSkip?: () => void
  /** The close after Create did not save the habit. The remind step states it with its own failure. */
  leaveFailed: boolean
  /** The window stays open while the flow runs. */
  open: boolean
  /** The end of the flow, in the same window: the done screen or the Pro step. It replaces the questions. */
  ended: ReactNode
  onEndedDismiss: () => void
}

type Translate = ReturnType<typeof useTranslation>['t']

function useAfter(on: boolean, milliseconds: number) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!on) return
    const timer = setTimeout(() => setLate(true), milliseconds)
    return () => { clearTimeout(timer); setLate(false) }
  }, [on, milliseconds])
  return on && late
}

const guide = (object: string | undefined, looks: readonly unknown[] = []): SceneSpec => ({ act: 'guide', options: { target: 'sky', name: object ?? '', looks } })

function Starter({ label, index, onPress }: Readonly<{ label: string; index: number; onPress: () => void }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('thing', index)
  const { small } = useScreen()
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.starter}>
      <View ref={anchor} collapsable={false} style={styles.object} />
      <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.note, small && styles.smallLabel, { color: tokens.fg2 }]}>{label}</Text>
    </Press>
  )
}

function Starters({ props, t }: Readonly<{ props: GuidedOnboardingProps; t: Translate }>) {
  const keyboardOpen = useKeyboardOpen()
  const { small } = useScreen()
  if (keyboardOpen && small) return null
  return (
    <View style={styles.starters}>
      {ONBOARDING_STARTERS.map((key, index) => <Starter key={key} index={index} label={t(`onboarding.flow.what.starterLabels.${key}`)} onPress={() => props.onStarter(t(`onboarding.flow.what.starters.${key}`))} />)}
    </View>
  )
}

function WhatScreen({ props, top, t }: Readonly<{ props: GuidedOnboardingProps; top: ReactNode; t: Translate }>) {
  const [hint, setHint] = useState<string | undefined>()
  const [focusRequest, setFocusRequest] = useState(0)
  const submit = () => {
    if (!props.sentence.trim()) { setHint(t('onboarding.flow.what.continueReason')); setFocusRequest((request) => request + 1); return }
    props.onContinueWhat()
  }
  const keyboardOpen = useKeyboardOpen()
  const { small } = useScreen()
  const scene = keyboardOpen && small ? WHAT_SCENE_TYPING : WHAT_SCENE
  const ways = <>
    <PillButton onClick={submit}>{t('onboarding.flow.continue')}</PillButton>
    {props.isLive ? null : (
      <PillButton variant="ghost" onClick={props.onAccount}>{t('onboarding.flow.what.haveAccount')}</PillButton>
    )}
  </>
  return (
    <SentenceScreen top={top} scene={scene} title={t('onboarding.flow.guided.what.question')}
      desk={<Desk note={props.offline ? t('habits.flow.orbit.offline') : undefined} ways={ways}>
        <Starters props={props} t={t} />
        <PhraseField label={plainTitle(t('onboarding.flow.guided.what.question'))} value={props.sentence} placeholder={t('onboarding.flow.what.placeholder')} maxLength={100} hint={hint}
          marks={props.marks} marksLabel={t('onboarding.flow.what.marksLabel')} focusRequest={focusRequest}
          onChange={(value) => { setHint(undefined); props.onSentence(value) }} />
      </Desk>} />
  )
}

function ModeDesk({ props, t, onMode }: Readonly<{ props: GuidedOnboardingProps; t: Translate; onMode: (mode: OnboardingScheduleMode) => void }>) {
  const current = props.schedule.isGeneral ? null : getOnboardingScheduleMode(props.schedule)
  return <Desk><Answers label={t('onboarding.flow.when.scheduleMode')} value={current} options={ONBOARDING_MODE_OPTIONS.map((mode) => ({ value: mode, label: t(`onboarding.flow.guided.mode.${mode}`) }))} onChange={onMode} /></Desk>
}

function DaysDesk({ props, t, onDone }: Readonly<{ props: GuidedOnboardingProps; t: Translate; onDone: () => void }>) {
  const setDays = (target: readonly string[]) => {
    for (const day of DAYS) if (props.schedule.days.includes(day) !== target.includes(day)) props.onToggleDay(day)
  }
  const every = props.schedule.days.length === DAYS.length
  const weekdays = props.schedule.days.length === WEEKDAYS.length && WEEKDAYS.every((day) => props.schedule.days.includes(day))
  return (
    <Desk note={t('onboarding.flow.when.daysLabel')} ways={<PillButton onClick={onDone}>{t('onboarding.flow.continue')}</PillButton>}>
      <WeekdayPicker label={t('onboarding.flow.when.daysLabel')} days={props.schedule.days} onToggleDay={props.onToggleDay}
        dayOptions={WEEK_ORDER.map((day) => ({ value: day, label: t(`onboarding.flow.when.days.${day.toLowerCase()}`), accessibleLabel: t(`onboarding.flow.when.daysLong.${day.toLowerCase()}`) }))} />
      <Answers label={t('onboarding.flow.when.daysLabel')} value={every ? 'every' : weekdays ? 'weekdays' : null}
        options={[{ value: 'every', label: t('onboarding.flow.guided.days.everyDay') }, { value: 'weekdays', label: t('onboarding.flow.guided.days.weekdays') }]}
        onChange={(value) => setDays(value === 'every' ? DAYS : WEEKDAYS)} />
      {canRepeatOnboardingScheduleWeeks(props.schedule, props.isLive) ? (
        <NumberStepper value={props.schedule.intervalWeeks} min={1} max={MAX_HABIT_INTERVAL_WEEKS} lessLabel={t('onboarding.flow.when.intervalLess')} moreLabel={t('onboarding.flow.when.intervalMore')}
          unit={t('onboarding.flow.when.interval', { count: props.schedule.intervalWeeks })} onChange={props.onIntervalWeeks} />
      ) : null}
    </Desk>
  )
}

function CountDesk({ props, t, kind, onDone }: Readonly<{ props: GuidedOnboardingProps; t: Translate; kind: 'quantity' | 'interval'; onDone: () => void }>) {
  const count = props.schedule.frequencyQuantity ?? 1
  const unit = props.schedule.frequencyUnit ?? (kind === 'quantity' ? 'Week' : 'Day')
  const word = kind === 'quantity' ? t(`onboarding.flow.when.quantityUnit.${unit.toLowerCase()}`, { count }) : undefined
  return (
    <Desk note={t(`onboarding.flow.guided.${kind}.question`)} ways={<PillButton onClick={onDone}>{t('onboarding.flow.continue')}</PillButton>}>
      <NumberStepper value={count} min={1} unit={word} onChange={props.onQuantity}
        lessLabel={t(kind === 'quantity' ? 'onboarding.flow.when.quantityLess' : 'onboarding.flow.when.frequencyLess')}
        moreLabel={t(kind === 'quantity' ? 'onboarding.flow.when.quantityMore' : 'onboarding.flow.when.frequencyMore')} />
      <Answers<FrequencyUnit> label={t('onboarding.flow.when.frequencyUnitLabel')} value={unit}
        options={ONBOARDING_UNIT_OPTIONS.map((value) => ({ value, label: t(`onboarding.flow.when.units.${value.toLowerCase()}`) }))} onChange={props.onFrequencyUnit} />
    </Desk>
  )
}

function TimeDesk({ props, t, onDone }: Readonly<{ props: GuidedOnboardingProps; t: Translate; onDone: () => void }>) {
  const { displayTime, hourCycle } = useTimeFormat()
  const times = ['08:00', '14:00', '20:00']
  const chosen = props.schedule.dueTime
  return (
    <Desk note={t('onboarding.flow.when.timeLabel')} ways={<PillButton onClick={onDone}>{t('onboarding.flow.continue')}</PillButton>}>
      <HourRuler value={chosen || DEFAULT_TIME} label={t('onboarding.flow.guided.time.freeLabel')} uses12HourClock={hourCycle === 'h12'} formatTime={displayTime} onChange={props.onTime} />
      <Answers label={t('onboarding.flow.guided.time.question')} value={chosen === '' ? TIME_NONE : chosen}
        options={[...times.map((time) => ({ value: time, label: displayTime(time) })), { value: TIME_NONE, label: t('onboarding.flow.guided.time.none') }]}
        onChange={(value) => props.onTime(value === TIME_NONE ? '' : value)} />
    </Desk>
  )
}

function SummaryNotes({ props, t }: Readonly<{ props: GuidedOnboardingProps; t: Translate }>) {
  const locale = useTranslation().i18n.language
  const limit = createAstraAllowanceTranslator(t, { aiMessagesPeriod: props.allowancePeriod }, locale)
  return (
    <>
      {props.atLimit ? <CapacityNotice message={limit('onboarding.flow.when.limit', { allowance: props.allowance })} /> : null}
      {props.createFailed ? <ErrorText>{t('onboarding.flow.createFailed')}</ErrorText> : null}
    </>
  )
}

function SummaryFoot({ props, t }: Readonly<{ props: GuidedOnboardingProps; t: Translate }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  const formStyles = useMemo(() => createFormStyles(tokens), [tokens])
  const { left, right } = useScreen()
  const { bottom } = useSafeAreaInsets()
  return (
    <View style={{ paddingLeft: left, paddingRight: right, paddingBottom: Math.max(26, bottom + 8), paddingTop: 12, gap: 12 }}>
      <SummaryNotes props={props} t={t} />
      <Ways>
        <PillButton loading={props.creating} onClick={props.onSave}>{t(props.createFailed ? 'onboarding.flow.retry' : 'onboarding.flow.create')}</PillButton>
        <HabitEmojiSelector styles={formStyles} selectedEmoji={props.habitEmoji} proposed={props.emojiProposed} onSelect={props.onEmoji} />
      </Ways>
    </View>
  )
}

const INTRO_SCENES: Record<OnboardingIntroScreen, SceneSpec> = {
  talk: { act: 'hello', options: { target: 'sky', size: 2.2, fy: 0.9 } },
  routine: { act: 'line', options: { target: 'sky' } },
  restart: { act: 'lift', options: { target: 'sky' } },
}

function IntroScreen({ screen, t, onNext, onSkip, onBack }: Readonly<{ screen: OnboardingIntroScreen; t: Translate; onNext: () => void; onSkip: () => void; onBack?: () => void }>) {
  const ways = <>
    <PillButton onClick={onNext}>{t('onboarding.flow.continue')}</PillButton>
    <PillButton variant="ghost" onClick={onSkip}>{t('onboarding.flow.guided.intro.skip')}</PillButton>
  </>
  const top = onBack ? <TopBar onBack={onBack} backLabel={t('onboarding.flow.back')} /> : null
  return <MomentScreen top={top} paper={screen === 'restart' ? 'moment' : 'page'} max={46} title={t(`onboarding.flow.guided.intro.${screen}.title`)} line={t(`onboarding.flow.guided.intro.${screen}.body`)} ways={ways} scene={INTRO_SCENES[screen]} />
}

/** The guided onboarding: the intro, the sentence of the first habit and the reminder, then its end in the same window. The state, the requests and the reminder logic stay in `OnboardingFlow`. */
export function GuidedOnboardingFlow(props: Readonly<GuidedOnboardingProps>) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'pt-BR' ? 'pt-BR' : 'en'
  const { navigation, introRun, go, backAction } = useGuidedNavigation({ step: props.step, phraseReads: props.phraseReads, proposed: props.proposed, readIntroSeen: () => useOnboardingDraftStore.getState().introSeen, readNeedsCadence: () => onboardingNeedsCadence(props.schedule, props.proposed) })
  const { view, cadencePath, editing } = navigation
  const object = sceneObjectOf(props.habitEmoji) ?? sceneObjectOfPhrase(props.sentence)
  const text = useSentenceText(props.schedule, getHabitPhraseTitle(props.sentence, locale))
  const showCreating = useAfter(props.creating, SHOW_CREATING_AFTER)
  const toSummary = () => go('summary', 1, { editing: false, walking: false })
  const answered = (step: OnboardingQuestionStep) => {
    const next = onboardingStepAfterAnswer(getOnboardingScheduleMode(props.schedule), step, navigation.walking)
    if (next !== 'summary') go(next, 1)
    else if (navigation.walking) go('time', 1)
    else toSummary()
  }
  const answerMode = (mode: OnboardingScheduleMode) => {
    props.onMode(mode)
    const steps = onboardingModeDetailSteps(mode)
    const path: OnboardingQuestionStep[] = ['mode', ...steps, 'time']
    if (editing) go(steps[0] ?? 'summary', 1, { walking: true })
    else go(steps[0] ?? 'time', 1, { walking: true, cadencePath: path })
  }
  const leaveIntro = () => {
    useOnboardingDraftStore.getState().markIntroSeen()
    go('what', 1)
  }
  const nextIntro = (screen: OnboardingIntroScreen) => {
    const next = ONBOARDING_INTRO_SCREENS[ONBOARDING_INTRO_SCREENS.indexOf(screen) + 1]
    if (next) go(next, 1)
    else leaveIntro()
  }
  const back = backAction(onboardingBackTarget(navigation, introRun), props.onBack)
  const close = props.onSkip ?? props.onContinueWithout
  const intro = isOnboardingIntroScreen(view)
  useGuidedRunTracking('onboarding', view, getOnboardingDisplayTotal())
  const timeSeededFor = useRef<string | null>(null)
  useEffect(() => {
    if (view !== 'time' || editing || timeSeededFor.current === props.sentence) return
    timeSeededFor.current = props.sentence
    if (!props.schedule.dueTime) props.onTime(DEFAULT_TIME)
  }, [view, editing]) // eslint-disable-line react-hooks/exhaustive-deps -- seeds the hour once for each phrase, when the step opens
  const progress = intro ? { position: 1, total: 1 } : onboardingGuidedPosition(view, cadencePath)
  const top = <FlowTop position={1} total={1} progressLabel={t('habits.flow.progress', progress)} backLabel={t('onboarding.flow.back')} closeLabel={t('onboarding.flow.skip')} onBack={back} onClose={close} />
  const open = (step: OnboardingQuestionStep) => go(step, 1, { editing: true, walking: false })
  const sentence = <HabitSentence view={view} schedule={props.schedule} text={text} proposed={props.proposed} onOpen={open} />
  const statusKey = onboardingRunningStatusKey(props)
  const status = props.offline ? t('habits.flow.orbit.offline') : statusKey ? t(statusKey) : undefined
  const screen = (() => {
    if (props.ended) return props.ended
    if (intro) return <IntroScreen screen={view} t={t} onNext={() => nextIntro(view)} onSkip={leaveIntro} onBack={back} />
    if (showCreating) return <MomentScreen title={t('onboarding.flow.guided.creating')} max={34} scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }} />
    if (view === 'what') return <WhatScreen props={props} top={top} t={t} />
    if (view === 'remind') return <OnboardingRemindScreen props={props} top={top} t={t} onEdit={(step) => { go(view, 1, { pendingEdit: step }); props.onEditSchedule() }} />
    if (view === 'summary') {
      return <SentenceScreen top={top} scene={object ? { act: 'beside', options: { target: 'sky', name: object, thing: 2.3, size: 1.35 } } : guide(undefined)} sentence={sentence} desk={<SummaryFoot props={props} t={t} />} />
    }
    const desks: Record<string, ReactNode> = {
      mode: <ModeDesk props={props} t={t} onMode={answerMode} />,
      days: <DaysDesk props={props} t={t} onDone={() => answered('days')} />,
      quantity: <CountDesk props={props} t={t} kind="quantity" onDone={() => answered('quantity')} />,
      interval: <CountDesk props={props} t={t} kind="interval" onDone={() => answered('interval')} />,
      time: <TimeDesk props={props} t={t} onDone={toSummary} />,
    }
    const scenes: Record<string, SceneSpec> = {
      mode: guide(object, [['answer', 0.4, 0.5, 0], ['answer', 0.4, 0.5, 2]]),
      days: daysScene(object),
      quantity: guide(object, [['answer', 0.5, 0.5, 0]]),
      interval: guide(object, [['answer', 0.5, 0.5, 1]]),
      time: timeScene(object),
    }
    return <SentenceScreen top={top} scene={scenes[view]} sentence={sentence} desk={desks[view]} />
  })()
  const body = (
    <View testID="question-flow" accessibilityLabel={status} style={styles.flow}>
      {screen}
      {props.leaveFailed && view !== 'remind' && !props.ended ? <BelowPage><ErrorText>{t('onboarding.flow.completionFailed')}</ErrorText></BelowPage> : null}
      {props.notices ? <BelowPage>{props.notices}</BelowPage> : null}
    </View>
  )
  return (
    <FlowScreen presentation={props.isLive ? 'overlay' : 'route'} label={t('onboarding.flow.guided.screenLabel')} open={props.open} onDismiss={props.ended ? props.onEndedDismiss : back ?? close}>
      {body}
    </FlowScreen>
  )
}

const styles = StyleSheet.create({
  flow: { flex: 1 },
  starters: { flexDirection: 'row', gap: 4 },
  starter: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 48, alignItems: 'center', justifyContent: 'flex-end', gap: 4, minHeight: 92 },
  smallLabel: { fontSize: 12 },
  object: { alignSelf: 'stretch', height: 58 },
})
