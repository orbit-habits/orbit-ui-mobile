import { useAppToastNavigation } from '@/hooks/use-app-toast-navigation'
import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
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
import { useFirstPageShown } from '@/lib/first-page'
import { useAuthStore } from '@/stores/auth-store'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'
import { statusBarStyleForTheme } from '@/lib/status-bar-style'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useHasProAccess, useProfile } from '@/hooks/use-profile'
import { useOrbitMotionSync } from '@/hooks/use-mascot-motion'
import { useShowGeneralOnTodayMigration } from '@/hooks/use-show-general-on-today'
import { useHeldShellChrome } from '@/hooks/use-held-shell-chrome'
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
import { useOverlayOpen } from '@/hooks/use-overlay-back'
import { EdgeSwipeBack } from '@/components/navigation/edge-swipe-back'
import { buildUpgradeHref } from '@/lib/upgrade-route'
import { useUIStore } from '@/stores/ui-store'
import { usePageComposerSlot } from '@/stores/page-composer-slot'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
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
import { useOnboardingHold } from '@/stores/onboarding-hold'
import { useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useOnboardingFlush } from '@/hooks/use-onboarding-flush'
import { useRetainedOnboardingGuard } from '@/hooks/use-retained-onboarding-guard'
import { NotificationDeleteNotice } from '@/components/navigation/notification-delete-notice'
import {
  getNotificationDeleteNoticeSnapshot,
  subscribePendingNotificationDeleteIds,
} from '@orbit/shared/utils/pending-notification-deletes'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import { Shell412 } from '@/components/shell/shell-412'
import { PushHabitCreate } from '@/components/shell/push-habit-create'
import { SceneHost } from '@/components/scene'
import { CreateButton } from '@/components/navigation/create-button'
import { useTranslation } from 'react-i18next'
import { OverlayLayer } from '@/components/global-overlays'
import { SkipQuestionHost } from '@/components/habits/skip-question-sheet'
import * as Sentry from '@sentry/react-native'
import { useOfflineNoticeContent } from '@/components/offline-notice'
import { CelebrationPanel } from '@/components/gamification/celebration-panel'
import { AppToast } from '@/components/ui/app-toast'
import { AppErrorScreen } from '@/components/ui/app-error-boundary'
import { FocusProvenanceView } from '@/components/ui/focus-provenance-view'
import { ChatComposerProvider, ShellChatComposer, ShellChatConversation } from '@/components/chat/chat-composer-provider'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'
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

function AccountAutomaticEffects({ profile }: Readonly<{ profile: ReturnType<typeof useProfile>['profile'] }>) {
  useTimezoneAutoSync(profile)
  useOnboardingFlush()
  return null
}

const SHELL_CHROME_FREE_SEGMENTS: readonly (string | undefined)[] = [
  'login', 'auth-callback', 'chat', 'step-up', 'upgrade', 'wrapped', 'privacy', 'terms', 'r',
]

const HELD_CHROME_ROUTES: Readonly<Record<string, string>> = {
  '/habits/new': 'habits/new',
  '/upgrade': 'upgrade',
  '/chat': 'chat',
  '/wrapped': 'wrapped',
  '/step-up': 'step-up',
}

function hidesShellChrome(pathname: string, topSegment: string | undefined, heldFrom: string | null) {
  if (heldFrom !== null) return false
  if (pathname === '/habits/new') return true
  return SHELL_CHROME_FREE_SEGMENTS.includes(topSegment)
}

function ShellTabBar({ bar, pathname, notFound, onCreate }: Readonly<{ bar: boolean; pathname: string; notFound: boolean; onCreate: () => void }>) {
  const { t } = useTranslation()
  const selecting = useUIStore((state) => state.isSelectMode || state.barHolds > 0)
  const pageShown = useFirstPageShown()
  if (!bar || selecting || !pageShown) return null
  return <DestinationTabBar pathname={pathname} notFound={notFound} create={<CreateButton label={t('nav.createHabit')} onPress={onCreate} />} />
}

