import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ABOUT_DESTINATIONS } from '@orbit/shared/utils'
import { getAppVersion } from '@/lib/app-version'
import { FeatureGuideDrawer } from '@/components/onboarding/feature-guide-drawer'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { BigTitle } from '@/components/kit/big-title'
import { Lead } from '@/components/kit/words'
import { SettingsGroup } from '@/components/ui/settings-group'
import { ListRow } from '@/components/ui/list-row'
import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useProfile } from '@/hooks/use-profile'
import { useAuthStore } from '@/stores/auth-store'

function AboutAccountRow() {
  const { t } = useTranslation()
  const { profile } = useProfile()
  return profile?.email ? <ListRow readOnly textMode="personal" title={t('about.accountLabel')} description={profile.email} /> : null
}

export default function AboutScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  const goBackOrFallback = useGoBackOrFallback()
  const backLabel = useBackLabel('/profile')
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const [showGuide, setShowGuide] = useState(false)
  const appVersion = getAppVersion()

  return (
    showGuide ? <FeatureGuideDrawer open onClose={() => setShowGuide(false)} /> : (
      <PageScreen
        top={<TopBar onBack={() => goBackOrFallback('/profile')} backLabel={backLabel} />}
        scene={{ act: 'perch', options: { target: 'title-line', x: 0.8, size: 1.3, dy: -0.06, looks: [['cell', 0.3, 0.5, 0]] } }}
        talk
      >
        <View testID="about-content" style={styles.content}>
          <View style={{ height: 80 }} />
          <BigTitle max={64}>{t('common.appName')}</BigTitle>
          <Lead>{t('about.tagline')}</Lead>
          <View testID="about-destinations">
            <SettingsGroup>
              {ABOUT_DESTINATIONS.map((destination) => (
                <ListRow
                  key={destination.id}
                  accessibilityLabel={t(destination.titleKey)}
                  onClick={() => destination.route ? router.push(destination.route) : setShowGuide(true)}
                  title={t(destination.titleKey)}
                  textMode="label"
                  chevron={false}
                />
              ))}
              {appVersion ? <ListRow readOnly textMode="label" title={t('about.versionLabel')} value={appVersion} /> : null}
              {isAuthenticated ? <AboutAccountRow /> : null}
            </SettingsGroup>
          </View>
        </View>
      </PageScreen>
    )
  )
}

const styles = StyleSheet.create({
  content: { gap: 16 },
})
