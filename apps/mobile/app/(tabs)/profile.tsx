import { useContentFrameStyle } from '@/hooks/use-content-frame-style'
import { useRootScrollToTop } from '@/components/shell/root-scroll-context'
import { RootNotificationHeader } from '@/components/navigation/root-notification-header'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { profileKeys } from '@orbit/shared/query'
import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { ScreenReaderHeading } from '@/components/ui/screen-reader-heading'
import { useProfile } from '@/hooks/use-profile'
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { createProfileStyles } from './profile/_components/profile-styles'
import { ProfileSettingsContent } from './profile/_components/profile-settings-content'

const SHOWN_QUERY_KEYS = [profileKeys.all]

export default function ProfileScreen() {
  useRefreshOnFocus(SHOWN_QUERY_KEYS)
  const scrollRef = useRef<ScrollView>(null)
  useRootScrollToTop('perfil', useCallback(() => scrollRef.current?.scrollTo({ y: 0, animated: false }), []))
  const contentFrameStyle = useContentFrameStyle()
  const { t } = useTranslation()
  const router = useRouter()
  const { subscription } = useLocalSearchParams<{ subscription?: string }>()
  useEffect(() => {
    if (subscription === 'success') router.replace('/profile/ai?subscription=success')
  }, [router, subscription])
  const clearance = useShellScrollerClearance()
  const { profile, isLoading, error, patchProfile } = useProfile()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const styles = useMemo(() => createProfileStyles(), [])

  return (
    <View
      style={[styles.safeArea, { backgroundColor: tokens.bg }]}
    >
      <ScreenReaderHeading title={t('nav.profile')} />
      <ScrollView
        ref={scrollRef}
        testID="profile-scroller"
        style={styles.container}
        contentContainerStyle={{ paddingBottom: clearance }}
        showsVerticalScrollIndicator={false}
      >
        <RootNotificationHeader />
        <View testID="profile-content" style={[contentFrameStyle, styles.scrollContent]}>
          {error ? (
            <View style={styles.errorBlock}>
              <Text style={[styles.errorText, { color: tokens.statusBadText }]}>
                {__DEV__ && error instanceof Error
                  ? error.message
                  : t('errors.loadProfile')}
              </Text>
            </View>
          ) : null}
          <ProfileSettingsContent
            profile={profile}
            isLoading={isLoading}
            patchProfile={patchProfile}
          />
        </View>
      </ScrollView>
    </View>
  )
}
