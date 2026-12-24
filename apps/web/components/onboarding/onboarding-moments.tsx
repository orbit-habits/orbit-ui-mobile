'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { getOnboardingRemindCopy, getOnboardingReminderPreviewTime, type OnboardingQuestionStep } from '@orbit/shared/utils'
import { MomentScreen } from '@/components/kit/screens'
import { Lockup } from '@/components/ui/lockup'
import { PillButton } from '@/components/ui/pill-button'
import { useTimeFormat } from '@/hooks/use-time-format'
import { RetryWay } from '@/components/kit/ways'
import type { GuidedOnboardingProps } from './guided-onboarding-flow'

type Translate = ReturnType<typeof useTranslations>

/** The brand at the top left of a window. A phone has no room for it. */
export function OnboardingBrand() {
  return <header className="k-brand k-alone hidden min-[1024px]:flex"><Lockup /></header>
}

function remindWays(props: GuidedOnboardingProps, t: Translate, onEdit: (step: OnboardingQuestionStep) => void): ReactNode {
  const declining = props.reminderDecision === 'declining'
  const allowing = props.reminderDecision === 'allowing'
  const keep = <PillButton variant="ghost" disabled={props.reminderDecision !== 'idle'} onClick={props.onContinueWithout}>{t('onboarding.flow.remind.continue')}</PillButton>
  switch (props.reminderState) {
    case 'ask': return <><PillButton disabled={declining} loading={allowing} onClick={props.onAllow}>{t('onboarding.flow.guided.remind.allow')}</PillButton><PillButton variant="ghost" disabled={props.reminderDecision !== 'idle'} onClick={props.onContinueWithout}>{t('onboarding.flow.remind.deny')}</PillButton></>
    case 'failed': return <><RetryWay label={t('onboarding.flow.retry')} disabled={declining} loading={allowing} onRetry={props.onAllow} />{keep}</>
    // eslint-disable-next-line local/max-button-words -- The reminder step names the missing part of the habit.
    case 'no-time': return <><PillButton onClick={() => onEdit('time')}>{t('onboarding.flow.remind.setTime')}</PillButton>{keep}</>
    // eslint-disable-next-line local/max-button-words -- The reminder step names the missing part of the habit.
    case 'no-day': return <><PillButton onClick={() => onEdit('days')}>{t('onboarding.flow.remind.setDays')}</PillButton>{keep}</>
    default: return <PillButton loading={declining} onClick={props.onContinueWithout}>{t('onboarding.flow.remind.continue')}</PillButton>
  }
}

/** The reminder step: the question while the device can ask, and the reason in the other states. */
export function OnboardingRemindScreen({ props, top, t, onEdit }: Readonly<{ props: GuidedOnboardingProps; top: ReactNode; t: Translate; onEdit: (step: OnboardingQuestionStep) => void }>) {
  const { displayTime } = useTimeFormat()
  const { titleKey, bodyKey } = getOnboardingRemindCopy(props.reminderState, props.isLive)
  const asking = props.reminderState === 'ask'
  const time = displayTime(getOnboardingReminderPreviewTime(props.schedule.dueTime))
  const scene = asking ? { act: 'alarm', options: { target: 'sky', thing: 2.4, size: 1.3 } } : { act: 'beside', options: { target: 'sky', name: 'clock', thing: 2.2, size: 1.3, joy: 9 } }
  return (
    <MomentScreen top={top} max={34} scene={scene}
      title={asking ? t('onboarding.flow.guided.remind.question', { time }) : t(`onboarding.flow.remind.${titleKey}`)}
      line={asking ? t('onboarding.flow.guided.remind.line') : t(`onboarding.flow.remind.${bodyKey}`)}
      ways={remindWays(props, t, onEdit)} />
  )
}
