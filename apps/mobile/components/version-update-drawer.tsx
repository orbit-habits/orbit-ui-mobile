
import { useCallback, useEffect, useRef, useState } from 'react'
import { Linking, Platform, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { captureException } from '@sentry/react-native'
import { useTranslation } from 'react-i18next'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { Toast } from '@/components/ui/app-toast'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import {
  startAndroidUpdate,
  useAndroidFlexibleUpdate,
  useVersionCheck,
} from '@/hooks/use-version-check'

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

interface VersionUpdateNoticeProps {
  open: boolean
  message: string
  actionLabel: string
  onAction: () => void
  onLater: () => void
}

function VersionReadyNotice({ open, message, actionLabel, onAction, onLater }: Readonly<VersionUpdateNoticeProps>) {
  const { width } = useWindowDimensions()
  const { bottom } = useSafeAreaInsets()
  if (!open) return null
  return (
    <View pointerEvents="box-none" style={[styles.host, { bottom: bottom + 16, width }]} testID="version-update-notice">
      <View style={styles.frame}>
        <Toast kind="neutral" persistent message={message} actionLabel={actionLabel} onAction={onAction} onDismiss={onLater} />
      </View>
    </View>
  )
}

const NEW_VERSION_SCENE: SceneSpec = { act: 'present', options: { target: 'room', fy: 0.97, calm: true, size: 0.9, box: 1.05 }, flip: true }

function NewVersionSheet({ open, onUpdate, onLater }: Readonly<{ open: boolean; onUpdate: () => void; onLater: () => void }>) {
  const { t } = useTranslation()
  return <ConfirmSheet open={open} title={t('versionUpdate.title')} message={t('versionUpdate.description')} confirmLabel={t('versionUpdate.updateCta')} cancelLabel={t('versionUpdate.laterCta')} scene={NEW_VERSION_SCENE} onConfirm={onUpdate} onCancel={onLater} />
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, alignItems: 'center' },
  frame: { width: '100%', maxWidth: 420 },
})

/** `suppressed` keeps the update offer closed while signed out; a presented sheet closes through its native dismissal. */
export function VersionUpdateDrawer({ suppressed }: Readonly<{ suppressed: boolean }>) {
  const {
    updateAvailable,
    androidDownloaded,
    forceUpdate,
    iosStoreUrl,
    latestVersion,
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
  if (Platform.OS === 'android') {
    return <AndroidVersionUpdateNotice ready={androidReady} restartDismissed={androidRestartDismissed || suppressed}
      softOpen={androidSoftOpen}
      install={installAndroidUpdate} request={() => setAndroidRequested(true)}
      later={snoozeUpdate} restartLater={handleAndroidLater} />
  }

  if (Platform.OS !== 'ios') return null

  return <NewVersionSheet open={shouldShowIosSheet} onUpdate={handleIosUpdate} onLater={snoozeUpdate} />
}

function AndroidVersionUpdateNotice({ ready, softOpen, restartDismissed, install, request, later, restartLater }: Readonly<{
  ready: boolean; softOpen: boolean; restartDismissed: boolean
  install: () => void; request: () => void; later: () => void; restartLater: () => void
}>) {
  const { t } = useTranslation()
  if (!ready) return <NewVersionSheet open={softOpen} onUpdate={request} onLater={later} />
  return <VersionReadyNotice open={!restartDismissed} message={t('versionUpdate.readyTitle')} actionLabel={t('versionUpdate.restartCta')} onAction={install} onLater={restartLater} />
}
