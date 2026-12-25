import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { Linking, Text, View, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import { buildUpgradeHref } from '@/lib/upgrade-route'
import { notionConnectionLabel } from '@orbit/shared/types/notion-connection'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useNotionConnectionController } from './astra-settings-controller'
import { NotionConnectionSheet } from './notion-connection-sheet'

export function AstraConnections({ hasProAccess, request = 0 }: Readonly<{ hasProAccess: boolean; request?: number }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const params = useLocalSearchParams<{ notionError?: string }>()
  const [callbackFailed, setCallbackFailed] = useAccountScopedState(params.notionError === '1')
  const router = useRouter()
  const onUpgrade = () => router.push(buildUpgradeHref('/profile/ai'))
  const controller = useNotionConnectionController(hasProAccess)
  const [open, setOpen] = useAccountScopedState(false)
  const [launchFailed, setLaunchFailed] = useAccountScopedState(false)
  const [seen, setSeen] = useAccountScopedState(request)
  const openNotion = () => { controller.authorize.reset(); if (!controller.disconnect.isPending) controller.disconnect.reset(); setOpen(true) }
  if (request !== seen) {
    setSeen(request)
    if (hasProAccess) openNotion()
    else onUpgrade()
  }
  const connect = (ready: (url: string) => void) => {
    if (!controller.isOnline || controller.authorize.isPending) return
    setLaunchFailed(false)
    setCallbackFailed(false)
    controller.authorize.mutate(getAccountGeneration(), { onSuccess: (response) => ready(response.authorizeUrl) })
  }
  const openUrl = (url: string) => { void Linking.openURL(url).catch(() => setLaunchFailed(true)) }
  const error = [callbackFailed, launchFailed, controller.connection.isError].some(Boolean)
  return <View>
    {controller.visible && hasProAccess ? <SettingsGroup><ListRow placement="column" textMode="label" title={t('profile.connections.notion')} value={controller.connection.isLoading ? undefined : t(notionConnectionLabel(controller.connection.data))} onClick={openNotion} /></SettingsGroup> : null}
    <Text accessibilityLiveRegion="polite" style={[styles.body, { color: tokens.statusBadText }]}>{error && controller.enabled ? t('profile.connections.error') : ''}</Text>
    {open ? <NotionConnectionSheet callbackFailed={callbackFailed} controller={controller} onClose={() => { controller.authorize.reset(); setOpen(false) }} onAuthorize={connect} onOpenUrl={openUrl} /> : null}
  </View>
}

const styles = StyleSheet.create({
  body: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
})
