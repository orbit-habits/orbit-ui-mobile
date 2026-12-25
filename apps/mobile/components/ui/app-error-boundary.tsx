import { useEffect, useState, useTransition } from 'react'
import { AppState, ScrollView, Text, useWindowDimensions } from 'react-native'
import { useShellSideInsets } from '@/components/shell/shell-side-insets'
import { SafeAreaView } from 'react-native-safe-area-context'
import { getErrorSurface, getRetryCountdown } from '@orbit/shared/utils'
import { i18n } from '@/lib/i18n'
import { createTokensV2, getRuntimeTheme } from '@/lib/theme'
import { ThemedButton, PillButton } from '@/components/ui/pill-button'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { MomentScreen } from '@/components/kit/screens'
import { Caption } from '@/components/kit/words'
import { usePaperTokens } from '@/components/kit/paper'
import { OfflineMoment } from '@/components/pro/offline-moment'
import { useOffline } from '@/hooks/use-offline'
import { errorSurfaceStyles as styles } from './error-surface-styles'

type ErrorScreenProps = Readonly<{ error: unknown; retry: () => void | Promise<void>; standalone?: boolean }>
type ErrorCountdown = NonNullable<ReturnType<typeof getRetryCountdown>>

function useRetryWait(retryAt: number | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (retryAt === null) return
    const update = () => setNow(Date.now())
    const interval = setInterval(update, 250)
    const subscription = AppState.addEventListener('change', update)
    return () => { clearInterval(interval); subscription.remove() }
  }, [retryAt])
  const countdown = retryAt === null ? null : getRetryCountdown(retryAt, now)
  return { countdown, waiting: countdown !== null && countdown.seconds > 0 }
}

function StandaloneFailure({ tokens, countdown, waiting, retrying, requestId, onRetry }: Readonly<{ tokens: ReturnType<typeof createTokensV2>; countdown: ErrorCountdown | null; waiting: boolean; retrying: boolean; requestId: string | null | undefined; onRetry: () => void }>) {
  'use no memo' // WHY: React Compiler would cache the translated text, so a language change would not show. https://react.dev/reference/react-compiler/directives/use-no-memo
  const sideInsets = useShellSideInsets()
  const { width } = useWindowDimensions()
  const mascotSize = useStateMascotSize()
  const horizontal = styles.root.paddingHorizontal
  return (
    <ScrollView style={{ backgroundColor: tokens.bg }} contentContainerStyle={[styles.root, styles.flow, { paddingLeft: horizontal + sideInsets.left, paddingRight: horizontal + sideInsets.right }]} testID={countdown ? 'throttle-screen' : 'failure-screen'}>
      <OrbitMascot size={mascotSize} tokens={tokens} />
      <Text accessibilityRole="header" textBreakStrategy="simple" android_hyphenationFrequency="none" style={[styles.title, width >= 1024 && styles.titleWide, { color: tokens.fg1 }]}>{i18n.t(countdown ? 'errorScreen.throttleTitle' : 'errorScreen.title')}</Text>
      <Text style={[styles.body, { color: tokens.fg2 }]}>{i18n.t(countdown ? 'errorScreen.throttleBody' : 'errorScreen.body')}</Text>
      {countdown ? <Text accessibilityRole="timer" style={[styles.countdown, { color: tokens.fg1 }]}>{countdown.label}</Text> : null}
      <ThemedButton tokens={tokens} variant={waiting ? 'ghost' : 'primary'} disabled={waiting} loading={retrying} onClick={onRetry}>{i18n.t('errorScreen.retry')}</ThemedButton>
      {!countdown && requestId ? <Text selectable style={[styles.reference, { color: tokens.fg3 }]}>{i18n.t('errorScreen.reference', { requestId })}</Text> : null}
    </ScrollView>
  )
}

function FailureMoment({ countdown, waiting, retrying, requestId, onRetry }: Readonly<{ countdown: ErrorCountdown | null; waiting: boolean; retrying: boolean; requestId: string | null | undefined; onRetry: () => void }>) {
  'use no memo' // WHY: React Compiler would cache the translated text, so a language change would not show. https://react.dev/reference/react-compiler/directives/use-no-memo
  const paper = usePaperTokens()
  return (
    <MomentScreen
      announce="alert"
      bar={false}
      title={countdown ? i18n.t('pro.slow.title') : i18n.t('errorScreen.title').replace(/ (?=\S+$)/, '|')}
      line={i18n.t(countdown ? 'errorScreen.throttleBody' : 'errorScreen.body')}
      scene={{ act: countdown ? 'nap' : 'tumble', options: countdown ? { target: 'sky', size: 1.5 } : { target: 'sky' } }}
      ways={<>
        <PillButton variant={waiting ? 'ghost' : 'primary'} disabled={waiting} loading={retrying} onClick={onRetry}>{i18n.t('errorScreen.retry')}</PillButton>
        {!countdown && requestId ? <Caption>{i18n.t('errorScreen.reference', { requestId })}</Caption> : null}
      </>}
    >
      {countdown ? <Text accessibilityRole="timer" style={{ fontSize: 20, color: paper.fg1, fontVariant: ['tabular-nums'] }}>{countdown.label}</Text> : null}
    </MomentScreen>
  )
}

export function AppErrorScreen({ error, retry, standalone = false }: ErrorScreenProps) {
  'use no memo' // WHY: React Compiler would cache the theme and the copy of the first render. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { isOnline } = useOffline()
  // WHY: The root error screen must render even if theme state is missing: https://github.com/thomasluizon/orbit-tickets/issues/1737
  const runtimeTheme = getRuntimeTheme() as ReturnType<typeof getRuntimeTheme> | undefined
  const tokens = createTokensV2('orange', runtimeTheme?.themeMode === 'light' ? 'light' : 'dark')
  const { requestId, retryAt } = getErrorSurface(error)
  const { countdown, waiting } = useRetryWait(retryAt)
  const [retrying, startRetry] = useTransition()
  const handleRetry = () => {
    if (retryAt !== null && getRetryCountdown(retryAt, Date.now()).seconds > 0) return
    startRetry(async () => { await retry() })
  }
  if (!standalone && !isOnline && countdown === null) return <OfflineMoment onRetry={handleRetry} />
  const shown = { countdown, waiting, retrying, requestId, onRetry: handleRetry }
  if (!standalone) return <FailureMoment {...shown} />
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: tokens.bg }}>
      <StandaloneFailure tokens={tokens} {...shown} />
    </SafeAreaView>
  )
}
