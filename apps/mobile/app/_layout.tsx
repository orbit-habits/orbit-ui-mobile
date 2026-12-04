import { useAppToastNavigation } from '@/hooks/use-app-toast-navigation'
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { BackHandler, Platform, StyleSheet, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { OverlayHost } from '@/components/ui/overlay-host'
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider as NavigationThemeProvider,
  useGlobalSearchParams,
  usePathname,
  useRouter,
  useSegments,
  type ErrorBoundaryProps,
} from 'expo-router'
import { type Theme as NavigationTheme } from 'expo-router/react-navigation'
import { StatusBar } from 'expo-status-bar'
import * as Linking from 'expo-linking'
import { Providers, useCaptureReady } from '@/lib/providers'
import { useAuthStore } from '@/stores/auth-store'
import { Harness2446 } from '@/components/harness-2446'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'
import { GuidedSignInProvider } from '@/components/auth/guided-sign-in'
import { statusBarStyleForTheme } from '@/lib/status-bar-style'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useHasProAccess, useProfile } from '@/hooks/use-profile'
import { useOrbitMotionSync } from '@/hooks/use-mascot-motion'
import { useTimezoneAutoSync } from '@/hooks/use-timezone-auto-sync'
import { useHabitCountLoaded } from '@/hooks/use-habit-queries'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { syncWidgetTheme } from '@/lib/orbit-widget'
import {
  dismissOrFallback,
  getAndroidBackFallbackRoute,
} from '@/lib/back-navigation'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { buildUpgradeHref } from '@/lib/upgrade-route'
import { useUIStore } from '@/stores/ui-store'
import { useReferralPromptStore } from '@/stores/referral-prompt-store'
import {
  getReferralLevelMilestone,
  getMilestoneShareStreakKey,
  getMilestoneShareAchievementKey,
  getReviewMomentLevelKey,
  MARKETING_CONSENT_MILESTONE_KEY,
} from '@orbit/shared/stores'
import {
  formatAPIDate,
  isShareableAchievement,
  resolveShellChrome,
  resolveShellDestination,
  SHELL_ROOT_PATHS,
} from '@orbit/shared/utils'
import {
  isReviewMomentEligible,
  useReviewReminderStore,
} from '@/stores/review-reminder-store'
import { useLiveOnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useOnboardingFlush } from '@/hooks/use-onboarding-flush'
import { useRetainedOnboardingGuard } from '@/hooks/use-retained-onboarding-guard'
import { NotificationDeleteNotice } from '@/components/navigation/notification-delete-notice'
import {
  getNotificationDeleteNoticeSnapshot,
  subscribePendingNotificationDeleteIds,
} from '@/lib/pending-notification-deletes'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import { Shell412 } from '@/components/shell/shell-412'
import { PushHabitCreate } from '@/components/shell/push-habit-create'
import { Fab } from '@/components/ui/fab'
import { Plus } from '@/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { OverlayLayer } from '@/components/global-overlays'
import * as Sentry from '@sentry/react-native'
import { useOfflineNoticeContent } from '@/components/offline-notice'
import { CelebrationPanel } from '@/components/gamification/celebration-panel'
import { AppToast } from '@/components/ui/app-toast'
import { AppErrorScreen } from '@/components/ui/app-error-boundary'
import { FocusProvenanceView } from '@/components/ui/focus-provenance-view'
import { AstraConversation } from '@/components/chat/conversation'
import { Composer } from '@/components/shell/composer'
import { useChatComposer } from '@/hooks/use-chat-composer'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'
import { getAccountId, useAccountId } from '@/lib/account-scope'
import { readShowGeneralOnToday } from '@/lib/show-general-on-today-storage'
import { useOffline } from '@/hooks/use-offline'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { captureError } from '@/lib/sentry'
import { ThrottleScreen } from '@/components/throttle-screen'
import { UpgradeRequiredScreen } from '@/components/upgrade-required-screen'
import {
  captureBuildEnabled,
  captureRequestProbeIdFromUrl,
  captureRouteProbeId,
} from '@/lib/capture-mode'

function getNoNavigationNotice(
  isAuthenticated: boolean,
  topSegment: string | undefined,
  notificationDeleteNotice: ReactNode,
  offlineNotice: ReactNode,
) {
  if (!isAuthenticated) return undefined
  const routedOfflineNotice = topSegment === 'wrapped' ? null : offlineNotice
  if (notificationDeleteNotice === null && routedOfflineNotice === null) return undefined
  return <>{notificationDeleteNotice}{routedOfflineNotice}</>
}

function getComposerSelectedDate(date: string | string[] | undefined): string | undefined {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined
}

function getCreateDate(activeView: string, pathname: string, date: string | string[] | undefined, today: string): string | null {
  if (activeView !== 'today' || pathname !== '/') return null
  return getComposerSelectedDate(date) ?? today
}

