import { SPACING, SHELL_CONTENT_MAX_WIDTH } from '@orbit/shared/theme'
import { useState } from 'react'
import { Linking, Platform, ScrollView, Text, View } from 'react-native'
import Constants from 'expo-constants'
import { useTranslation } from 'react-i18next'
import { SafeAreaView } from 'react-native-safe-area-context'
import { PillButton } from '@/components/ui/pill-button'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { errorSurfaceStyles as styles } from '@/components/ui/error-surface-styles'
import { getAppVersion } from '@/lib/app-version'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { useVersionGateStore } from '@/stores/version-gate-store'
import { NativeDialog } from '@/components/ui/native-dialog'

export function UpgradeRequiredScreen() {
  const { t } = useTranslation()
  const upgradeRequired = useVersionGateStore((s) => s.upgradeRequired)
  const minVersion = useVersionGateStore((s) => s.minVersion)
  const { currentScheme, currentTheme } = useAppTheme()
  const mascotSize = useStateMascotSize()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!upgradeRequired) return null
  const tokens = createTokensV2(currentScheme, currentTheme)
  const currentVersion = getAppVersion()
  const openStore = async () => {
    setBusy(true)
    setFailed(false)
    try {
      if (Platform.OS === 'ios') {
        const appStoreUrl = Constants.expoConfig?.ios?.appStoreUrl
        if (appStoreUrl) await Linking.openURL(appStoreUrl)
        else setFailed(true)
        return
      }

      const packageName = Constants.expoConfig?.android?.package ?? 'org.useorbit.app'
      const webUrl = `https://play.google.com/store/apps/details?id=${packageName}`
      try { await Linking.openURL(`market://details?id=${packageName}`) }
      catch { await Linking.openURL(webUrl) }
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }
  return (
    <NativeDialog open title={t('forceUpdate.title')} onOpenChange={() => {}}>
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }}>
        <ScrollView contentContainerStyle={{ alignSelf: 'center', width: '100%', maxWidth: SHELL_CONTENT_MAX_WIDTH, flexGrow: 1, justifyContent: 'center', gap: 24, padding: SPACING.s32 }}>
          <OrbitMascot size={mascotSize} />
          <Text accessibilityRole="header" style={[styles.title, { color: tokens.fg1 }]}>{t('forceUpdate.title')}</Text>
          <Text style={[styles.body, { color: tokens.fg2 }]}>
            {currentVersion && minVersion ? t('forceUpdate.versions', { currentVersion, minVersion }) : t('forceUpdate.description')}
          </Text>
          {failed ? <Text accessibilityRole="alert" style={[styles.body, { color: tokens.fg2 }]}>{t('forceUpdate.storeFailure')}</Text> : null}
          <View style={{ alignItems: 'flex-start' }}><PillButton loading={busy} onClick={() => { void openStore() }}>{t('forceUpdate.cta')}</PillButton></View>
        </ScrollView>
      </SafeAreaView>
    </NativeDialog>
  )
}
