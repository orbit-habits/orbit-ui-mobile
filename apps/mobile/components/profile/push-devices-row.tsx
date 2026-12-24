import { IconButton } from '@/components/ui/icon-button'
import { SPACING } from '@orbit/shared/theme'
import { useState } from 'react'
import { ListRow } from '@/components/ui/list-row'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { getNativePushStatusPresentation, type NativePushRegistrationStatus } from '@orbit/shared/utils'
import type { NotificationPermissionStatus } from '@/lib/push-notification-permissions'
import { PillButton } from '@/components/ui/pill-button'
import { RotateCcw, Settings } from '@/components/ui/icons'
import { Skeleton } from '@/components/ui/skeleton'
import type { AppTokensV2 } from '@/lib/theme'

function PushDevicesFeedback({
  tokens,
  error,
  full,
  permissionStatus,
  onOpenSettings,
  onRetry,
}: Readonly<{
  tokens: AppTokensV2
  error: boolean
  full: boolean
  permissionStatus: NotificationPermissionStatus | null
  onOpenSettings: () => void
  onRetry: () => void
}>) {
  const { t } = useTranslation()
  return (
    <>
      {error ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: SPACING.s12 }}>
        <Text accessibilityRole="alert" style={{ flex: 1, color: tokens.statusBadText, fontSize: 14 }}>
          {t('profile.settingsRows.devicesUnavailable')}
        </Text>
        <PillButton variant="ghost" size="sm" iconOnly label={t('common.retry')} onClick={onRetry}>
          <RotateCcw size={16} color={tokens.fg2} strokeWidth={2} />
        </PillButton>
      </View> : null}
      <Text accessibilityLiveRegion="polite" style={{ color: tokens.fg3, paddingBottom: full ? SPACING.s12 : SPACING.s0, fontSize: 14 }}>
        {full ? t('profile.settingsRows.pushDeviceLimit') : ''}
      </Text>
      {permissionStatus === 'denied' ? (
        <IconButton label={t('settings.notifications.openSettings')} onPress={onOpenSettings}><Settings size={20} strokeWidth={1.5} accessible={false} /></IconButton>
      ) : null}
    </>
  )
}

export function PushDevicesRow({
  tokens,
  count,
  max,
  currentDeviceRegistered,
  supported,
  loading,
  error,
  permissionStatus,
  registrationStatus,
  limitError = false,
  onToggle,
  onOpenSettings,
  onRetry,
}: Readonly<{
  tokens: AppTokensV2
  count: number | undefined
  max: number | undefined
  currentDeviceRegistered: boolean
  supported: boolean
  loading: boolean
  error: boolean
  permissionStatus: NotificationPermissionStatus | null
  registrationStatus: NativePushRegistrationStatus
  limitError?: boolean
  onToggle: () => void
  onOpenSettings: () => void
  onRetry: () => void
}>) {
  const { t } = useTranslation()
  const [limitReached, setLimitReached] = useState(false)
  const canEnable = count !== undefined && max !== undefined && count < max
  const pushStatus = getNativePushStatusPresentation({
    permissionStatus,
    registrationStatus,
    isEnabled: currentDeviceRegistered,
    isRegistered: currentDeviceRegistered,
  })
  const explained = !supported || permissionStatus === 'denied'
    || registrationStatus === 'registering' || registrationStatus === 'sync-failed' || registrationStatus === 'token-missing'
  const registered = currentDeviceRegistered && registrationStatus !== 'sync-failed'
  const description = registered ? t('settings.notifications.registered') : explained ? t(pushStatus.messageKey) : undefined
  const disabled = loading || error || !supported || count === undefined || max === undefined
  return (
    <View accessibilityState={{ busy: loading }}>
      <ListRow wrapTitle textMode="label" description={description} title={t('profile.settingsRows.alertsOnThisDevice')} disabled={disabled} chevron={false} toggle={{ checked: currentDeviceRegistered, onChange: () => {
        setLimitReached(!currentDeviceRegistered)
        if (!currentDeviceRegistered && !canEnable) return
        onToggle()
      } }} />
      {loading ? <View testID="push-devices-skeleton" style={{ paddingBottom: SPACING.s12 }}><View style={{ width: '50%', height: 20 }}><Skeleton variant="fill" label={t('profile.loading')} /></View></View> : null}
      <PushDevicesFeedback
        tokens={tokens}
        error={error}
        full={!error && !currentDeviceRegistered && (limitReached && (limitError || !canEnable))}
        permissionStatus={permissionStatus}
        onOpenSettings={onOpenSettings}
        onRetry={onRetry}
      />
    </View>
  )
}
