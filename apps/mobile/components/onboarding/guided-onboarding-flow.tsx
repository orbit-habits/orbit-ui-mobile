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
  EVERY_DAY,
  HABIT_TIME_OPTIONS,
  isOnboardingIntroScreen,
  ONBOARDING_DEFAULT_TIME,
  ONBOARDING_INTRO_SCENES,
  ONBOARDING_MODE_OPTIONS,
  ONBOARDING_STARTERS,
  ONBOARDING_UNIT_OPTIONS,
  ONBOARDING_WHAT_SCENE,
  onboardingDaysChoice,
  onboardingDayToggles,
  onboardingNeedsCadence,
  onboardingRunningStatusKey,
  onboardingStepScene,
  sceneObjectOf,
  sceneObjectOfPhrase,
  type OnboardingIntroScreen,
  type OnboardingScheduleMode,
  getOnboardingDisplayTotal,
  plainTitle,
  type GuidedOnboardingCommonProps,
} from '@orbit/shared/utils'
import { useGuidedRunTracking } from '@/hooks/use-guided-run-tracking'
import { createUseAfterDelay, createUseGuidedOnboardingSteps, SHOW_CREATING_AFTER } from '@orbit/shared/hooks'
import { PhraseField } from '@/components/habits/guided/phrase-field'
import { HabitEmojiSelector } from '@/components/habits/habit-form-fields/habit-emoji-selector'
import { Answers } from '@/components/kit/answers'
import { BelowPage } from '@/components/kit/below-page'
import { Caption } from '@/components/kit/words'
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
import { OnboardingRemindScreen } from './onboarding-moments'
import { HabitSentence, useSentenceText } from './onboarding-sentence'

const WHAT_SCENE_TYPING: SceneSpec = { act: 'system', options: { target: 'sky', size: 1.4 } }
const TIME_NONE = 'none'
const useAfterDelay = createUseAfterDelay({ useState, useEffect })
const useGuidedSteps = createUseGuidedOnboardingSteps({ useState, useRef, useEffect })

export interface GuidedOnboardingProps extends GuidedOnboardingCommonProps {
  /** The window stays open while the flow runs. */
  open: boolean
  /** The end of the flow, in the same window: the done screen or the Pro step. It replaces the questions. */
  ended: ReactNode
  onEndedDismiss: () => void
}

type Translate = ReturnType<typeof useTranslation>['t']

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
  const scene = keyboardOpen && small ? WHAT_SCENE_TYPING : ONBOARDING_WHAT_SCENE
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
          onChange={(value) => { setHint(undefined); props.onSentence(value) }} onSubmit={submit} />
      </Desk>} />
  )
}

function ModeDesk({ props, t, onMode }: Readonly<{ props: GuidedOnboardingProps; t: Translate; onMode: (mode: OnboardingScheduleMode) => void }>) {
  const current = props.schedule.isGeneral ? null : getOnboardingScheduleMode(props.schedule)
  return <Desk><Answers label={t('onboarding.flow.when.scheduleMode')} value={current} options={ONBOARDING_MODE_OPTIONS.map((mode) => ({ value: mode, label: t(`onboarding.flow.guided.mode.${mode}`) }))} onChange={onMode} /></Desk>
}

