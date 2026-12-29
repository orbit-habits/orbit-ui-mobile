'use client'

import { isPayGateError } from '@orbit/shared/utils'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { PageName } from '@/components/kit/big-title'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useProfile } from '@/hooks/use-profile'
import { RetryWay } from '@/components/kit/ways'
import { AchievementsPage } from './progress-achievements'
import { StreakPage } from './progress-streak'

export function useGamificationAccess() {
  const account = useProfile()
  const canView = account.profile?.canViewGamification ?? false
  const gamification = useGamificationProfile(canView)
  const available = canView && !isPayGateError(gamification.error)
  const error = (account.isError && !account.profile) || (available && gamification.isError && !gamification.data)
  const loading = !error && (account.isLoading || (available && gamification.isLoading))
  const retry = () => { void account.refetch(); void gamification.refetch() }
  return { account, gamification, available, error, loading, retry }
}

export type GamificationAccess = ReturnType<typeof useGamificationAccess>

/** The streak and the achievements read the same two requests, so one gate holds the loading and the error of both. */
export function ProgressGamificationRoute({ screen }: Readonly<{ screen: 'streak' | 'achievements' }>) {
  const t = useTranslations()
  const router = useRouter()
  const access = useGamificationAccess()
  const name = t(`progressScreen.sections.${screen}`)
  if (access.error) {
    return <MomentScreen announce="alert" name={name} top={<TopBar onBack={() => router.replace('/progress')} backLabel={t('progressScreen.back')} />} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }} title={t('progressSun.errorTitle')} line={t('progressScreen.error')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={access.retry} />} />
  }
  if (access.loading) return <><PageName>{name}</PageName><PageSkeleton shape={screen === 'streak' ? 'streak' : 'medals'} top={<TopBar onBack={() => router.replace('/progress')} backLabel={t('progressScreen.back')} />} label={t('progressScreen.loading')} /></>
  return screen === 'streak' ? <StreakPage access={access} /> : <AchievementsPage access={access} />
}
