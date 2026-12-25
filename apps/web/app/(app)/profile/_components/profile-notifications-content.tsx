'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { Caption } from '@/components/kit/words'
import { ListRow } from '@/components/ui/list-row'
import { ProBadge } from '@/components/ui/pro-badge'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useAstraSettingsController } from '@/components/profile/astra-settings-controller'
import { useProfile } from '@/hooks/use-profile'
import { MarketingConsentSection } from '@/app/(app)/preferences/_components/marketing-consent-section'
import { PushDevicesRow } from '@/components/profile/push-devices-row'
import { PillButton } from '@/components/ui/pill-button'
import { usePushNotificationPreferences } from '@/hooks/use-push-notification-preferences'
import { usePushSubscriptions } from '@/hooks/use-push-subscriptions'

export function ProfileNotificationsContent({ top }: Readonly<{ top?: ReactNode }>) {
  const t = useTranslations()
  const router = useRouter()
  const pushPreferences = usePushNotificationPreferences()
  const pushSubscriptions = usePushSubscriptions()
  const { profile, patchProfile } = useProfile()
  const settings = useAstraSettingsController(profile, patchProfile)
  const pro = Boolean(profile?.hasProAccess)
  const blocked = pushPreferences.permission === 'denied' && !pushSubscriptions.isCurrentDeviceRegistered
  const [seen, setSeen] = useState(false)
  const toggleThisDevice = async () => {
    await pushPreferences.togglePush(!pushSubscriptions.isCurrentDeviceRegistered)
    await pushSubscriptions.refresh()
  }
  if (blocked && !seen) {
    return (
      <MomentScreen
        top={top}
        scene={PROFILE_SCENES.notifyOff}
        title={t('settings.notifications.disabled')}
        line={t('settings.notifications.denied')}
        ways={(
          <>
            <PillButton onClick={() => setSeen(true)}>{t('profile.notify.blockedDone')}</PillButton>
            <PillButton variant="ghost" onClick={() => router.push('/profile')}>{t('nav.profile')}</PillButton>
          </>
        )}
      />
    )
  }
  return (
    <SentenceScreen
      top={top}
      scene={PROFILE_SCENES.notify}
      talk
      title={t('profile.notify.title')}
      desk={null}
      sentence={(
        <div className="flex flex-col" style={{ gap: 16, paddingInline: "var(--screen-margin)" }}>
          <SettingsGroup>
            <PushDevicesRow
              count={pushSubscriptions.count}
              max={pushSubscriptions.max}
              currentDeviceRegistered={pushSubscriptions.isCurrentDeviceRegistered}
              supported={pushPreferences.supported && pushPreferences.permission !== 'denied'}
              loading={pushPreferences.loading || pushSubscriptions.isLoading}
              error={pushSubscriptions.isError}
              permission={pushPreferences.permission}
              status={pushPreferences.status}
              onToggle={() => void toggleThisDevice()}
              onRetry={() => void pushSubscriptions.refresh()}
            />
            {pro
              // eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil draws this label under D42.
              ? <ListRow textMode="label" title={t('profile.proactiveAstra.title')} chevron={false} toggle={{ checked: settings.proactiveAstraEnabled, pending: settings.proactivePending, onChange: settings.onToggleProactive }} />
              // eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil draws this label under D42.
              : <ListRow textMode="label" title={t('profile.proactiveAstra.title')} value={<ProBadge alwaysVisible label={t('common.proBadge')} />} chevron={false} onClick={() => router.push('/upgrade?from=%2Fprofile%2Fnotifications')} />}
            <MarketingConsentSection />
          </SettingsGroup>
          <Caption>{t('profile.settingsRows.remindersNote')}</Caption>
        </div>
      )}
    />
  )
}
