'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { MAX_HABIT_INTERVAL_WEEKS, type FrequencyUnit } from '@orbit/shared/types/habit'
import {
  buildOnboardingWeekdayOptions,
  createAiAllowanceTranslator,
  canRepeatOnboardingScheduleWeeks,
  deriveOnboardingCountDeskModel,
  getHabitPhraseTitle,
  ONBOARDING_PHRASE_READ,
  getOnboardingScheduleMode,
  isValidReferralCode,
  HABIT_TIME_OPTIONS,
  isOnboardingIntroScreen,
  ONBOARDING_DEFAULT_TIME,
  ONBOARDING_INTRO_SCENES,
  ONBOARDING_MODE_OPTIONS,
  ONBOARDING_STARTERS,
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
import { OnboardingBrand, OnboardingRemindScreen } from './onboarding-moments'
import { HabitSentence, useSentenceText } from './onboarding-sentence'
import { clearFirstSlidePresses, readFirstSlidePresses } from '@/lib/early-press'

const useAfterDelay = createUseAfterDelay({ useState, useEffect })
const useGuidedSteps = createUseGuidedOnboardingSteps({ useState, useRef, useEffect })

export interface GuidedOnboardingProps extends GuidedOnboardingCommonProps {
  completionPending: boolean
}

type Translate = ReturnType<typeof useTranslations>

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
  const ways = <>
    <PillButton onClick={submit}>{t('onboarding.flow.continue')}</PillButton>
    {props.isLive ? null : (
      <PillButton variant="ghost" onClick={props.onAccount}>{t('onboarding.flow.what.haveAccount')}</PillButton>
    )}
  </>
  return (
    <SentenceScreen top={top} scene={ONBOARDING_WHAT_SCENE} title={t('onboarding.flow.guided.what.question')}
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
  return (
    <Desk note={t('onboarding.flow.when.daysLabel')} ways={<PillButton onClick={onDone}>{t('onboarding.flow.continue')}</PillButton>}>
      <WeekdayPicker label={t('onboarding.flow.when.daysLabel')} days={props.schedule.days} onToggleDay={props.onToggleDay} dayOptions={buildOnboardingWeekdayOptions(t)} />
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
  const model = deriveOnboardingCountDeskModel(props.schedule, kind, t)
  return (
    <Desk note={t(`onboarding.flow.guided.${kind}.question`)} ways={<PillButton onClick={onDone}>{t('onboarding.flow.continue')}</PillButton>}>
      <NumberStepper value={model.count} min={1} unit={model.word} onChange={props.onQuantity} lessLabel={model.lessLabel} moreLabel={model.moreLabel} />
      <Answers<FrequencyUnit> label={t('onboarding.flow.when.frequencyUnitLabel')} value={model.unit} options={model.unitOptions} onChange={props.onFrequencyUnit} />
    </Desk>
  )
}

const TIME_NONE = 'none'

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

function SummaryWays({ props, t }: Readonly<{ props: GuidedOnboardingProps; t: Translate }>) {
  return (
    <>
      <PillButton loading={props.creating} onClick={props.onSave}>{t(props.createFailed ? 'onboarding.flow.retry' : 'onboarding.flow.create')}</PillButton>
      <HabitEmojiSelector selectedEmoji={props.habitEmoji} proposed={props.emojiProposed} onSelect={props.onEmoji} />
    </>
  )
}

function SummaryNotes({ props, t, status }: Readonly<{ props: GuidedOnboardingProps; t: Translate; status: string | undefined }>) {
  const locale = useLocale()
  const limit = createAiAllowanceTranslator(t, { aiMessagesPeriod: props.allowancePeriod }, locale)
  return (
    <>
      {status ? <Caption>{status}</Caption> : null}
      {props.atLimit ? <CapacityNotice message={limit('onboarding.flow.when.limit', { allowance: props.allowance })} /> : null}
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
  const { view, go, progress, back, close, toSummary, answered, answerMode, leaveIntro, nextIntro, open } = useGuidedSteps({
    step: props.step, phraseReads: props.phraseReads, proposed: props.proposed, sentence: props.sentence, schedule: props.schedule,
    readIntroSeen: () => useOnboardingDraftStore.getState().introSeen, markIntroSeen: () => useOnboardingDraftStore.getState().markIntroSeen(),
    readNeedsCadence: () => onboardingNeedsCadence(props.schedule, props.proposed),
    onMode: props.onMode, onTime: props.onTime, onBack: props.onBack, onSkip: props.onSkip, onContinueWithout: props.onContinueWithout,
  })
  const object = sceneObjectOf(props.habitEmoji) ?? sceneObjectOfPhrase(props.sentence)
  const text = useSentenceText(props.schedule, getHabitPhraseTitle(props.sentence, locale, undefined, ONBOARDING_PHRASE_READ))
  const [invited, setInvited] = useState(() => !props.isLive && isValidReferralCode(searchParams.get('ref')))
  const showCreating = useAfterDelay(props.creating, SHOW_CREATING_AFTER)
  const intro = isOnboardingIntroScreen(view)
  const [presses] = useState(readFirstSlidePresses)
  const replay = useRef({ next: 0, at: '' })
  const { onAccount } = props
  useEffect(() => { clearFirstSlidePresses() }, [])
  useEffect(() => {
    const at = `${invited}:${view}`
    const press = presses[replay.current.next]
    if (!press || replay.current.at === at || (!invited && !intro)) return
    const replayLater = setTimeout(() => {
      replay.current = { next: replay.current.next + 1, at }
      if (press === 'other') {
        if (invited || wide) onAccount()
        else leaveIntro()
      } else if (invited) setInvited(false)
      else if (wide) leaveIntro()
      else if (isOnboardingIntroScreen(view)) nextIntro(view)
    }, 0)
    return () => clearTimeout(replayLater)
  }, [presses, invited, intro, wide, view, onAccount, leaveIntro, nextIntro])
  useGuidedRunTracking('onboarding', view, getOnboardingDisplayTotal())
  const top = <FlowTop position={1} total={1} progressLabel={t('habits.flow.progress', progress)} backLabel={t('onboarding.flow.back')} closeLabel={t('onboarding.flow.skip')} onBack={back} onClose={close} />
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
        <SentenceScreen top={top} scene={onboardingStepScene(view, object)} sentence={<>{sentence}<SummaryNotes props={props} t={t} status={status} /></>}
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
    return <SentenceScreen top={top} scene={onboardingStepScene(view, object)} sentence={sentence} desk={desks[view]} />
  })()
  return (
    <div data-onboarding-flow="" data-view={view} data-status={status} inert={props.completionPending || undefined} className="flex min-h-0 flex-1 flex-col">
      {screen}
      {props.leaveFailed && view !== 'remind' ? <p role="alert" className="k-err px-[var(--screen-margin)] pb-4">{t('onboarding.flow.completionFailed')}</p> : null}
      {props.notices}
    </div>
  )
}

export function IntroScreen({ screen, t, onNext, onSkip, onBack }: Readonly<{ screen: OnboardingIntroScreen; t: Translate; onNext: () => void; onSkip: () => void; onBack?: () => void }>) {
  const ways = <>
    <PillButton onClick={onNext}>{t('onboarding.flow.continue')}</PillButton>
    <PillButton variant="ghost" onClick={onSkip}>{t('onboarding.flow.guided.intro.skip')}</PillButton>
  </>
  const top = onBack ? <TopBar onBack={onBack} backLabel={t('onboarding.flow.back')} /> : null
  return <MomentScreen top={top} paper={screen === 'restart' ? 'moment' : 'page'} max={46} title={t(`onboarding.flow.guided.intro.${screen}.title`)} line={t(`onboarding.flow.guided.intro.${screen}.body`)} ways={ways} scene={ONBOARDING_INTRO_SCENES[screen]} />
}

export function WideIntro({ t, onContinue, onAccount, signedOut }: Readonly<{ t: Translate; onContinue: () => void; onAccount: () => void; signedOut: boolean }>) {
  const ways = <>
    <PillButton onClick={onContinue}>{t('onboarding.flow.continue')}</PillButton>
    {signedOut ? (
      <PillButton variant="ghost" onClick={onAccount}>{t('onboarding.flow.what.haveAccount')}</PillButton>
    ) : null}
  </>
  return <MomentScreen top={<OnboardingBrand />} paper="moment" max={72} title={t('onboarding.flow.sentence.wideTitle')} ways={ways} scene={{ act: 'lift', options: { target: 'sky', name: 'book', thing: 2.4, size: 1.4, fy: 0.68 } }} />
}

export function InviteScreen({ t, onContinue, onAccount }: Readonly<{ t: Translate; onContinue: () => void; onAccount: () => void }>) {
  const ways = <>
    <PillButton onClick={onContinue}>{t('onboarding.flow.continue')}</PillButton>
    <PillButton variant="ghost" onClick={onAccount}>{t('onboarding.flow.what.haveAccount')}</PillButton>
  </>
  return <MomentScreen top={<OnboardingBrand />} paper="moment" max={46} title={t('referral.loginTitle')} line={t('referral.loginBanner')} ways={ways} scene={{ act: 'present', options: { target: 'sky' } }} />
}
