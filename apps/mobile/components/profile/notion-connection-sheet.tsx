import { useEffect } from 'react'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { notionConnectionSheetState } from '@orbit/shared/types/notion-connection'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { Text, View, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import { getAccountGeneration } from '@/lib/session-epoch'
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
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { connection } = controller
  const current = connection.data
  return <>{connection.isLoading ? <NotionDetailsSkeleton label={t('common.loading')} /> : hasConnection ? <>
          {current?.workspaceName ? <PersonalTextDetails typography={{ role: 'body' }}>{current.workspaceName}</PersonalTextDetails> : null}
          <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.description')}</Text>
          {current?.lastPollAtUtc ? <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.lastSync', { time: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(current.lastPollAtUtc)) })}</Text> : <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.awaitingSync')}</Text>}
          {reconnect ? <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.renew')}</Text> : null}
        </> : <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.description')}</Text>}</>
}

function NotionDetailsSkeleton({ label }: Readonly<{ label: string }>) {
  return <View testID="notion-details-skeleton" accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }} style={styles.detailsSkeleton}>
    <View style={styles.workspaceSkeleton}><Skeleton variant="fill" grouped /></View>
    <View style={styles.syncSkeleton}><Skeleton variant="fill" grouped /></View>
  </View>
}

export function NotionConnectionSheet({ callbackFailed, controller, onClose, onAuthorize, onOpenUrl }: Readonly<NotionConnectionSheetProps>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { sheetRef, closeSheet } = useSheetHost()
  const [leaving, setLeaving] = useAccountScopedState(false)
  const [confirming, setConfirming] = useAccountScopedState(false)
  const { connection, authorize, disconnect, isOnline } = controller
  const { reconnect, hasConnection, busy, disabled, actionKey, error } = notionConnectionSheetState({ ...controller, leaving, callbackFailed })
  const connect = () => onAuthorize((url) => { setLeaving(true); closeSheet(() => { onClose(); onOpenUrl(url) }) })
  useEffect(() => {
    if (!controller.enabled) closeSheet(onClose, onClose)
  }, [controller.enabled, closeSheet, onClose])
  const actions = <>
    {hasConnection ? <PillButton variant="ghost" loading={disconnect.isPending} disabled={!isOnline || busy} onClick={() => setConfirming(true)}>{t('profile.connections.disconnect')}</PillButton> : null}
    {connection.isError ? <IconButton label={t('common.retry')} disabled={!isOnline || connection.isFetching} loading={connection.isFetching} onClick={() => void connection.refetch()}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>
      : <PillButton disabled={disabled} loading={authorize.isPending || leaving} onClick={connect}>{t(`profile.connections.${actionKey}`)}</PillButton>}
  </>
  return <>
    <Sheet ref={sheetRef} title={t('profile.connections.notionQuestion')}  onClose={onClose} actions={actions}>
      <View style={{ gap: 16 }}>
        <NotionConnectionDetails controller={controller} reconnect={reconnect} hasConnection={hasConnection} />
        <Text accessibilityLiveRegion="polite" style={[styles.body, { color: tokens.statusBadText }]}>{error ? t('profile.connections.error') : ''}</Text>
        {!isOnline ? <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.offline')}</Text> : null}
      </View>
    </Sheet>
    <ConfirmSheet open={confirming && isOnline} destructive title={t('profile.connections.disconnectTitle')}
      message={t('profile.connections.disconnectBody')} confirmLabel={t('profile.connections.disconnect')}
      onCancel={() => setConfirming(false)} onConfirm={() => {
        setConfirming(false)
        if (isOnline && !disconnect.isPending) disconnect.mutate(getAccountGeneration())
      }} />
  </>
}

const styles = StyleSheet.create({
  body: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  detailsSkeleton: { gap: 16 }, workspaceSkeleton: { width: '50%', height: 24 }, syncSkeleton: { width: '66%', height: 20 },
})
