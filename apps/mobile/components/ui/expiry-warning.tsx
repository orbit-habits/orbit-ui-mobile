import { useMemo, useState, useEffect, useCallback, useRef } from 'react'
import { AppState, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { SPACING, zLayers } from '@orbit/shared/theme'
import { getSessionGeneration, refreshSession, useAuthStore, type RefreshSessionOutcome } from '@/stores/auth-store'
import { useLogout } from '@/hooks/use-logout'
import { isRotationInFlight } from '@/lib/session-rotation'
import { createTokensV2, radius, shadowsV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { IconButton } from '@/components/ui/icon-button'
import { insetHairlineRing } from '@/components/ui/inset-hairline-ring'
import { RefreshCw } from '@/components/ui/icons'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'
import { useFlag } from '@/hooks/use-flag'

const WARN_AT_MINUTES = 5

type RefreshState = 'ready' | 'refreshing' | 'retrying' | 'network-error' | 'rejected'

type SessionGeneration = ReturnType<typeof getSessionGeneration>

function isSameGeneration(left: SessionGeneration, right: SessionGeneration): boolean {
  return left.epoch === right.epoch && left.credentialVersion === right.credentialVersion
}

async function refreshAgainAfterJoinedFailure(generation: SessionGeneration): Promise<RefreshSessionOutcome> {
  const joined = isRotationInFlight()
  const outcome = await refreshSession()
  if (!joined || outcome.status !== 'network-error' || !isSameGeneration(getSessionGeneration(), generation)) return outcome
  return refreshSession()
}

function mixHexOver(baseHex: string, tintHex: string, alpha: number): string {
  const channels = (hex: string) => {
    const normalized = hex.replace('#', '')
    return [
      Number.parseInt(normalized.slice(0, 2), 16),
      Number.parseInt(normalized.slice(2, 4), 16),
      Number.parseInt(normalized.slice(4, 6), 16),
    ]
  }
  const base = channels(baseHex)
  const tint = channels(tintHex)
  const toHexByte = (channel: number) => channel.toString(16).padStart(2, '0')
  return `#${base
    .map((value, index) => toHexByte(Math.round(value * (1 - alpha) + tint[index]! * alpha)))
    .join('')}`
}

function rgbaFromHex(hex: string, alpha: number): string {
  const normalized = hex.replace('#', '')
  const r = Number.parseInt(normalized.slice(0, 2), 16)
  const g = Number.parseInt(normalized.slice(2, 4), 16)
  const b = Number.parseInt(normalized.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/**
 * Session expiry warning: floating amber-tinted card with a tabular countdown
 * and "Refresh" / "Log in" action. Preserves the auth-store driven session
 * expiry watcher.
 */
export function ExpiryWarning() {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const styles = useMemo(() => createStyles(tokens), [tokens])
  const insets = useSafeAreaInsets()
  const expiresAt = useAuthStore((s) => s.expiresAt)
  const handleLogout = useLogout()
  const [minutesLeft, setMinutesLeft] = useState<number | null>(null)
  const [isExpired, setIsExpired] = useState(false)
  const [refreshState, setRefreshState] = useState<RefreshState>('ready')
  const refreshInFlight = useRef(false)
  const guided = useFlag('orbit_guided_flows')

  const [prevExpiresAt, setPrevExpiresAt] = useState(expiresAt)
  if (expiresAt !== prevExpiresAt) {
    setPrevExpiresAt(expiresAt)
    if (expiresAt || refreshState !== 'rejected') {
      setRefreshState('ready')
    }
    if (!expiresAt) {
      setMinutesLeft(null)
      setIsExpired(false)
    }
  }

  useEffect(() => {
    if (!expiresAt) return

    const sessionExpiresAt = expiresAt

    function check() {
      const remaining = sessionExpiresAt - Date.now()
      const mins = Math.floor(remaining / 60000)

      if (remaining <= 0) {
        setIsExpired(true)
        setMinutesLeft(0)
      } else if (mins <= WARN_AT_MINUTES) {
        setMinutesLeft(mins)
        setIsExpired(false)
      } else {
        setMinutesLeft(null)
        setIsExpired(false)
      }
    }

    check()
    const interval = setInterval(check, 30000)
    return () => clearInterval(interval)
  }, [expiresAt])

  const isTerminal = refreshState === 'rejected'
  const isRefreshing = refreshState === 'refreshing' || refreshState === 'retrying'

  const handleAction = useCallback(async () => {
    if (isTerminal) {
      await handleLogout()
      return
    }

    if (refreshInFlight.current) return
    refreshInFlight.current = true

    const attemptGeneration = getSessionGeneration()
    setRefreshState((state) => state === 'network-error' ? 'retrying' : 'refreshing')
    let outcome: Awaited<ReturnType<typeof refreshSession>>
    try {
      outcome = await refreshAgainAfterJoinedFailure(attemptGeneration)
    } catch {
      outcome = { status: 'network-error' }
    } finally {
      refreshInFlight.current = false
    }

    if (outcome.status !== 'refreshed' && !isSameGeneration(getSessionGeneration(), attemptGeneration)) {
      setRefreshState('ready')
      return
    }

    switch (outcome.status) {
      case 'refreshed':
        setRefreshState('ready')
        return
      case 'network-error':
        setRefreshState('network-error')
        return
      case 'superseded':
        setRefreshState('ready')
        return
      case 'unauthorized':
        setRefreshState('rejected')
        await handleLogout(attemptGeneration)
    }
  }, [handleLogout, isTerminal])

  useEffect(() => {
    if (!expiresAt || isTerminal) return
    const refreshAt = expiresAt - WARN_AT_MINUTES * 60_000
    let cancelled = false
    let running = false
    let timer: ReturnType<typeof setTimeout>
    const attemptRefresh = async () => {
      if (running) return
      running = true
      if (AppState.currentState === 'active') await handleAction()
      running = false
      if (!cancelled) timer = setTimeout(() => void attemptRefresh(), 30_000)
    }
    timer = setTimeout(() => void attemptRefresh(), Math.max(0, refreshAt - Date.now()))
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() >= refreshAt) {
        clearTimeout(timer)
        void attemptRefresh()
      }
    })
    return () => {
      cancelled = true
      clearTimeout(timer)
      subscription.remove()
    }
  }, [expiresAt, handleAction, isTerminal])

  if (refreshState !== 'network-error' && refreshState !== 'retrying' && !isTerminal) return null

  const expiredMessage = isTerminal
    ? t('auth.sessionSignedOut')
    : refreshState === 'network-error'
      ? t('auth.sessionRefreshFailed')
      : t('auth.sessionExpired')

  return (
    <View
      style={[styles.wrapper, {
        paddingTop: insets.top + SPACING.s4,
        paddingLeft: Math.max(SPACING.s12, insets.left),
        paddingRight: Math.max(SPACING.s12, insets.right),
      }]}
      accessibilityRole="alert"
    >
      <View testID="expiry-warning-banner" style={styles.banner}>
        {guided ? <View testID="session-notice-orbit" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden><OrbitMascot size={48} state="parado" /></View> : null}
        <Text style={styles.text}>
          {isExpired || isTerminal ? (
            <Text style={styles.urgent}>{expiredMessage}</Text>
          ) : (
            t('auth.sessionExpiring', { minutes: minutesLeft ?? 0 })
          )}
        </Text>
        {isTerminal ? <PillButton variant="ghost" onClick={() => void handleAction()}>{t('auth.login')}</PillButton> : <IconButton label={t('auth.refresh')} onClick={() => void handleAction()} disabled={isRefreshing} loading={isRefreshing}><RefreshCw size={20} accessible={false} /></IconButton>}
      </View>
    </View>
  )
}

function createStyles(tokens: AppTokensV2) {
  return StyleSheet.create({
    wrapper: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: zLayers.toast,
    },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      borderRadius: radius.xl,
      ...insetHairlineRing,
      outlineColor: rgbaFromHex(tokens.statusOverdue, 0.28),
      backgroundColor: mixHexOver(tokens.bg, tokens.statusOverdue, 0.1),
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
      ...shadowsV2.shadow2,
    },
    text: {
      flex: 1,
      fontFamily: 'Geist_400Regular',
      fontVariant: ['tabular-nums'],
      fontSize: 14,
      color: tokens.fg2,
    },
    urgent: {
      color: tokens.statusOverdueText,
    },
  })
}
