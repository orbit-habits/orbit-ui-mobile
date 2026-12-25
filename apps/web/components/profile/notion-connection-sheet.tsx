'use client'

import { useEffect } from 'react'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { notionConnectionSheetState } from '@orbit/shared/types/notion-connection'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useTranslations, useLocale } from 'next-intl'
import { useNotionConnectionController } from './astra-settings-controller'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { Desk } from '@/components/kit/desk'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Lead } from '@/components/kit/words'
import { FlowScreen } from '@/components/ui/flow-screen'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { PillButton } from '@/components/ui/pill-button'
import { Skeleton } from '@/components/ui/skeleton'
import { getDateTimeFormat } from '@orbit/shared/utils'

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
          {current?.lastPollAtUtc ? <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.lastSync', { time: getDateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(current.lastPollAtUtc)) })}</p> : <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.awaitingSync')}</p>}
          {reconnect ? <p className="text-sm text-[var(--fg-2)]" >{t('profile.connections.renew')}</p> : null}
        </> : null}</>
}

function NotionDetailsSkeleton({ label }: Readonly<{ label: string }>) {
  return <div role="status" aria-busy="true" aria-label={label} data-notion-details-skeleton="" className="flex flex-col" style={{ gap: 16 }}>
    <span className="block h-6 w-1/2"><Skeleton variant="fill" grouped /></span>
    <span className="block h-5 w-2/3"><Skeleton variant="fill" grouped /></span>
  </div>
}

export function NotionConnectionSheet({ callbackFailed, controller, onClose, onAuthorize, onOpenUrl }: Readonly<NotionConnectionSheetProps>) {
  const t = useTranslations()
  const [leaving, setLeaving] = useAccountScopedState(false)
  const [confirming, setConfirming] = useAccountScopedState(false)
  const { connection, authorize, disconnect, isOnline } = controller
  const { reconnect, hasConnection, busy, disabled, actionKey, error } = notionConnectionSheetState({ ...controller, leaving, callbackFailed })
  const connect = () => onAuthorize((url) => { setLeaving(true); onClose(); onOpenUrl(url) })
  useEffect(() => {
    if (!controller.enabled) onClose()
  }, [controller.enabled, onClose])
  const back = <TopBar onBack={confirming ? () => setConfirming(false) : onClose} backLabel={t('common.back')} />
  if (confirming && isOnline) {
    return (
      <FlowScreen label={t('profile.connections.disconnectTitle')} onDismiss={() => setConfirming(false)}>
        <MomentScreen
          top={back}
          scene={PROFILE_SCENES.notionOff}
          title={t('profile.connections.disconnectTitle')}
          line={t('profile.connections.disconnectBody')}
          ways={(
            <>
              <PillButton variant="destructive" loading={disconnect.isPending} onClick={() => { setConfirming(false); if (!disconnect.isPending) disconnect.mutate(undefined) }}>{t('profile.connections.disconnect')}</PillButton>
              <PillButton variant="ghost" onClick={() => setConfirming(false)}>{t('common.cancel')}</PillButton>
            </>
          )}
        />
      </FlowScreen>
    )
  }
  return (
    <FlowScreen label={t('profile.connections.notionQuestion')} onDismiss={onClose}>
      <SentenceScreen
        top={back}
        scene={PROFILE_SCENES.notion}
        title={t('profile.connections.notionQuestion')}
        sentence={<div className="k-body"><Lead>{t('profile.connections.description')}</Lead></div>}
        desk={(
          <Desk
            ways={(
              <>
                {connection.isError
                  ? <IconButton label={t('common.retry')} disabled={!isOnline || connection.isFetching} loading={connection.isFetching} onClick={() => void connection.refetch()}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
                  : <PillButton disabled={disabled} loading={authorize.isPending || leaving} onClick={connect}>{t(`profile.connections.${actionKey}`)}</PillButton>}
                {hasConnection ? <PillButton variant="destructive" disabled={!isOnline || busy} loading={disconnect.isPending} onClick={() => setConfirming(true)}>{t('profile.connections.disconnect')}</PillButton> : null}
              </>
            )}
          >
            <NotionConnectionDetails controller={controller} reconnect={reconnect} hasConnection={hasConnection} />
            <p role="status" className="k-err">{error ? t('profile.connections.error') : ''}</p>
            {!isOnline ? <p className="k-cap">{t('profile.connections.offline')}</p> : null}
          </Desk>
        )}
      />
    </FlowScreen>
  )
}
