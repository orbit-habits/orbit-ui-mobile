import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import * as SplashScreen from 'expo-splash-screen'
import { reconcileSessionOnForeground } from './session-resume'
import { QueryClientProvider } from '@tanstack/react-query'
import { attachAllDoneReconciliation, profileKeys, QUERY_STALE_TIMES, resetAccountQueries } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { profileSchema } from '@orbit/shared/types/profile'
import { useFonts } from 'expo-font'
import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
} from '@expo-google-fonts/geist'
import {
  GeistMono_500Medium,
} from '@expo-google-fonts/geist-mono'
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
} from '@expo-google-fonts/space-grotesk'
import { saveHeldChanges } from '@/lib/held-changes'
import { queryClient, restoreQueryCache, persistQueryCache, clearPersistedQueryCache } from './query-client'
import { syncWidgetData } from './orbit-widget'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'
import { AppState, type AppStateStatus, View } from 'react-native'
import { createTokensV2, getRuntimeTheme } from './theme'
import { ThemeProvider } from './theme-provider'
import { ShellSkeleton } from '@/components/ui/shell-skeleton'
import { useOffline } from '@/hooks/use-offline'
import { AccountEventConnection } from './account-event-connection'
import { useOnboardingDraftHydrated } from '@/stores/onboarding-draft-store'
import { useGlobalSearchParams, useSegments } from 'expo-router'
import { ReduceMotion, ReducedMotionConfig } from 'react-native-reanimated'
import {
  captureBuildEnabled,
  captureTupleKey,
  resolveCapturePreferences,
  type CapturePreferences,
} from './capture-mode'
import { pinCaptureAnimationDurations } from './capture-animation-pin'
import { i18n } from './i18n'
import { StoreBillingProvider } from '@/hooks/store-billing-provider'
import { PostHogProvider } from 'posthog-react-native'
import { useConfig } from '@/hooks/use-config'
import { applyPostHogGate, captureScreen, posthog } from './posthog'
import { openPreAccount } from './pre-account-analytics'
import * as Sentry from '@sentry/react-native'
import { extractBackendStatus, isNetworkUnavailableError } from '@orbit/shared/utils'
import { retirePersistentReminder } from './retired-persistent-reminder'
import { captureError } from './sentry'
import { apiClient } from './api-client'

void SplashScreen.preventAutoHideAsync()
void retirePersistentReminder().catch(captureError)
if (captureBuildEnabled) pinCaptureAnimationDurations()

function syncWidgetDataSafely() {
  void syncWidgetData().catch((error: unknown) => {
    if (extractBackendStatus(error) !== 401 && !isNetworkUnavailableError(error)) {
      Sentry.captureException(error)
    }
  })
}

/** Longest the native splash waits for startup. Past it the shell renders and startup finishes in the background. */
export const BOOT_DEADLINE_MS = 8000

interface ProvidersProps {
  children: ReactNode
}

const CaptureReadinessContext = createContext(true)

export function useCaptureReady() {
  return useContext(CaptureReadinessContext)
}

function OfflineManager() {
  useOffline(true)
  return null
}

function PostHogGate() {
  const { config, isFetchedAfterMount, isFetching, refetch } = useConfig()
  const enabled = isFetchedAfterMount && !isFetching ? config.features.analytics?.enabled === true : undefined
  const segments = useSegments()
  const screen = segments.join('/') || 'index'

  useEffect(() => {
    void refetch()
  }, [refetch])

  useEffect(() => {
    void applyPostHogGate(enabled).then(() => {
      if (enabled) captureScreen(screen)
    })
  }, [enabled, screen])

  return null
}

function PreAccountGate() {
  const signedOut = useAuthStore((s) => !s.isLoading && s.sessionPhase === 'signed-out')

  useEffect(() => {
    if (signedOut) openPreAccount()
  }, [signedOut])

  return null
}

