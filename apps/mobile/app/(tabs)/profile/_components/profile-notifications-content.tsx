import { usePushNotifications } from '@/hooks/use-push-notifications'
import { usePushSubscriptions } from '@/hooks/use-push-subscriptions'
import { MarketingConsentSection } from '@/components/marketing-consent/marketing-consent-section'
import { ListRow } from '@/components/ui/list-row'
import { ProBadge } from '@/components/ui/pro-badge'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useAstraSettingsController } from '@/components/profile/astra-settings-controller'
import { useProfile } from '@/hooks/use-profile'
import { buildUpgradeHref } from '@/lib/upgrade-route'
import { PushDevicesRow } from '@/components/profile/push-devices-row'
import { useState, type ReactNode } from 'react'
import { useRouter, useFocusEffect } from 'expo-router'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { Caption } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'

import { useTranslation } from 'react-i18next'
import { useCallback, useEffect } from 'react'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import { AppState, Linking, View } from 'react-native'

export function ProfileNotificationsContent({ top }: Readonly<{ top?: ReactNode }>) {
  const router = useRouter()
  const [seen, setSeen] = useState(false)
  const { profile, patchProfile } = useProfile()
  const settings = useAstraSettingsController(profile, patchProfile)
  const pro = Boolean(profile?.hasProAccess)
  const { t } = useTranslation()
  const pushPreferences = usePushNotifications()
  const pushSubscriptions = usePushSubscriptions(pushPreferences.expoPushToken)
  const refreshPushSubscriptions = pushSubscriptions.refresh
  useFocusEffect(useCallback(() => {
    void refreshPushSubscriptions()
  }, [refreshPushSubscriptions]))
  const { isSupported: pushSupported, refreshPermissionStatus } = pushPreferences
  useEffect(() => {
    if (!pushSupported) return
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPermissionStatus()
    })
    return () => subscription.remove()
  }, [pushSupported, refreshPermissionStatus])
  async function handlePushToggle() {
    if (pushSubscriptions.isCurrentDeviceRegistered) {
      await pushPreferences.disablePushNotifications()
    } else if (pushPreferences.permissionStatus === 'denied') {
      await Linking.openSettings()
    } else {
      await pushPreferences.requestPermission()
    }
    await pushSubscriptions.refresh()
  }
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const blocked = pushPreferences.permissionStatus === 'denied' && !pushSubscriptions.isCurrentDeviceRegistered
  if (blocked && !seen) {
    return (
      <MomentScreen
        top={top}
        scene={PROFILE_SCENES.notifyOff}
        title={t('settings.notifications.disabled')}
        line={t('settings.notifications.deniedNative')}
        ways={(
          <>
            <PillButton onPress={() => void Linking.openSettings()}>{t('settings.notifications.openSettings')}</PillButton>
            <PillButton variant="ghost" onPress={() => setSeen(true)}>{t('profile.notify.blockedDone')}</PillButton>
            <PillButton variant="ghost" onPress={() => router.dismissTo('/profile')}>{t('nav.profile')}</PillButton>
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
        <View style={{ gap: 16 }}>
          <SettingsGroup>
            <PushDevicesRow
              tokens={tokens}
              count={pushSubscriptions.count}
              max={pushSubscriptions.max}
              currentDeviceRegistered={pushSubscriptions.isCurrentDeviceRegistered}
              supported={pushPreferences.isSupported}
              loading={pushPreferences.isLoading || pushSubscriptions.isLoading}
              error={pushSubscriptions.isError}
              permissionStatus={pushPreferences.permissionStatus}
              registrationStatus={pushPreferences.registrationStatus}
              limitError={pushPreferences.error === t('profile.settingsRows.pushDeviceLimit')}
              onToggle={() => void handlePushToggle()}
              onOpenSettings={() => void Linking.openSettings()}
              onRetry={() => void pushSubscriptions.refresh()}
            />
            {pro
              // eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil draws this label under D42.
              ? <ListRow textMode="label" title={t('profile.proactiveAstra.title')} chevron={false} toggle={{ checked: settings.proactiveAstraEnabled, pending: settings.proactivePending, onChange: settings.onToggleProactive }} />
              // eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil draws this label under D42.
              : <ListRow textMode="label" title={t('profile.proactiveAstra.title')} value={<ProBadge alwaysVisible />} chevron={false} onClick={() => router.push(buildUpgradeHref('/profile/notifications'))} />}
            <MarketingConsentSection />
          </SettingsGroup>
          <Caption>{t('profile.settingsRows.remindersNote')}</Caption>
        </View>
      )}
    />
  )
}