function useComposerGeneralPreference(pathname: string): boolean {
  const accountId = useAccountId()
  const [snapshot, setSnapshot] = useState({ accountId, value: false })
  useEffect(() => {
    let active = true
    void readShowGeneralOnToday().then((value) => {
      if (active && getAccountId() === accountId) setSnapshot({ accountId, value })
    }).catch(() => {
      if (active && getAccountId() === accountId) setSnapshot({ accountId, value: false })
    })
    return () => { active = false }
  }, [accountId, pathname])
  return snapshot.accountId === accountId && snapshot.value
}

function AccountAutomaticEffects({ profile }: Readonly<{ profile: ReturnType<typeof useProfile>['profile'] }>) {
  useTimezoneAutoSync(profile)
  useOnboardingFlush()
  return null
}

function RootLayoutNav() {
  const { t } = useTranslation()
  const router = useRouter()
  const pathname = usePathname()
  useAppToastNavigation(pathname)
  const includeGeneral = useComposerGeneralPreference(pathname)
  const { from, date } = useGlobalSearchParams<{ from?: string | string[]; date?: string | string[] }>()
  const linkingUrl = Linking.useLinkingURL()
  const segments = useSegments()
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const captureReady = useCaptureReady()
  const { profile } = useProfile()
  useOrbitMotionSync(profile)
  const today = useCurrentDate(profile?.timeZone)
  const hasProAccess = useHasProAccess()
  const { count: totalHabitCount, isLoaded: habitCountLoaded } = useHabitCountLoaded()
  const { currentTheme, currentScheme } = useAppTheme()
  const setShowCreateModal = useUIStore((s) => s.setShowCreateModal)
  const lastDestination = useUIStore((s) => s.lastDestination)
  const activeView = useUIStore((s) => s.activeView)
  const todayFabHidden = useUIStore((state) => state.todayFabHidden)
  const setLastDestination = useUIStore((s) => s.setLastDestination)
  const astraConversationOpen = useUIStore((s) => s.astraConversationOpen)
  const setAstraConversationOpen = useUIStore((s) => s.setAstraConversationOpen)
  const offline = useOffline()
  const offlineNotice = useOfflineNoticeContent()
  const chat = useChatComposer({
    isOnline: offline.isOnline,
    offlineTitle: t('chat.offline.title'),
    pathname,
    today,
    selectedDate: getComposerSelectedDate(date),
    totalHabitCount: habitCountLoaded ? totalHabitCount : null,
    includeGeneral,
  })

  const topSegment = segments[0] as string | undefined
  const isNotFound = topSegment === '+not-found'
  const shellChrome = resolveShellChrome(pathname, lastDestination)
  const destination = resolveShellDestination(pathname)
  useEffect(() => {
    if (destination && !isNotFound && pathname !== '/upgrade') setLastDestination(destination)
  }, [destination, isNotFound, pathname, setLastDestination])
  const captureProbeId = captureRouteProbeId(pathname, topSegment)
  const captureRequestId = captureRequestProbeIdFromUrl(
    captureBuildEnabled,
    linkingUrl,
  )
  const hideAppShellChrome =
    pathname === '/habits/new' ||
    topSegment === 'login' ||
    topSegment === 'auth-callback' ||
    topSegment === 'chat' ||
    topSegment === 'step-up' ||
    topSegment === 'upgrade' ||
    topSegment === 'wrapped' ||
    topSegment === 'privacy' ||
    topSegment === 'terms' ||
    topSegment === 'r'

  const showBottomNav = isAuthenticated && !hideAppShellChrome
  const notificationDeleteNoticeOwner = useSyncExternalStore(
    subscribePendingNotificationDeleteIds,
    getNotificationDeleteNoticeSnapshot,
    getNotificationDeleteNoticeSnapshot,
  )
  const notificationDeleteNotice = notificationDeleteNoticeOwner === null ? null : <NotificationDeleteNotice />
  const conversation = {
    conversation: <AstraConversation chat={chat} />,
    conversationOpen: astraConversationOpen,
    conversationLabel: t('chat.title'),
  }
  const androidBackFallbackRoute = useMemo(
    () =>
      getAndroidBackFallbackRoute(pathname, {
        isAuthenticated,
        upgradeFrom: from,
      }),
    [from, isAuthenticated, pathname],
  )

  const handleCreate = useMemo(
    () => () => {
      if (profile !== undefined && !hasProAccess && habitCountLoaded && totalHabitCount >= 10) {
        router.push(buildUpgradeHref(pathname || '/'))
        return
      }

      setShowCreateModal(true)
    },
    [
      hasProAccess,
      habitCountLoaded,
      profile,
      pathname,
      router,
      setShowCreateModal,
      totalHabitCount,
    ],
  )

  useEffect(() => {
    if (!isAuthenticated) return
    syncWidgetTheme(currentScheme).catch(() => {})
  }, [currentScheme, isAuthenticated])

  useEffect(() => {
    if (Platform.OS !== 'android') return

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (dismissTopOverlay('system-back')) {
          return true
        }

        if (!androidBackFallbackRoute) return false

        dismissOrFallback(router, androidBackFallbackRoute)
        return true
      },
    )

    return () => subscription.remove()
  }, [androidBackFallbackRoute, router])

  return (
    <>
      <StatusBar
        animated={!captureBuildEnabled}
        hidden={captureBuildEnabled}
        style={statusBarStyleForTheme(currentTheme)}
      />

      <View style={{ flex: 1 }}>
        {showBottomNav ? (
          <Shell412
            safeAreaTop={isNotFound || pathname === '/search' || SHELL_ROOT_PATHS.includes(pathname)}
            {...conversation}
            composer={!isNotFound && shellChrome.composer ? (
              <Composer
                {...chat.composerProps}
                suggestions={chat.composerProps.suggestions}
                onOpenConversation={() => setAstraConversationOpen(true)}
                conversationLabel={t('todayAstra.openConversation')}
                onSend={chat.composerProps.onSend}
              />
            ) : undefined}
            notice={<>
              <CelebrationPanel />
              {notificationDeleteNotice}
              {offlineNotice}
            </>}
            tabBar={<DestinationTabBar pathname={pathname} notFound={isNotFound} />}
            fab={pathname === '/' && !todayFabHidden && !astraConversationOpen
              ? <AppCreateFab onCreate={handleCreate} />
              : undefined}
            astraButton={pathname === '/' && !isNotFound}
          >
            <RootStackScreens />
          </Shell412>
        ) : (
          <Shell412
            nav={false}
            safeAreaTop={isNotFound || pathname === '/search'}
            notice={getNoNavigationNotice(
              isAuthenticated,
              topSegment,
              notificationDeleteNotice,
              offlineNotice,
            )}
          >
            <RootStackScreens />
          </Shell412>
        )}

        {captureBuildEnabled && captureReady ? (
          <CaptureProbes
            captureProbeId={captureProbeId}
            captureRequestId={captureRequestId}
          />
        ) : null}
      </View>

      {isAuthenticated ? <PushHabitCreate pathname={pathname} date={getCreateDate(activeView, pathname, date, today)} /> : null}
      {isAuthenticated ? <AccountAutomaticEffects profile={profile} /> : null}
      <GlobalOverlays profile={profile} signedIn={isAuthenticated} />
      {!isAuthenticated ? <AppToast /> : null}
    </>
  )
}

