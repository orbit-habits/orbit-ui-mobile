'use client'

import { useEffect } from 'react'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { notionConnectionSheetState } from '@orbit/shared/types/notion-connection'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useTranslations, useLocale } from 'next-intl'
import { useNotionConnectionController } from './astra-settings-controller'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { PillButton } from '@/components/ui/pill-button'
import { Skeleton } from '@/components/ui/skeleton'

interface NotionConnectionSheetProps {
  callbackFailed: boolean
  controller: ReturnType<typeof useNotionConnectionController>
  onClose: () => void
  onAuthorize: (open: (url: string) => void) => void
  onOpenUrl: (url: string) => void
}

function NotionConnectionDetails({ controller, reconnect, hasConnection }: Readonly<
  Pick<NotionConnectionSheetProps, 'controller'> & Pick<ReturnType<typeof notionConnectionSheetState>, 'reconnect' | 'hasConnection'>
>) {
  const t = useTranslations()
  const locale = useLocale()
  const { connection } = controller
  const current = connection.data
  return <>{connection.isLoading ? <NotionDetailsSkeleton label={t('common.loading')} /> : hasConnection ? <>
          {current?.workspaceName ? <PersonalTextDetails typography={{ role: 'body' }}>{current.workspaceName}</PersonalTextDetails> : null}
          <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.description')}</p>
          {current?.lastPollAtUtc ? <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.lastSync', { time: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(current.lastPollAtUtc)) })}</p> : <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.awaitingSync')}</p>}
          {reconnect ? <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.renew')}</p> : null}
        </> : <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.description')}</p>}</>
}

function NotionDetailsSkeleton({ label }: Readonly<{ label: string }>) {
  return <div role="status" aria-busy="true" aria-label={label} data-notion-details-skeleton="" className="flex flex-col" style={{ gap: 16 }}>
    <span className="block h-6 w-1/2"><Skeleton variant="fill" grouped /></span>
    <span className="block h-5 w-2/3"><Skeleton variant="fill" grouped /></span>
  </div>
}

export function NotionConnectionSheet({ callbackFailed, controller, onClose, onAuthorize, onOpenUrl }: Readonly<NotionConnectionSheetProps>) {
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const [leaving, setLeaving] = useAccountScopedState(false)
  const [confirming, setConfirming] = useAccountScopedState(false)
  const { connection, authorize, disconnect, isOnline } = controller
  const { reconnect, hasConnection, busy, disabled, actionKey, error } = notionConnectionSheetState({ ...controller, leaving, callbackFailed })
  const connect = () => onAuthorize((url) => { setLeaving(true); closeSheet(() => { onClose(); onOpenUrl(url) }) })
  useEffect(() => {
    if (!controller.enabled) closeSheet(onClose)
  }, [controller.enabled, closeSheet, onClose])
  const actions = <>
    {hasConnection ? <PillButton variant="ghost" loading={disconnect.isPending} disabled={!isOnline || busy} onClick={() => setConfirming(true)}>{t('profile.connections.disconnect')}</PillButton> : null}
    {connection.isError ? <IconButton label={t('common.retry')} disabled={!isOnline || connection.isFetching} loading={connection.isFetching} onClick={() => void connection.refetch()}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
      : <PillButton disabled={disabled} loading={authorize.isPending || leaving} onClick={connect}>{t(`profile.connections.${actionKey}`)}</PillButton>}
  </>
  return <>
    <Sheet ref={sheetRef} title={t('profile.connections.notionQuestion')} onClose={onClose} actions={actions}>
      <div className="flex min-w-0 flex-col" style={{ gap: 16 }}>
        <NotionConnectionDetails controller={controller} reconnect={reconnect} hasConnection={hasConnection} />
        <p role="status" className="text-sm text-[var(--status-bad-text)]">{error ? t('profile.connections.error') : ''}</p>
        {!isOnline ? <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.offline')}</p> : null}
      </div>
    </Sheet>
    <ConfirmSheet open={confirming && isOnline} destructive title={t('profile.connections.disconnectTitle')}
      message={t('profile.connections.disconnectBody')} confirmLabel={t('profile.connections.disconnect')}
      onCancel={() => setConfirming(false)} onConfirm={() => {
        setConfirming(false)
        if (isOnline && !disconnect.isPending) disconnect.mutate(undefined)
      }} />
  </>
}