function RootLayoutNav() {
  const { t } = useTranslation()
  const router = useRouter()
  const pathname = usePathname()
  useAppToastNavigation(pathname)
  const { from, date } = useGlobalSearchParams<{ from?: string | string[]; date?: string | string[] }>()
  const linkingUrl = Linking.useLinkingURL()
  const segments = useSegments()
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const captureReady = useCaptureReady()
  const { profile, refetch } = useProfile()
  useOrbitMotionSync(profile)
  const today = useCurrentDate(profile?.timeZone)
  const hasProAccess = useHasProAccess()
  const { count: totalHabitCount, isLoaded: habitCountLoaded } = useHabitCountLoaded()
  const { savedTheme, currentScheme } = useAppTheme()
  const setShowCreateModal = useUIStore((s) => s.setShowCreateModal)
  const activeView = useUIStore((s) => s.activeView)
  const setLastDestination = useUIStore((s) => s.setLastDestination)
  const aiConversationOpen = useUIStore((s) => s.aiConversationOpen)
  const offline = useOffline()
  useShowGeneralOnTodayMigration(profile?.showGeneralOnToday, offline.isOnline, refetch)
  const offlineNotice = useOfflineNoticeContent()
  const topSegment = segments[0] as string | undefined
  const isNotFound = topSegment === '+not-found'
  const shellChrome = resolveShellChrome(pathname)
  const pageComposerSlot = usePageComposerSlot((state) => state.slot)
  const destination = resolveShellDestination(pathname)
  useEffect(() => {
    if (destination && !isNotFound && pathname !== '/upgrade') setLastDestination(destination)
  }, [destination, isNotFound, pathname, setLastDestination])
  const captureProbeId = captureRouteProbeId(pathname, topSegment)
  const captureRequestId = captureRequestProbeIdFromUrl(
    captureBuildEnabled,
    linkingUrl,
  )
  const heldRoute = HELD_CHROME_ROUTES[pathname]
  const heldFrom = useHeldShellChrome(pathname, heldRoute !== undefined, heldRoute ?? '')
  const hideAppShellChrome = hidesShellChrome(pathname, topSegment, heldFrom)

  const showBottomNav = isAuthenticated && !hideAppShellChrome
  const shellPathname = heldFrom ?? pathname
  const notificationDeleteNoticeOwner = useSyncExternalStore(
    subscribePendingNotificationDeleteIds,
    getNotificationDeleteNoticeSnapshot,
    getNotificationDeleteNoticeSnapshot,
  )
  const notificationDeleteNotice = notificationDeleteNoticeOwner === null ? null : <NotificationDeleteNotice />
  const conversation = {
    conversation: <ShellChatConversation />,
    conversationOpen: aiConversationOpen,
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
    syncWidgetTheme(currentScheme).catch(() => {
      // WHY: A failed sync leaves the old widget theme until the next theme change or app start: https://github.com/orbit-habits/orbit-tickets/issues/2704
    })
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
    <ChatComposerProvider
      showGeneralOnToday={profile?.showGeneralOnToday}
      isOnline={offline.isOnline}
      offlineTitle={t('chat.offline.title')}
      pathname={pathname}
      today={today}
      selectedDate={getComposerSelectedDate(date)}
      totalHabitCount={habitCountLoaded ? totalHabitCount : null}
    >
      <StatusBar
        animated={!captureBuildEnabled}
        hidden={captureBuildEnabled}
        style={statusBarStyleForTheme(savedTheme)}
      />

      <SceneHost warm>
        {showBottomNav ? (
          <Shell412
            safeAreaTop={isNotFound || shellPathname === '/search' || SHELL_ROOT_PATHS.includes(shellPathname)}
            {...conversation}
            composer={!isNotFound && shellChrome.composer && pageComposerSlot === 'shell' ? <ShellChatComposer kind={shellChrome.composerKind} /> : undefined}
            sheets={<CelebrationPanel />}
            notice={<>
              {notificationDeleteNotice}
              {offlineNotice}
            </>}
            tabBar={<ShellTabBar bar={shellChrome.bar} pathname={shellPathname} notFound={isNotFound} onCreate={handleCreate} />}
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
      </SceneHost>

      {isAuthenticated ? <PushHabitCreate pathname={pathname} date={getCreateDate(activeView, pathname, date, today)} /> : null}
      {isAuthenticated ? <AccountAutomaticEffects profile={profile} /> : null}
      <GlobalOverlays profile={profile} signedIn={isAuthenticated} />
      {!isAuthenticated ? <AppToast /> : null}
    </ChatComposerProvider>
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
  const pathname = usePathname()
  const canViewGamification = profile?.canViewGamification ?? false
  const gamification = useGamificationProfile(canViewGamification)
  const { clearLevelUp, leveledUp, newLevel } = gamification
  const enqueueCelebration = useUIStore((state) => state.enqueueCelebration)
  const armReferralPrompt = useEngagementPromptStore((s) => s.armReferralPrompt)
  const armMilestoneSharePrompt = useEngagementPromptStore(
    (s) => s.armMilestoneSharePrompt,
  )
  const armReviewPrompt = useEngagementPromptStore((s) => s.armReviewPrompt)
  const armConsentPrompt = useEngagementPromptStore((s) => s.armConsentPrompt)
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
  const onboardingHeld = useOnboardingHold((state) => state.held)
  const showRetainedOnboarding = useRetainedOnboardingGuard(
    profile,
    pendingOnboardingAnswers || !draftHydrated || onboardingHeld,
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
    <>
    <OverlayLayer
      onboardingCovered={pathname === '/terms' || pathname === '/privacy'}
      signedIn={signedIn}
      hasCompletedOnboarding={profile?.hasCompletedOnboarding ?? false}
      showRetainedOnboarding={showRetainedOnboarding}
      showPendingPro={pendingPro === true}
      pendingProLoaded={pendingPro !== undefined}
      onboardingActions={liveOnboardingActions}
    />
    {signedIn ? <SkipQuestionHost /> : null}
    </>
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
      </FocusProvenanceView>
    </NavigationThemeProvider>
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

function closeTopOverlay() {
  dismissTopOverlay('system-back')
}

function OverlayEdgeSwipe({ children }: Readonly<{ children: ReactNode }>) {
  return <EdgeSwipeBack enabled={useOverlayOpen()} onBack={closeTopOverlay}>{children}</EdgeSwipeBack>
}

function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <OverlayEdgeSwipe>
        <Providers>
          <PushNotificationsProvider>
            <RootLayoutContent />
          </PushNotificationsProvider>
        </Providers>
      </OverlayEdgeSwipe>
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