function CaptureProbes({
  captureProbeId,
  captureRequestId,
}: Readonly<{
  captureProbeId: string
  captureRequestId: string | null
}>) {
  return (
    <>
      <View
        accessibilityLabel={captureProbeId}
        accessible
        collapsable={false}
        importantForAccessibility="yes"
        pointerEvents="none"
        style={styles.captureProbe}
        testID={captureProbeId}
      />
      {captureRequestId ? (
        <View
          accessibilityLabel={captureRequestId}
          accessible
          collapsable={false}
          importantForAccessibility="yes"
          pointerEvents="none"
          style={styles.captureProbe}
          testID={captureRequestId}
        />
      ) : null}
    </>
  )
}

function GlobalOverlays({
  profile,
  signedIn,
}: Readonly<{
  profile: ReturnType<typeof useProfile>['profile']
  signedIn: boolean
}>) {
  const canViewGamification = profile?.canViewGamification ?? false
  const gamification = useGamificationProfile(canViewGamification)
  const { clearLevelUp, leveledUp, newLevel } = gamification
  const enqueueCelebration = useUIStore((state) => state.enqueueCelebration)
  const armReferralPrompt = useReferralPromptStore((s) => s.armReferralPrompt)
  const armMilestoneSharePrompt = useReferralPromptStore(
    (s) => s.armMilestoneSharePrompt,
  )
  const armReviewPrompt = useReferralPromptStore((s) => s.armReviewPrompt)
  const armConsentPrompt = useReferralPromptStore((s) => s.armConsentPrompt)
  useEffect(() => {
    if (!leveledUp || newLevel === null) return
    enqueueCelebration('level-up', { level: newLevel })
    clearLevelUp()
  }, [clearLevelUp, enqueueCelebration, leveledUp, newLevel])
  useEffect(() => {
    if (
      profile?.hasCompletedOnboarding &&
      profile.hasSeenImportPrompt &&
      profile.marketingEmailConsent === null
    ) {
      armConsentPrompt(MARKETING_CONSENT_MILESTONE_KEY)
    }
  }, [
    profile?.hasCompletedOnboarding,
    profile?.hasSeenImportPrompt,
    profile?.marketingEmailConsent,
    armConsentPrompt,
  ])

  const pendingOnboardingAnswers = useOnboardingDraftStore((s) =>
    s.hasPendingAnswers(),
  )
  const pendingPro = useOnboardingProPending()
  const liveOnboardingActions = useLiveOnboardingActions()
  const draftHydrated = useOnboardingDraftStore((state) => state._hasHydrated)
  const showRetainedOnboarding = useRetainedOnboardingGuard(
    profile,
    pendingOnboardingAnswers || !draftHydrated,
    useOnboardingDraftStore((state) => state.pushRegistrationFailed),
  )

  useEffect(() => {
    if (gamification.leveledUp && gamification.newLevel) {
      armReferralPrompt(getReferralLevelMilestone(gamification.newLevel))
      if (
        isReviewMomentEligible(
          useReviewReminderStore.getState(),
          profile?.hasCompletedOnboarding ?? false,
          formatAPIDate(new Date()),
        )
      ) {
        armReviewPrompt(getReviewMomentLevelKey(gamification.newLevel))
      }
    }
  }, [
    gamification.leveledUp,
    gamification.newLevel,
    armReferralPrompt,
    armReviewPrompt,
    profile?.hasCompletedOnboarding,
  ])

  useEffect(() => {
    const crossedStreak = gamification.crossedStreakMilestones.at(-1) ?? null
    const shareableAchievement = gamification.newAchievements.find(
      isShareableAchievement,
    )
    const achievementKey = shareableAchievement
      ? getMilestoneShareAchievementKey(shareableAchievement.id)
      : null
    const candidateKey =
      crossedStreak !== null ? getMilestoneShareStreakKey(crossedStreak) : achievementKey
    if (candidateKey) {
      armMilestoneSharePrompt(candidateKey)
    }
  }, [
    gamification.crossedStreakMilestones,
    gamification.newAchievements,
    armMilestoneSharePrompt,
  ])

  return (
    <OverlayLayer
      signedIn={signedIn}
      hasCompletedOnboarding={profile?.hasCompletedOnboarding ?? false}
      showRetainedOnboarding={showRetainedOnboarding}
      showPendingPro={pendingPro === true}
      pendingProLoaded={pendingPro !== undefined}
      onboardingActions={liveOnboardingActions}
    />
  )
}

