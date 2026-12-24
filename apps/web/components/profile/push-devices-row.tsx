'use client'

import { useState } from 'react'
import { ListRow } from '@/components/ui/list-row'
import { useTranslations } from 'next-intl'
import type { WebPushPermission } from '@orbit/shared/utils'
import { PillButton } from '@/components/ui/pill-button'
import { RotateCcw } from '@/components/ui/icons'
import { Skeleton } from '@/components/ui/skeleton'
import { getPushStatusMessageKey, type PushPreferenceStatus } from '@/hooks/use-push-notification-preferences'

export function PushDevicesRow({
  count,
  max,
  currentDeviceRegistered,
  supported,
  loading,
  error,
  permission,
  status,
  onToggle,
  onRetry,
}: Readonly<{
  count: number | undefined
  max: number | undefined
  currentDeviceRegistered: boolean
  supported: boolean
  loading: boolean
  error: boolean
  permission: WebPushPermission
  status: PushPreferenceStatus
  onToggle: () => void
  onRetry: () => void
}>) {
  const t = useTranslations()
  const [limitReached, setLimitReached] = useState(false)
  const canEnable = count !== undefined && max !== undefined && count < max
  const showLimit = limitReached && !error && !currentDeviceRegistered && !canEnable
  const checking = status === 'checking'
  const registered = currentDeviceRegistered && !checking && status !== 'sync-failed'
  const explained = !checking && ['unsupported', 'denied', 'sync-failed', 'requesting'].includes(status)
  const description = registered ? t('settings.notifications.registered') : explained ? t(status === 'unsupported' ? 'settings.notifications.unsupported' : getPushStatusMessageKey(status, permission)) : undefined
  const disabled = checking || loading || error || !supported || count === undefined || max === undefined
  return (
    <div aria-busy={loading || checking}>
      <ListRow wrapTitle textMode="label" title={t('profile.settingsRows.alertsOnThisDevice')} description={description} disabled={disabled} chevron={false} toggle={{ checked: currentDeviceRegistered, pending: checking, onChange: () => {
        if (!currentDeviceRegistered && !canEnable) { setLimitReached(true); return }
        setLimitReached(false)
        onToggle()
      } }} />
      {loading ? <div data-push-devices-skeleton="" className="px-4 pb-3"><span className="block h-5 w-1/2"><Skeleton variant="fill" label={t('profile.loading')} /></span></div> : null}
      {error ? <div className="flex items-center gap-3 pb-3">
        <p role="alert" className="m-0 flex-1 text-sm text-[var(--status-bad-text)]">{t('profile.settingsRows.devicesUnavailable')}</p>
        <PillButton variant="ghost" size="sm" iconOnly label={t('common.retry')} onClick={onRetry}>
          <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
        </PillButton>
      </div> : null}
      <p role="status" className={`m-0 text-sm text-[var(--fg-3)]${showLimit ? ' pb-3' : ''}`}>{showLimit ? t('profile.settingsRows.pushDeviceLimit') : ''}</p>
    </div>
  )
}
