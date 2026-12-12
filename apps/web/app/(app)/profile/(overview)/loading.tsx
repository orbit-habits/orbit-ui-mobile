'use client'

import { useTranslations } from 'next-intl'
import { RootNotificationHeader } from '@/components/navigation/root-notification-header'
import { ProfileSettingsFrame } from '@/components/profile/profile-settings-frame'

export default function ProfileLoading() {
  const t = useTranslations()
  return (
    <div className="flex flex-col gap-3 lg:gap-0" data-route-loading="">
      <RootNotificationHeader />
      <div className="flex flex-col pt-4 lg:pt-0" style={{ gap: 12 }}>
        <h1 className="sr-only" tabIndex={-1}>{t('nav.profile')}</h1>
        <ProfileSettingsFrame isLoading loadingLabel={t('profile.loading')} labels={{}} rows={{}} />
      </div>
    </div>
  )
}