function RootLayoutContent() {
  const { currentScheme, currentTheme, surfaces } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const navigationTheme = useMemo<NavigationTheme>(() => {
    const baseTheme = currentTheme === 'dark' ? DarkTheme : DefaultTheme

    return {
      ...baseTheme,
      dark: currentTheme === 'dark',
      colors: {
        ...baseTheme.colors,
        primary: tokens.primary,
        background: surfaces.screen.backgroundColor,
        card: surfaces.elevated.backgroundColor,
        text: tokens.fg1,
        border: tokens.hairline,
        notification: tokens.primary,
      },
    }
  }, [
    tokens.hairline,
    tokens.primary,
    tokens.fg1,
    currentTheme,
    surfaces.elevated.backgroundColor,
    surfaces.screen.backgroundColor,
  ])

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <FocusProvenanceView
        style={[
          styles.shellRoot,
          { backgroundColor: surfaces.screen.backgroundColor },
        ]}
      >
        <OverlayHost>
          <RootLayoutNav />
          <ThrottleScreen />
          <UpgradeRequiredScreen />
        </OverlayHost>
        <Harness2446 />
      </FocusProvenanceView>
    </NavigationThemeProvider>
  )
}


function AppCreateFab({ onCreate }: Readonly<{ onCreate: () => void }>) {
  const { t } = useTranslation()
  return (
    <View pointerEvents="box-none">
      <Fab label={t('nav.createHabit')} onClick={onCreate}>
        <Plus size={24} strokeWidth={2} />
      </Fab>
    </View>
  )
}

const styles = StyleSheet.create({
  shellRoot: {
    flex: 1,
    overflow: 'hidden',
  },
  captureProbe: {
    height: 1,
    left: 0,
    position: 'absolute',
    top: 0,
    width: 1,
  },
})

function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Providers>
        <PushNotificationsProvider>
          <GuidedSignInProvider><RootLayoutContent /></GuidedSignInProvider>
        </PushNotificationsProvider>
      </Providers>
    </GestureHandlerRootView>
  )
}

export default Sentry.wrap(RootLayout)

export function ErrorBoundary({ error, retry }: Readonly<ErrorBoundaryProps>) {
  useEffect(() => {
    captureError(error)
  }, [error])

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppErrorScreen error={error} retry={() => void retry()} standalone />
    </GestureHandlerRootView>
  )
}
