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
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { Desk } from '@/components/kit/desk'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, ErrorText, Lead } from '@/components/kit/words'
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
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { connection } = controller
  const current = connection.data
  return <>{connection.isLoading ? <NotionDetailsSkeleton label={t('common.loading')} /> : hasConnection ? <>
          {current?.workspaceName ? <PersonalTextDetails typography={{ role: 'body' }}>{current.workspaceName}</PersonalTextDetails> : null}
          {current?.lastPollAtUtc ? <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.lastSync', { time: getDateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(current.lastPollAtUtc)) })}</Text> : <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.awaitingSync')}</Text>}
          {reconnect ? <Text style={[styles.body, { color: tokens.fg2 }]} >{t('profile.connections.renew')}</Text> : null}
        </> : null}</>
}

function NotionDetailsSkeleton({ label }: Readonly<{ label: string }>) {
  return <View testID="notion-details-skeleton" accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }} style={styles.detailsSkeleton}>
    <View style={styles.workspaceSkeleton}><Skeleton variant="fill" grouped /></View>
    <View style={styles.syncSkeleton}><Skeleton variant="fill" grouped /></View>
  </View>
}

export function NotionConnectionSheet({ callbackFailed, controller, onClose, onAuthorize, onOpenUrl }: Readonly<NotionConnectionSheetProps>) {
  const { t } = useTranslation()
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
              <PillButton variant="destructive" loading={disconnect.isPending} onPress={() => { setConfirming(false); if (!disconnect.isPending) disconnect.mutate(getAccountGeneration()) }}>{t('profile.connections.disconnect')}</PillButton>
              <PillButton variant="ghost" onPress={() => setConfirming(false)}>{t('common.cancel')}</PillButton>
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
        sentence={<Lead>{t('profile.connections.description')}</Lead>}
        desk={(
          <Desk
            ways={(
              <>
                {connection.isError
                  ? <IconButton label={t('common.retry')} disabled={!isOnline || connection.isFetching} loading={connection.isFetching} onClick={() => void connection.refetch()}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>
                  : <PillButton disabled={disabled} loading={authorize.isPending || leaving} onPress={connect}>{t(`profile.connections.${actionKey}`)}</PillButton>}
                {hasConnection ? <PillButton variant="destructive" disabled={!isOnline || busy} loading={disconnect.isPending} onPress={() => setConfirming(true)}>{t('profile.connections.disconnect')}</PillButton> : null}
              </>
            )}
          >
            <NotionConnectionDetails controller={controller} reconnect={reconnect} hasConnection={hasConnection} />
            {error ? <ErrorText>{t('profile.connections.error')}</ErrorText> : null}
            {!isOnline ? <Caption>{t('profile.connections.offline')}</Caption> : null}
          </Desk>
        )}
      />
    </FlowScreen>
  )
}

const styles = StyleSheet.create({
  body: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  detailsSkeleton: { gap: 16 }, workspaceSkeleton: { width: '50%', height: 24 }, syncSkeleton: { width: '66%', height: 20 },
})
