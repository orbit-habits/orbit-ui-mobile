'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import type { ProfileSubmenuId } from '@orbit/shared/utils/profile-navigation'
import { PROFILE_SUBMENUS } from '@orbit/shared/utils/profile-navigation'
import { ErrorState } from '@/components/ui/error-state'
import { PageScreen } from '@/components/kit/screens'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar } from '@/components/kit/top-bar'
import { useProfile } from '@/hooks/use-profile'
import { RetryWay } from '@/components/kit/ways'
import { useKeptProfile } from '@/stores/onboarding-hold'
import { ProfileAccountContent } from './profile-account-content'
import { ProfilePreferencesContent } from './profile-preferences-content'
import { ProfileAstraContent } from './profile-astra-content'
import { ProfileNotificationsContent } from './profile-notifications-content'

const CONTENT = {
  account: ProfileAccountContent,
  preferences: ProfilePreferencesContent,
  astra: ProfileAstraContent,
  notifications: ProfileNotificationsContent,
}

export function ProfileSubscreen({ screen }: Readonly<{ screen: ProfileSubmenuId }>) {
  const t = useTranslations()
  const router = useRouter()
  const { profile: loaded, isLoading: loading, error, refetch, patchProfile } = useProfile()
  const { profile, isLoading } = useKeptProfile(loaded, loading)
  const submenu = PROFILE_SUBMENUS.find((entry) => entry.id === screen)!
  const Content = CONTENT[screen]
  if (isLoading) return <PageSkeleton shape="settings" label={t('profile.loading')} />
  const top = <TopBar onBack={() => router.replace('/profile')} backLabel={t('common.backToProfile')} />
  const own = screen !== 'account' && !error
  return <div className="contents lg:[&_.k-top]:hidden lg:[&_[data-screen=page]]:pt-12">{own ? <Content profile={profile} patchProfile={patchProfile} top={top} /> : (
    <PageScreen
      top={top}
      title={t(submenu.labelKey)}
      scene={{ act: 'home' }}
      talk
    >
      <div className="flex flex-col" style={{ gap: 12 }} data-testid={`profile-settings-group-${screen}`}>
        {error ? <ErrorState fullSurface message={t('errors.loadProfile')} action={<RetryWay label={t('common.retry')} onRetry={() => void refetch()} />} /> : <Content profile={profile} patchProfile={patchProfile} />}
      </div>
    </PageScreen>
  )}</div>
}
