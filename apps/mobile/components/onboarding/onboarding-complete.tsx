import { useTranslation } from 'react-i18next'
import { getOnboardingCompleteCopy } from '@orbit/shared/utils'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'

interface Props { createdHabit: string; remindersOff: boolean; skipped: boolean; continuesToPro?: boolean; signedOut: boolean; dueToday: boolean; general: boolean; onFinish: () => void }

/** The end of the first habit: the full orange paper, with Orbit and the habit in orbit. */
export function OnboardingComplete({ createdHabit, remindersOff, skipped, signedOut, continuesToPro = false, dueToday, general, onFinish }: Readonly<Props>) {
  const { t } = useTranslation()
  const prefix = 'onboarding.flow.done'
  const { titleKey, bodyKey, actionKey } = getOnboardingCompleteCopy({ skipped, signedOut, remindersOff, dueToday, general })
  return (
    <MomentScreen paper="moment" max={34} title={t(`${prefix}.${titleKey}`)} line={t(`${prefix}.${bodyKey}`)} scene={{ act: 'system', options: { target: 'sky', party: Boolean(createdHabit), size: 1.35 } }}
      ways={<PillButton onClick={onFinish}>{t(continuesToPro ? 'onboarding.flow.continue' : `${prefix}.${actionKey}`)}</PillButton>}>
    </MomentScreen>
  )
}