function DaysDesk({ props, t, onDone }: Readonly<{ props: GuidedOnboardingProps; t: Translate; onDone: () => void }>) {
  return (
    <Desk note={t('onboarding.flow.when.daysLabel')} ways={<PillButton onClick={onDone}>{t('onboarding.flow.continue')}</PillButton>}>
      <WeekdayPicker label={t('onboarding.flow.when.daysLabel')} days={props.schedule.days} onToggleDay={props.onToggleDay}
        dayOptions={EVERY_DAY.map((day) => ({ value: day, label: t(`onboarding.flow.when.days.${day.toLowerCase()}`), accessibleLabel: t(`onboarding.flow.when.daysLong.${day.toLowerCase()}`) }))} />
      <Answers label={t('onboarding.flow.when.daysLabel')} value={onboardingDaysChoice(props.schedule.days)}
        options={[{ value: 'every', label: t('onboarding.flow.guided.days.everyDay') }, { value: 'weekdays', label: t('onboarding.flow.guided.days.weekdays') }]}
        onChange={(value) => { for (const day of onboardingDayToggles(props.schedule.days, value)) props.onToggleDay(day) }} />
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
  const chosen = props.schedule.dueTime
  return (
    <Desk note={t('onboarding.flow.when.timeLabel')} ways={<PillButton onClick={onDone}>{t('onboarding.flow.continue')}</PillButton>}>
      <HourRuler value={chosen || ONBOARDING_DEFAULT_TIME} label={t('onboarding.flow.guided.time.freeLabel')} uses12HourClock={hourCycle === 'h12'} formatTime={displayTime} onChange={props.onTime} />
      <Answers label={t('onboarding.flow.guided.time.question')} value={chosen === '' ? TIME_NONE : chosen}
        options={[...HABIT_TIME_OPTIONS.map((time) => ({ value: time, label: displayTime(time) })), { value: TIME_NONE, label: t('onboarding.flow.guided.time.none') }]}
        onChange={(value) => props.onTime(value === TIME_NONE ? '' : value)} />
    </Desk>
  )
}

function SummaryNotes({ props, t, status }: Readonly<{ props: GuidedOnboardingProps; t: Translate; status: string | undefined }>) {
  const locale = useTranslation().i18n.language
  const limit = createAstraAllowanceTranslator(t, { aiMessagesPeriod: props.allowancePeriod }, locale)
  return (
    <>
      {status ? <Caption>{status}</Caption> : null}
      {props.atLimit ? <CapacityNotice message={limit('onboarding.flow.when.limit', { allowance: props.allowance })} /> : null}
      {props.createFailed ? <ErrorText>{t('onboarding.flow.createFailed')}</ErrorText> : null}
    </>
  )
}

function SummaryFoot({ props, t, status }: Readonly<{ props: GuidedOnboardingProps; t: Translate; status: string | undefined }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  const formStyles = useMemo(() => createFormStyles(tokens), [tokens])
  const { left, right } = useScreen()
  const { bottom } = useSafeAreaInsets()
  return (
    <View style={{ paddingLeft: left, paddingRight: right, paddingBottom: Math.max(26, bottom + 8), paddingTop: 12, gap: 12 }}>
      <SummaryNotes props={props} t={t} status={status} />
      <Ways>
        <PillButton loading={props.creating} onClick={props.onSave}>{t(props.createFailed ? 'onboarding.flow.retry' : 'onboarding.flow.create')}</PillButton>
        <HabitEmojiSelector styles={formStyles} selectedEmoji={props.habitEmoji} proposed={props.emojiProposed} onSelect={props.onEmoji} />
      </Ways>
    </View>
  )
}

function IntroScreen({ screen, t, onNext, onSkip, onBack }: Readonly<{ screen: OnboardingIntroScreen; t: Translate; onNext: () => void; onSkip: () => void; onBack?: () => void }>) {
  const ways = <>
    <PillButton onClick={onNext}>{t('onboarding.flow.continue')}</PillButton>
    <PillButton variant="ghost" onClick={onSkip}>{t('onboarding.flow.guided.intro.skip')}</PillButton>
  </>
  const top = onBack ? <TopBar onBack={onBack} backLabel={t('onboarding.flow.back')} /> : null
  return <MomentScreen top={top} paper={screen === 'restart' ? 'moment' : 'page'} max={46} title={t(`onboarding.flow.guided.intro.${screen}.title`)} line={t(`onboarding.flow.guided.intro.${screen}.body`)} ways={ways} scene={ONBOARDING_INTRO_SCENES[screen]} />
}

/** The guided onboarding: the intro, the sentence of the first habit and the reminder, then its end in the same window. The state, the requests and the reminder logic stay in `OnboardingFlow`. */
export function GuidedOnboardingFlow(props: Readonly<GuidedOnboardingProps>) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'pt-BR' ? 'pt-BR' : 'en'
  const { view, go, progress, back, close, toSummary, answered, answerMode, leaveIntro, nextIntro, open } = useGuidedSteps({
    step: props.step, phraseReads: props.phraseReads, proposed: props.proposed, sentence: props.sentence, schedule: props.schedule,
    readIntroSeen: () => useOnboardingDraftStore.getState().introSeen, markIntroSeen: () => useOnboardingDraftStore.getState().markIntroSeen(),
    readNeedsCadence: () => onboardingNeedsCadence(props.schedule, props.proposed),
    onMode: props.onMode, onTime: props.onTime, onBack: props.onBack, onSkip: props.onSkip, onContinueWithout: props.onContinueWithout,
  })
  const object = sceneObjectOf(props.habitEmoji) ?? sceneObjectOfPhrase(props.sentence)
  const text = useSentenceText(props.schedule, getHabitPhraseTitle(props.sentence, locale))
  const showCreating = useAfterDelay(props.creating, SHOW_CREATING_AFTER)
  const intro = isOnboardingIntroScreen(view)
  useGuidedRunTracking('onboarding', view, getOnboardingDisplayTotal())
  const top = <FlowTop position={1} total={1} progressLabel={t('habits.flow.progress', progress)} backLabel={t('onboarding.flow.back')} closeLabel={t('onboarding.flow.skip')} onBack={back} onClose={close} />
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
      return <SentenceScreen top={top} scene={onboardingStepScene(view, object)} sentence={sentence} desk={<SummaryFoot props={props} t={t} status={status} />} />
    }
    const desks: Record<string, ReactNode> = {
      mode: <ModeDesk props={props} t={t} onMode={answerMode} />,
      days: <DaysDesk props={props} t={t} onDone={() => answered('days')} />,
      quantity: <CountDesk props={props} t={t} kind="quantity" onDone={() => answered('quantity')} />,
      interval: <CountDesk props={props} t={t} kind="interval" onDone={() => answered('interval')} />,
      time: <TimeDesk props={props} t={t} onDone={toSummary} />,
    }
    return <SentenceScreen top={top} scene={onboardingStepScene(view, object)} sentence={sentence} desk={desks[view]} />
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
