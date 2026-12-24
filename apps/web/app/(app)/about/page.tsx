'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ABOUT_DESTINATIONS } from '@orbit/shared/utils'
import { FeatureGuideDrawer } from '@/components/onboarding/feature-guide-drawer'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { BigTitle } from '@/components/kit/big-title'
import { Lead } from '@/components/kit/words'
import { SettingsGroup } from '@/components/ui/settings-group'
import { ProfileShell } from '@/components/profile/profile-shell'
import { ListRow } from '@/components/ui/list-row'
import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useProfile } from '@/hooks/use-profile'
import { useAuthStore } from '@/stores/auth-store'
import { getAppVersion } from '@/lib/app-version'

function AboutAccountRow() {
  const t = useTranslations()
  const { profile } = useProfile()
  return profile?.email ? <ListRow readOnly textMode="personal" title={t('about.accountLabel')} description={profile.email} /> : null
}

export default function AboutPage() {
  const t = useTranslations()
  const router = useRouter()
  const goBackOrFallback = useGoBackOrFallback()
  const backLabel = useBackLabel('/profile')
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const [showGuide, setShowGuide] = useState(false)
  const appVersion = getAppVersion()

  return (
    <ProfileShell>
      {showGuide ? <FeatureGuideDrawer open onOpenChange={setShowGuide} /> : (
      <div className="contents lg:[&_.k-top]:hidden">
        <PageScreen
          top={<TopBar onBack={() => goBackOrFallback('/profile')} backLabel={backLabel} />}
          scene={{ act: 'hello', options: { target: 'sky', size: 1.2 } }}
          talk
        >
          <div className="flex min-w-0 flex-col" data-testid="about-content" style={{ gap: 16 }}>
            <div data-scene="sky" aria-hidden="true" style={{ height: 120 }} />
            <BigTitle max={64}>{t('common.appName')}</BigTitle>
            <Lead>{t('about.tagline')}</Lead>
            <div data-testid="about-destinations">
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
            </div>
          </div>
        </PageScreen>
      </div>
      )}
    </ProfileShell>
  )
}
