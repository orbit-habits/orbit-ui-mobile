import { useState } from 'react'
import { Linking, Platform } from 'react-native'
import Constants from 'expo-constants'
import { useTranslation } from 'react-i18next'
import { MomentScreen } from '@/components/kit/screens'
import { ErrorText } from '@/components/kit/words'
import { ArrowUpRight } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'
import { getAppVersion } from '@/lib/app-version'
import { useVersionGateStore } from '@/stores/version-gate-store'
import { NativeDialog } from '@/components/ui/native-dialog'

export function UpgradeRequiredScreen() {
  const { t } = useTranslation()
  const upgradeRequired = useVersionGateStore((s) => s.upgradeRequired)
  const minVersion = useVersionGateStore((s) => s.minVersion)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!upgradeRequired) return null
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
      <MomentScreen
        paper="moment"
        title={t('pro.update.title')}
        max={46}
        line={currentVersion && minVersion ? t('forceUpdate.versions', { currentVersion, minVersion }) : t('forceUpdate.description')}
        scene={{ act: 'present', options: { target: 'sky' } }}
        ways={<PillButton loading={busy} leadingIcon={<ArrowUpRight size={20} strokeWidth={2} />} onClick={() => { void openStore() }}>{t('forceUpdate.cta')}</PillButton>}
      >
        {failed ? <ErrorText>{t('forceUpdate.storeFailure')}</ErrorText> : null}
      </MomentScreen>
    </NativeDialog>
  )
}
