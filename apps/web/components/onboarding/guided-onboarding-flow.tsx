'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { MAX_HABIT_INTERVAL_WEEKS, type FrequencyUnit } from '@orbit/shared/types/habit'
import {
  canRepeatOnboardingScheduleWeeks,
  getHabitPhraseTitle,
  getOnboardingScheduleMode,
  isValidReferralCode,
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
import { Desk } from '@/components/kit/desk'
import { HourRuler } from '@/components/kit/hour-ruler'
import { NumberStepper } from '@/components/kit/number-stepper'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { FlowTop, TopBar } from '@/components/kit/top-bar'
import { Ways } from '@/components/kit/ways'
import { Caption } from '@/components/kit/words'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { PillButton } from '@/components/ui/pill-button'
import { WeekdayPicker } from '@/components/ui/weekday-picker'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import type { OnboardingDecisionProps } from './onboarding-flow'
import { OnboardingBrand, OnboardingRemindScreen } from './onboarding-moments'
import { HabitSentence, useSentenceText } from './onboarding-sentence'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const WEEK_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
const WEEKDAYS: readonly string[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const STARTER_OBJECTS = ['glass', 'shoe', 'book', 'house'] as const
const WHAT_SCENE: SceneSpec = { act: 'system', options: { target: 'sky', size: 1.4, with: STARTER_OBJECTS.map((name, n) => ({ act: 'thing', options: { target: 'thing', name, n, size: 1.15, yaw: -0.3 } })) } }
const withObject = (object: string | undefined, act: SceneSpec): SceneSpec => ({ act: object ? 'prize' : 'system', options: object ? { target: 'sky', name: object, with: [act] } : { target: 'sky', size: 1.4, with: [act] }, flip: true })
const daysScene = (object: string | undefined) => withObject(object, { act: 'walk', options: { target: 'week-day', size: 0.42, high: 0.8, beat: 1.1 } })
const timeScene = (object: string | undefined) => withObject(object, { act: 'perch', options: { target: 'ruler-now', x: 0.5, size: 0.5 } })
const SHOW_CREATING_AFTER = 350
const useGuidedNavigation = createUseGuidedOnboardingNavigation({ useState })

export interface GuidedOnboardingProps extends OnboardingDecisionProps {
  /** The emoji of the habit: the one the model proposed or the one the person chose, or empty. */
  habitEmoji: string
  /** True while the emoji is the proposal of the model. A choice of the person clears it. */
  emojiProposed: boolean
  onEmoji: (emoji: string) => void
  completionPending: boolean
  offline: boolean
  /** The current shell notices: the update banner, the completion error and the read verification. */
  notices: ReactNode
  /** Absent while a deferred push registration is recovered. */
  onBack?: () => void
  /** Leaves onboarding. Absent once the habit exists. */
  onSkip?: () => void
  /** The close after Create did not save the habit. The remind step states it with its own failure. */
  leaveFailed: boolean
}

type Translate = ReturnType<typeof useTranslations>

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

function Starters({ props, t }: Readonly<{ props: GuidedOnboardingProps; t: Translate }>) {
  return (
    <div className="k-things">
      {ONBOARDING_STARTERS.map((key) => (
        <button key={key} type="button" className="k-thing" onClick={() => props.onStarter(t(`onboarding.flow.what.starters.${key}`))}>
          <i aria-hidden="true" data-scene="thing" />{t(`onboarding.flow.what.starterLabels.${key}`)}
        </button>
      ))}
    </div>
  )
}

function WhatScreen({ props, top, t }: Readonly<{ props: GuidedOnboardingProps; top: ReactNode; t: Translate }>) {
  const [hint, setHint] = useState<string | undefined>()
  const [focusRequest, setFocusRequest] = useState(0)
  const submit = () => {
    if (!props.sentence.trim()) { setHint(t('onboarding.flow.what.continueReason')); setFocusRequest((request) => request + 1); return }
    props.onContinueWhat()
  }
  const scene = WHAT_SCENE
  const ways = <>
    <PillButton onClick={submit}>{t('onboarding.flow.continue')}</PillButton>
    {props.isLive ? null : (
      // eslint-disable-next-line local/max-button-words -- The granted onboarding drawing uses this account action label.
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
  return <Desk><Answers label={t('onboarding.flow.when.scheduleMode')} value={current} options={ONBOARDING_MODE_OPTIONS.map((mode) => ({ value: mode, label: t(`onboarding.flow.guided.mode.${mode}`) }))} onChange={(mode, via) => { if (via !== 'arrow') onMode(mode) }} /></Desk>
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

const TIME_NONE = 'none'
const DEFAULT_TIME = '08:00'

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

function SummaryWays({ props, t }: Readonly<{ props: GuidedOnboardingProps; t: Translate }>) {
  return (
    <>
      <PillButton loading={props.creating} onClick={props.onSave}>{t(props.createFailed ? 'onboarding.flow.retry' : 'onboarding.flow.create')}</PillButton>
      <HabitEmojiSelector selectedEmoji={props.habitEmoji} proposed={props.emojiProposed} onSelect={props.onEmoji} />
    </>
  )
}

function SummaryNotes({ props, t, status }: Readonly<{ props: GuidedOnboardingProps; t: Translate; status: string | undefined }>) {
  return (
    <>
      {status ? <Caption>{status}</Caption> : null}
      {props.atLimit ? <CapacityNotice message={t('onboarding.flow.when.limit', { allowance: props.allowance })} /> : null}
      {props.createFailed ? <p role="alert" className="k-err">{t('onboarding.flow.createFailed')}</p> : null}
    </>
  )
}

/** The guided onboarding: the intro, the sentence of the first habit and the reminder. The state, the requests and the reminder logic stay in `OnboardingFlow`. */
export function GuidedOnboardingFlow(props: Readonly<GuidedOnboardingProps>) {
  const t = useTranslations()
  const locale = useLocale() === 'pt-BR' ? 'pt-BR' : 'en'
  const wide = useViewportMatch('(min-width: 1024px)')
  const searchParams = useSearchParams()
  const { navigation, introRun, go, backAction } = useGuidedNavigation({ step: props.step, phraseReads: props.phraseReads, proposed: props.proposed, readIntroSeen: () => useOnboardingDraftStore.getState().introSeen, readNeedsCadence: () => onboardingNeedsCadence(props.schedule, props.proposed) })
  const { view, cadencePath, editing } = navigation
  const object = sceneObjectOf(props.habitEmoji) ?? sceneObjectOfPhrase(props.sentence)
  const text = useSentenceText(props.schedule, getHabitPhraseTitle(props.sentence, locale))
  const [invited, setInvited] = useState(() => !props.isLive && isValidReferralCode(searchParams.get('ref')))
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
    if (invited) return <InviteScreen t={t} onContinue={() => setInvited(false)} onAccount={props.onAccount} />
    if (intro && wide) return <WideIntro t={t} onContinue={leaveIntro} onAccount={props.onAccount} signedOut={!props.isLive} />
    if (intro) return <IntroScreen screen={view} t={t} onNext={() => nextIntro(view)} onSkip={leaveIntro} onBack={back} />
    if (showCreating) return <MomentScreen title={t('onboarding.flow.guided.creating')} max={34} scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }} />
    if (view === 'what') return <WhatScreen props={props} top={top} t={t} />
    if (view === 'remind') return <OnboardingRemindScreen props={props} top={top} t={t} onEdit={(step) => { go(view, 1, { pendingEdit: step }); props.onEditSchedule() }} />
    if (view === 'summary') {
      const ways = <SummaryWays props={props} t={t} />
      return (
        <SentenceScreen top={top} scene={object ? { act: 'beside', options: { target: 'sky', name: object, thing: 2.3, size: 1.35 } } : guide(undefined)} sentence={<>{sentence}<SummaryNotes props={props} t={t} status={status} /></>}
          desk={<Ways>{ways}</Ways>} />
      )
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
  return (
    <div data-onboarding-flow="" data-view={view} data-status={status} inert={props.completionPending || undefined} className="flex min-h-0 flex-1 flex-col">
      {screen}
      {props.leaveFailed && view !== 'remind' ? <p role="alert" className="k-err">{t('onboarding.flow.completionFailed')}</p> : null}
      {props.notices}
    </div>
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

function WideIntro({ t, onContinue, onAccount, signedOut }: Readonly<{ t: Translate; onContinue: () => void; onAccount: () => void; signedOut: boolean }>) {
  const ways = <>
    <PillButton onClick={onContinue}>{t('onboarding.flow.continue')}</PillButton>
    {signedOut ? (
      // eslint-disable-next-line local/max-button-words -- The granted onboarding drawing uses this account action label.
      <PillButton variant="ghost" onClick={onAccount}>{t('onboarding.flow.what.haveAccount')}</PillButton>
    ) : null}
  </>
  return <MomentScreen top={<OnboardingBrand />} paper="moment" max={72} title={t('onboarding.flow.sentence.wideTitle')} ways={ways} scene={{ act: 'lift', options: { target: 'sky', name: 'book', thing: 2.4, size: 1.4, fy: 0.68 } }} />
}

function InviteScreen({ t, onContinue, onAccount }: Readonly<{ t: Translate; onContinue: () => void; onAccount: () => void }>) {
  const ways = <>
    <PillButton onClick={onContinue}>{t('onboarding.flow.continue')}</PillButton>
    {/* eslint-disable-next-line local/max-button-words -- The granted onboarding drawing uses this account action label. */}
    <PillButton variant="ghost" onClick={onAccount}>{t('onboarding.flow.what.haveAccount')}</PillButton>
  </>
  return <MomentScreen top={<OnboardingBrand />} paper="moment" max={46} title={t('referral.loginTitle')} line={t('referral.loginBanner')} ways={ways} scene={{ act: 'present', options: { target: 'sky' } }} />
}