function AuthInitializer({
  capturePreferences,
  children,
}: Readonly<{
  capturePreferences: CapturePreferences | null
  children: ReactNode
}>) {
  const initialize = useAuthStore((s) => s.initialize)
  const captureTuple = captureTupleKey(capturePreferences)
  const [appliedCaptureTuple, setAppliedCaptureTuple] = useState<string | null>(null)
  const ready = appliedCaptureTuple === captureTuple
  const onboardingDraftHydrated = useOnboardingDraftHydrated()
  const runtimeTheme = getRuntimeTheme()
  const runtimeTokens = createTokensV2(runtimeTheme.scheme, runtimeTheme.themeMode)
  const [hasRenderedApp, setHasRenderedApp] = useState(false)
  const [bootDeadlinePassed, setBootDeadlinePassed] = useState(false)
  const [fontsLoaded, fontError] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    GeistMono_500Medium,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
  })

  useEffect(() => {
    let abandoned = false
    async function boot() {
      let isAuthenticated = false

      try {
        await initialize()
        const session = useAuthStore.getState()
        isAuthenticated = session.isAuthenticated
      } catch (error) {
        Sentry.captureException(error)
      }

      if (capturePreferences) {
        await i18n.changeLanguage(capturePreferences.locale)
      }

      if (isAuthenticated) {
        try {
          await restoreQueryCache()
        } catch {
          // WHY: restoreQueryCache reports its own storage errors, and the profile prefetch below fetches from the network: https://github.com/thomasluizon/orbit-tickets/issues/2704
        }
        const hasCachedProfile = queryClient.getQueryData(profileKeys.detail()) !== undefined
        const profileRefresh = queryClient.prefetchQuery({
          queryKey: profileKeys.detail(),
          queryFn: async ({ signal }) => {
            const controller = new AbortController()
            const abort = () => controller.abort()
            signal.addEventListener('abort', abort, { once: true })
            const timeout = setTimeout(abort, 10000)
            try {
              return await apiClient(API.profile.get, { signal: controller.signal, skipAuthRecovery: true }, profileSchema)
            } finally {
              clearTimeout(timeout)
              signal.removeEventListener('abort', abort)
            }
          },
          staleTime: QUERY_STALE_TIMES.profile,
          retry: false,
          networkMode: 'always',
        })
        if (!hasCachedProfile) await profileRefresh
        syncWidgetDataSafely()
      } else {
        await resetAccountQueries(queryClient, 'signed-out')
        try {
          await clearPersistedQueryCache()
        } catch {
          // WHY: clearPersistedQueryCache reports its own storage errors, and resetAccountQueries above already cleared the live cache: https://github.com/thomasluizon/orbit-tickets/issues/2704
        }
      }

      if (!abandoned) setAppliedCaptureTuple(captureTuple)
    }
    void boot()
    return () => {
      abandoned = true
    }
  }, [captureTuple, capturePreferences, initialize])

  useEffect(() => {
    const handleAppState = (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        void persistQueryCache()
        void saveHeldChanges()
      }

      if (nextState === 'active') {
        reconcileSessionOnForeground()
          .then(() => {
            syncWidgetDataSafely()
          })
          .catch((error: unknown) => {
            Sentry.captureException(error)
          })
      }
    }
    const subscription = AppState.addEventListener('change', handleAppState)
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setBootDeadlinePassed(true), BOOT_DEADLINE_MS)
    return () => clearTimeout(timer)
  }, [])

  const fontsSettled = fontsLoaded || fontError !== null
  const appReady = ready && fontsSettled && onboardingDraftHydrated
  const shellReleased = appReady || bootDeadlinePassed
  const coverShell = !appReady && !(ready && bootDeadlinePassed)

  if (shellReleased && !hasRenderedApp) setHasRenderedApp(true)

  useEffect(() => {
    if (!shellReleased) return
    void SplashScreen.hideAsync()
  }, [shellReleased])

  if (!shellReleased && !hasRenderedApp) {
    return <View testID="startup-canvas" style={{ flex: 1, backgroundColor: runtimeTokens.bg }} />
  }

  return (
    <CaptureReadinessContext.Provider value={appReady}>
      <ThemeProvider captureTheme={capturePreferences?.theme ?? null}>
        <View style={{ flex: 1 }}>
          {posthog ? <PostHogGate /> : null}
          {posthog ? <PreAccountGate /> : null}
          <OfflineManager />
          <AccountEventConnection />
          <StoreBillingProvider>{children}</StoreBillingProvider>
          {coverShell ? <ShellSkeleton /> : null}
        </View>
      </ThemeProvider>
    </CaptureReadinessContext.Provider>
  )
}

export function Providers({ children }: Readonly<ProvidersProps>) {
  const parameters = useGlobalSearchParams<{
    captureLocale?: string | string[]
    captureTheme?: string | string[]
  }>()
  const captureLocale = Array.isArray(parameters.captureLocale)
    ? parameters.captureLocale[0]
    : parameters.captureLocale
  const captureTheme = Array.isArray(parameters.captureTheme)
    ? parameters.captureTheme[0]
    : parameters.captureTheme
  const capturePreferences = useMemo(
    () => resolveCapturePreferences(captureBuildEnabled, { captureLocale, captureTheme }),
    [captureLocale, captureTheme],
  )

  useEffect(() => attachAllDoneReconciliation(queryClient, useUIStore.getState), [])

  const content = (
    <QueryClientProvider client={queryClient}>
      <ReducedMotionConfig
        mode={captureBuildEnabled ? ReduceMotion.Always : ReduceMotion.System}
      />
      <AuthInitializer capturePreferences={capturePreferences}>
        {children}
      </AuthInitializer>
    </QueryClientProvider>
  )

  if (!posthog) return content
  return (
    <PostHogProvider client={posthog} autocapture={{ captureScreens: false, captureTouches: false }}>
      {content}
    </PostHogProvider>
  )
}
