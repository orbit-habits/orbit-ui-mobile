import { SPACING } from '@orbit/shared/theme'

import { ActionRow } from '@/components/ui/action-row'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Platform, StyleSheet, Text, View } from 'react-native'
import { nativeBuildVersion } from 'expo-application'
import { captureAndroidUpdateSheetShown } from '@/lib/posthog'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { captureException } from '@sentry/react-native'
import { useTranslation } from 'react-i18next'
import { Sheet } from '@/components/ui/sheet'
import { useSheetPresence } from '@/components/ui/sheet-presence'
import { useUpdateSheetFooterReport, type ReportUpdateSheetFooter } from '@/hooks/use-update-sheet-footer-report'
import { PillButton } from '@/components/ui/pill-button'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import {
  startAndroidUpdate,
  useAndroidFlexibleUpdate,
  useVersionCheck,
} from '@/hooks/use-version-check'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const SNOOZE_STORAGE_KEY = 'orbit:version-update-snoozed-until'
const SNOOZE_DURATION_MS = 1000 * 60 * 60 * 24

interface UpdateSnooze {
  until: number
  versionCode: string | null
}

function parseUpdateSnooze(value: string | null): UpdateSnooze | null {
  if (!value) return null
  if (Platform.OS !== 'android') {
    const until = Number.parseInt(value, 10)
    return Number.isFinite(until) ? { until, versionCode: null } : null
  }
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== 'object' || parsed === null ||
      !('until' in parsed) || typeof parsed.until !== 'number' || !Number.isFinite(parsed.until) ||
      !('versionCode' in parsed) || typeof parsed.versionCode !== 'string') return null
    return { until: parsed.until, versionCode: parsed.versionCode }
  } catch {
    return null
  }
}

function useUpdateSnooze(offeredVersion: string | null) {
  const versionCode = Platform.OS === 'android' ? offeredVersion : null
  const [snooze, setSnooze] = useState<UpdateSnooze | null>(null)
  const [snoozeLoaded, setSnoozeLoaded] = useState(false)
  const [dismissedVersion, setDismissedVersion] = useState<string | null>()
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 60_000)
    return () => clearInterval(interval)
  }, [])
  useEffect(() => {
    let cancelled = false
    AsyncStorage.getItem(SNOOZE_STORAGE_KEY).then((value) => {
      if (cancelled) return
      setSnooze(parseUpdateSnooze(value))
      setSnoozeLoaded(true)
    }).catch(() => {
      if (!cancelled) setSnoozeLoaded(true)
    })
    return () => { cancelled = true }
  }, [])
  const dismissUpdate = useCallback(() => setDismissedVersion(versionCode), [versionCode])
  const snoozeUpdate = useCallback(() => {
    const next = { until: Date.now() + SNOOZE_DURATION_MS, versionCode }
    setSnooze(next)
    setDismissedVersion(versionCode)
    const stored = Platform.OS === 'android' ? JSON.stringify(next) : String(next.until)
    AsyncStorage.setItem(SNOOZE_STORAGE_KEY, stored).catch(() => {
      // WHY: The snooze holds in memory, so a lost write only shows the sheet again after a restart: https://github.com/thomasluizon/orbit-tickets/issues/2704
    })
  }, [versionCode])
  return {
    snoozeLoaded,
    isSnoozed: snooze !== null && snooze.versionCode === versionCode && snooze.until > nowMs,
    dismissedForSession: dismissedVersion !== undefined && dismissedVersion === versionCode,
    dismissUpdate,
    snoozeUpdate,
  }
}

interface VersionUpdateSheetProps {
  open: boolean
  title: string
  description: string
  actionLabel: string
  styles: ReturnType<typeof createStyles>
  onAction: () => void
  onLater: () => void
  onDidPresent?: () => ReportUpdateSheetFooter
}

function VersionUpdateSheet({ open, ...sheet }: Readonly<VersionUpdateSheetProps>) {
  const { mounted, sheetKey, sheetRef, closeSheet } = useSheetPresence(open)
  return mounted ? <OpenVersionUpdateSheet key={sheetKey} {...sheet} sheetRef={sheetRef} closeSheet={closeSheet} /> : null
}

function OpenVersionUpdateSheet({
  title,
  description,
  actionLabel,
  styles,
  onAction,
  onLater,
  onDidPresent,
  sheetRef,
  closeSheet,
}: Readonly<Omit<VersionUpdateSheetProps, 'open'> & Pick<ReturnType<typeof useSheetPresence>, 'sheetRef' | 'closeSheet'>>) {
  const { t } = useTranslation()
  const footerReport = useUpdateSheetFooterReport(onDidPresent)

  return (
    <Sheet ref={sheetRef} open onClose={onLater} onDidPresent={footerReport.onDidPresent} footerProbe={footerReport.footerProbe} title={title} actions={
      <View style={styles.buttons}><ActionRow>
        <PillButton size="sm" variant="ghost" onClick={() => closeSheet()}>{t('versionUpdate.laterCta')}</PillButton>
        <PillButton size="sm" onClick={() => closeSheet(onAction)}>{actionLabel}</PillButton>
      </ActionRow></View>
    }>
      <View style={styles.lead}><OrbitMascot size={48} /><Text style={[styles.description, styles.leadText]}>{description}</Text></View>
    </Sheet>
  )
}

