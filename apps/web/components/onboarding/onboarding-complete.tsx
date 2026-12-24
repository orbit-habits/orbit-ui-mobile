'use client'

import { useTranslations } from 'next-intl'
import { getOnboardingCompleteCopy } from '@orbit/shared/utils'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'

interface OnboardingCompleteProps {
  createdHabit: string
  remindersOff: boolean
  skipped: boolean
  continuesToPro?: boolean
  signedOut: boolean
  dueToday: boolean
  general: boolean
  onFinish: () => void
}

/** The end of the first habit: the full orange paper, with Orbit and the habit in orbit. */
export function OnboardingComplete({ createdHabit, remindersOff, skipped, signedOut, continuesToPro = false, dueToday, general, onFinish }: Readonly<OnboardingCompleteProps>) {
  const t = useTranslations('onboarding.flow.done')
  const flowText = useTranslations('onboarding.flow')
  const { titleKey, bodyKey, actionKey } = getOnboardingCompleteCopy({ skipped, signedOut, remindersOff, dueToday, general })
  return (
    <MomentScreen paper="moment" max={34} title={t(titleKey)} line={t(bodyKey)} scene={{ act: 'system', options: { target: 'sky', party: Boolean(createdHabit), size: 1.35 } }}
      ways={<PillButton onClick={onFinish}>{continuesToPro ? flowText('continue') : t(actionKey)}</PillButton>}>
    </MomentScreen>
  )
}
