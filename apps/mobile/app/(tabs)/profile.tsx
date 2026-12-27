import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { profileKeys } from '@orbit/shared/query'
import { useTranslation } from 'react-i18next'
import { PageScreen } from '@/components/kit/screens'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar } from '@/components/kit/top-bar'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { ProfileRows } from '@/components/profile/profile-rows'
import { ProfileUsage } from '@/components/profile/profile-usage'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { useProfile } from '@/hooks/use-profile'
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus'

const SHOWN_QUERY_KEYS = [profileKeys.all]

export default function ProfileScreen() {
  useRefreshOnFocus(SHOWN_QUERY_KEYS)
  const { t } = useTranslation()
  const router = useRouter()
  const { subscription } = useLocalSearchParams<{ subscription?: string }>()
  useEffect(() => {
    if (subscription === 'success') router.replace('/profile/ai?subscription=success')
  }, [router, subscription])
  const { profile, isLoading, refetch } = useProfile()
  // WHY: A failed read starts again when a row mounts its own observer, which sets the query back to pending. The skeleton shows only before the first end of a read, so the rows stay mounted. https://tanstack.com/query/v5/docs/framework/react/guides/query-retries
  const [read, setRead] = useState(false)
  if (!isLoading && !read) setRead(true)
  const top = <TopBar title={t('nav.profile')} tools={<View style={styles.tools}><ThemeToggle /><NotificationBell /></View>} />
  if (isLoading && !read) return <PageSkeleton shape="settings" label={t('profile.loading')} top={top} />
  const plan = profile?.hasProAccess ? `${t('common.appName')} Pro` : t('profile.allowance.free')
  const title = profile ? `${profile.name}|${plan}` : t('nav.profile')
  return (
    <PageScreen
      top={top}
      title={title}
      scene={{ act: 'perch', options: { target: 'lane', x: 1, size: 0.46, looks: [['lane', 0.5, 0.5], ['cell', 0.3, 0.5, 0], ['cell', 0.3, 0.5, 2]] } }}
      talk
      rootId="perfil"
    >
      <View testID="profile-content" style={styles.content}>
        {!profile ? <InlineLoadError message={t('errors.loadProfile')} onRetry={() => void refetch()} /> : null}
        {profile ? <ProfileUsage profile={profile} /> : null}
        <ProfileRows />
      </View>
    </PageScreen>
  )
}

const styles = StyleSheet.create({
  tools: { flexDirection: 'row', alignItems: 'center' },
  content: { gap: 24, paddingTop: 32 },
})