/** `suppressed` keeps the update offer closed while signed out; a presented sheet closes through its native dismissal. */
export function VersionUpdateDrawer({ suppressed }: Readonly<{ suppressed: boolean }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const styles = useMemo(() => createStyles(tokens), [tokens])
  const {
    updateAvailable,
    androidDownloaded,
    forceUpdate,
    iosStoreUrl,
    latestVersion,
    androidCheck,
  } = useVersionCheck()

  const androidImmediateStartedRef = useRef(false)
  const [androidRequested, setAndroidRequested] = useState(false)
  const [androidRestartDismissed, setAndroidRestartDismissed] = useState(false)
  const { snoozeLoaded, isSnoozed, dismissedForSession, dismissUpdate, snoozeUpdate } = useUpdateSnooze(latestVersion)

  const androidFlexibleActive =
    Platform.OS === 'android' &&
    androidRequested &&
    updateAvailable &&
    !forceUpdate

  const restoreAndroidAction = useCallback(() => setAndroidRequested(false), [])
  const { downloaded: androidUpdateReady, install: installAndroidUpdate } =
    useAndroidFlexibleUpdate(androidFlexibleActive, restoreAndroidAction)

  useEffect(() => {
    if (suppressed || Platform.OS !== 'android' || !updateAvailable || !forceUpdate) return
    if (androidImmediateStartedRef.current) return
    androidImmediateStartedRef.current = true
    void startAndroidUpdate({ immediate: true })
  }, [suppressed, updateAvailable, forceUpdate])

  const shouldShowIosSheet =
    !suppressed &&
    Platform.OS === 'ios' &&
    updateAvailable &&
    !!iosStoreUrl &&
    snoozeLoaded &&
    !isSnoozed &&
    !dismissedForSession

  const handleIosUpdate = useCallback(() => {
    if (!iosStoreUrl) return
    void Linking.openURL(iosStoreUrl).catch(captureException)
    dismissUpdate()
  }, [iosStoreUrl, dismissUpdate])

  const handleAndroidLater = () => setAndroidRestartDismissed(true)
  const androidReady = androidDownloaded || androidUpdateReady
  const androidSoftOpen = !suppressed && updateAvailable && !forceUpdate && snoozeLoaded && !isSnoozed && !dismissedForSession && !androidRequested
  const offeredCode = androidCheck && 'versionCode' in androidCheck.other ? androidCheck.other.versionCode : null
  const handleAndroidPresented = useCallback((): ReportUpdateSheetFooter => {
    const shown = {
      sheet: androidReady ? 'ready' as const : 'available' as const, available_version_code: offeredCode, installed_version_code: Number(nativeBuildVersion),
    }
    return (footer) => captureAndroidUpdateSheetShown({ ...shown, ...footer })
  }, [androidReady, offeredCode])

  if (Platform.OS === 'android') {
    return <AndroidVersionUpdateSheet ready={androidReady} restartDismissed={androidRestartDismissed || suppressed}
      softOpen={androidSoftOpen}
      onDidPresent={handleAndroidPresented}
      styles={styles} install={installAndroidUpdate} request={() => setAndroidRequested(true)}
      later={snoozeUpdate} restartLater={handleAndroidLater} />
  }

  if (Platform.OS !== 'ios') return null

  return (
    <VersionUpdateSheet
      open={shouldShowIosSheet}
      title={t('versionUpdate.title')}
      description={t('versionUpdate.description')}
      actionLabel={t('versionUpdate.updateCta')}
      styles={styles}
      onAction={handleIosUpdate}
      onLater={snoozeUpdate}
    />
  )
}

function AndroidVersionUpdateSheet({ ready, softOpen, restartDismissed, styles, install, request, later, restartLater, onDidPresent }: Readonly<{
  ready: boolean; softOpen: boolean; restartDismissed: boolean
  styles: ReturnType<typeof createStyles>
  install: () => void; request: () => void; later: () => void; restartLater: () => void
  onDidPresent: () => ReportUpdateSheetFooter
}>) {
  const { t } = useTranslation()
  return <VersionUpdateSheet open={ready ? !restartDismissed : softOpen}
    onDidPresent={onDidPresent}
    title={t(ready ? 'versionUpdate.readyTitle' : 'versionUpdate.title')}
    description={t(ready ? 'versionUpdate.readyDescription' : 'versionUpdate.description')}
    actionLabel={t(ready ? 'versionUpdate.restartCta' : 'versionUpdate.updateCta')}
    styles={styles} onAction={ready ? install : request} onLater={ready ? restartLater : later} />
}

function createStyles(tokens: AppTokensV2) {
  return StyleSheet.create({
    description: {
      fontFamily: 'Geist_400Regular',
      fontSize: 16,
      lineHeight: 24.8,
      color: tokens.fg2,
    },
    lead: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: SPACING.s12,
    },
    leadText: {
      flex: 1,
      minWidth: 0,
    },
    buttons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      paddingTop: SPACING.s8,
    },
  })
}
