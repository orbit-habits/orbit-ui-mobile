import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { ProfileSubmenuId } from '@orbit/shared/utils/profile-navigation'
import { PROFILE_SUBMENUS } from '@orbit/shared/utils/profile-navigation'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar } from '@/components/kit/top-bar'
import { useOffline } from '@/hooks/use-offline'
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

const SENTENCES: ReadonlySet<ProfileSubmenuId> = new Set(['preferences', 'astra'])

export function ProfileSubscreen({ screen }: Readonly<{ screen: ProfileSubmenuId }>) {
  const { t } = useTranslation()
  const { isOnline } = useOffline()
  const router = useRouter()
  const { profile: loaded, isLoading: loading, error, refetch, patchProfile } = useProfile()
  const { profile, isLoading } = useKeptProfile(loaded, loading)
  const submenu = PROFILE_SUBMENUS.find((entry) => entry.id === screen)!
  const Content = CONTENT[screen]
  const top = <TopBar onBack={() => router.dismissTo('/profile')} backLabel={t('common.backToProfile')} />
  if (isLoading) return <PageSkeleton shape={SENTENCES.has(screen) ? 'sentence' : 'settings'} top={top} label={t('profile.loading')} />
  if (error && !profile) return <MomentScreen announce="alert" top={top} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }} title={t('errors.loadProfileTitle')} line={t(isOnline ? 'errors.loadProfile' : 'offline.description')} ways={<RetryWay label={t('common.retry')} onRetry={() => void refetch()} />} />
  if (screen !== 'account') return <Content profile={profile} patchProfile={patchProfile} top={top} />
  return (
    <PageScreen top={top} title={t(submenu.labelKey)} scene={{ act: 'home' }} talk>
      <View testID={`profile-settings-group-${screen}`} style={{ gap: 12 }}>
        <Content profile={profile} patchProfile={patchProfile} />
      </View>
    </PageScreen>
  )
}
