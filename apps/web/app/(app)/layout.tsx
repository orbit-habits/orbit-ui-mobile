'use client'

import { buildUpgradeHref } from '@orbit/shared/utils'
import { useQueryClient } from '@tanstack/react-query'
import { openCurrentProactiveItem } from '@/lib/proactive-item'
import { readConversationEntry } from '@/lib/conversation-entry-query'

import { useEffect, useCallback, useId, useState, useLayoutEffect, Suspense } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types'
import { useTranslations } from 'next-intl'
import { Providers } from '@/lib/providers'
import { DestinationShell } from '@/components/shell/destination-shell'
import { SkipQuestionHost } from '@/components/habits/skip-question-host'
import { PushHabitCreate } from '@/components/shell/push-habit-create'
import { NotificationDeleteNotice } from '@/components/navigation/notification-delete-notice'
import { KeptChecksNotice, KeptChecksSync } from '@/components/shell/kept-checks-notice'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'
import { TrialExpiredModal } from '@/components/ui/trial-expired-modal'
import { ExpiryWarning } from '@/components/ui/expiry-warning'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { RetainedOnboardingOverlay } from '@/components/onboarding/retained-onboarding-overlay'
import { CelebrationPanel } from '@/components/gamification/celebration-panel'
import { ReferralPrompt } from '@/components/referral/referral-prompt'
import { MilestoneSharePrompt } from '@/components/milestone-share/milestone-share-prompt'
import { MarketingConsentPrompt } from '@/components/marketing-consent/marketing-consent-prompt'
import { useProfile } from '@/hooks/use-profile'
import { useColorScheme } from '@/hooks/use-color-scheme'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { useOrbitMotionSync } from '@/hooks/use-mascot-motion'
import { useOffline } from '@/hooks/use-offline'
import { useOfflineNavigation } from '@/hooks/use-offline-navigation'
import { OfflineMoment } from '@/components/pro/offline-moment'
import { useTimezoneAutoSync } from '@/hooks/use-timezone-auto-sync'
import { getHeldAccountId, useAuthStore, useHeldAccountId } from '@/stores/auth-store'
import { useHabitCountLoaded } from '@/hooks/use-habit-queries'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import {
  getReferralLevelMilestone,
  getMilestoneShareAchievementKey,
  getMilestoneShareStreakKey,
  hasOpenPromptBlockingOverlay,
  MARKETING_CONSENT_MILESTONE_KEY,
} from '@orbit/shared/stores'
import { dismissCalendarImport } from '@/lib/actions/calendar'
import { dismissImportPrompt } from '@/lib/actions/onboarding'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAppToast } from '@/hooks/use-app-toast'
import { useOnboardingCompletionQueue } from '@/hooks/use-onboarding-completion-queue'
import { useOnboardingHold } from '@/stores/onboarding-hold'
import { useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useOnboardingFlush } from '@/hooks/use-onboarding-flush'
import { useRetainedOnboardingGuard, useRetainedOnboardingSession } from '@/hooks/use-retained-onboarding-guard'
import { useAccountScopedState, useResetOnAccountChange } from '@/hooks/use-session-reset'
import {
  useOnboardingDraftHydrated,
  useOnboardingHasPendingAnswers,
  useOnboardingDraftStore,
} from '@/stores/onboarding-draft-store'
import { CHAT_DRAFT_STORAGE_KEY } from '@orbit/shared/hooks'
import { usePageComposerSlot } from '@/stores/page-composer-slot'
import { ChatComposerProvider, ChatFileInputs, ShellChatComposer, ShellChatConversation } from '@/components/chat/chat-composer-provider'
import { warmConversation } from '@/components/chat/conversation-load'
import { watchKeyboardViewport } from '@/hooks/use-keyboard-viewport'
import { afterPaint } from '@/lib/after-paint'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { RouteTransitionShell } from '@/components/motion/route-transition-shell'
import { CommandPaletteBackground } from '@/components/command/command-palette'
import { TodayProvider, useToday } from './today-provider'
import { useShowGeneralOnToday, useShowGeneralOnTodayMigration } from '@/hooks/use-show-general-on-today'
import { useProfileLanguageSync } from '@/hooks/use-profile-language-sync'
import {
  isCalendarPromptCriteriaMet,
  isImportPromptCriteriaMet,
  shouldSuppressOnboardingOverlay,
} from './onboarding-overlay-state'
import { ApiFetchI18nProvider } from '@/lib/api-fetch-i18n-provider'
import { setRouteTransitionIntent } from '@/lib/motion/route-intent'
import { resolveShellChrome, isShareableAchievement, SHELL_ROOT_PATHS } from '@orbit/shared/utils'
import { AccountEventConnection } from '@/lib/account-event-connection'
import { isPublicPath } from '@/lib/public-paths'
import { useHasSessionCookie } from '@/lib/session-cookie-provider'

export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const pathname = usePathname()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const sessionInactive = useAuthStore((state) => state.sessionInactive)
  const sessionRefreshFailed = useAuthStore((state) => state.sessionRefreshFailed)
  const hasSessionCookie = useHasSessionCookie()
  const restoringAboutSession = pathname === '/about' && hasSessionCookie && !sessionInactive && !sessionRefreshFailed
  if (!isAuthenticated && !restoringAboutSession && isPublicPath(pathname)) return <>{children}<AppToastHost placement="page" /></>
  return (
    <Providers>
      <AccountEventConnection />
      <TodayProvider>
        <AppLayoutContent>{children}</AppLayoutContent>
      </TodayProvider>
    </Providers>
  )
}

function OpenAiFromQuery({ pathname, onOpen }: Readonly<{
  pathname: string
  onOpen: (open: boolean) => void
}>) {
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()

  useEffect(() => {
    const entry = readConversationEntry(searchParams)
    if (!entry) return
    if (entry === 'proactive') void openCurrentProactiveItem(queryClient)
    else onOpen(true)
    window.history.replaceState(null, '', pathname)
  }, [onOpen, pathname, queryClient, searchParams])

  return null
}

const DESTINATION_INTENT_EVENTS = ['pointerover', 'touchstart', 'focusin'] as const

function resolveDestinationHref(target: EventTarget | null): string | null {
  const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
  const href = element?.closest('a[href]')?.getAttribute('href')
  if (!href || href.startsWith('#') || !URL.canParse(href, globalThis.location.href)) return null
  const url = new URL(href, globalThis.location.href)
  if (url.origin !== globalThis.location.origin || !SHELL_ROOT_PATHS.includes(url.pathname)) return null
  return `${url.pathname}${url.search}`
}

// WHY: a touch or a hover on the plus starts the form code before the press ends, and an import() inside a component stops the compiler https://react.dev/reference/react-compiler. A load after the first screen put 200 KB of script into the speed budget of Today.
function preloadCreateForm(router: ReturnType<typeof useRouter>) {
  void import('@/components/habits/create-habit-modal')
  router.prefetch('/habits/new')
}

const CREATE_CONTROL_SELECTOR = '[data-scene="plus"], .k-make'
const TALK_CONTROL_SELECTOR = '[data-shell-conversation-entry], .k-orbit-touch, .k-plus-talk'

function useDestinationIntentPrefetch(router: ReturnType<typeof useRouter>) {
  useEffect(() => {
    const prefetchDestination = (event: Event) => {
      const href = resolveDestinationHref(event.target)
      if (href) router.prefetch(href, { kind: PrefetchKind.FULL })
      else if (event.target instanceof Element && event.target.closest(CREATE_CONTROL_SELECTOR)) preloadCreateForm(router)
      else if (event.target instanceof Element && event.target.closest(TALK_CONTROL_SELECTOR)) warmConversation().catch(() => null)
    }
    for (const type of DESTINATION_INTENT_EVENTS) {
      document.addEventListener(type, prefetchDestination, { capture: true, passive: true })
    }
    return () => {
      for (const type of DESTINATION_INTENT_EVENTS) {
        document.removeEventListener(type, prefetchDestination, { capture: true })
      }
    }
  }, [router])
}

function useWindowHeight() {
  useEffect(() => afterPaint(() => { if (window.visualViewport) watchKeyboardViewport(window.visualViewport) }), [])
}

// WHY: The prefetch of every shell root loads the loading boundary chunks of the other destinations. Those chunks compete with the first screen, so they load after it settles. The intent prefetch above still serves a tap or a hover at once. Precedent: quicklink prefetches in an idle callback after the load event. https://github.com/GoogleChromeLabs/quicklink
const SHELL_PREFETCH_DELAY_MS = 3000
function scheduleAfterFirstScreen(run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let idle: number | undefined
  const start = () => {
    timer = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(run, { timeout: 2000 })
      else run()
    }, SHELL_PREFETCH_DELAY_MS)
  }
  if (document.readyState === 'complete') start()
  else globalThis.addEventListener('load', start, { once: true })
  return () => {
    globalThis.removeEventListener('load', start)
    clearTimeout(timer)
    if (idle !== undefined) cancelIdleCallback(idle)
  }
}

function SyncComposerDate({ onChange }: Readonly<{ onChange: (date: string | undefined) => void }>) {
  const searchParams = useSearchParams()
  const date = searchParams.get('date')
  useLayoutEffect(() => {
    onChange(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined)
  }, [date, onChange])
  return null
}

type PromptProgress = readonly [criteriaMet: boolean, offered: boolean]

function useOverlayBlockingWaitingPrompt(...prompts: PromptProgress[]): boolean {
  const waiting = prompts.some(([criteriaMet, offered]) => criteriaMet && !offered)
  return useUIStore((state) => waiting && hasOpenPromptBlockingOverlay(state))
}

function PageOrOffline({ children }: Readonly<{ children: React.ReactNode }>) {
  const { waiting, retry } = useOfflineNavigation()
  return (
    <>
      {waiting ? <OfflineMoment onRetry={retry} /> : null}
      <RouteTransitionShell className={waiting ? 'hidden' : 'flex flex-1 flex-col has-[[data-page-viewport]]:h-full'}>
        {children}
      </RouteTransitionShell>
    </>
  )
}

function AppLayoutContent({ children }: Readonly<{ children: React.ReactNode }>) {
  'use memo'
  const router = useRouter()
  useResetOnAccountChange(() => router.refresh())
  const pathname = usePathname()
  const chrome = resolveShellChrome(pathname)
  const pageComposerSlot = usePageComposerSlot((state) => state.slot)
  const showComposer = chrome.composer && pageComposerSlot === 'shell'
  const t = useTranslations()
  const { showPersistentError } = useAppToast()
  const { profile, patchProfile, refetch } = useProfile()
  useProfileLanguageSync(profile?.language)
  useOrbitMotionSync(profile)
  const today = useToday(profile?.timeZone)
  const [composerDate, setComposerDate] = useState<string | undefined>()
  const includeGeneral = useShowGeneralOnToday(profile?.showGeneralOnToday)
  const { isOnline } = useOffline()
  useShowGeneralOnTodayMigration(profile?.showGeneralOnToday, isOnline, refetch)
  const [showCreateRefusal, setShowCreateRefusal] = useAccountScopedState(false)
  useEffect(() => {
    setShowCreateRefusal(false)
  }, [pathname, isOnline, setShowCreateRefusal])
  const draftHydrated = useOnboardingDraftHydrated()
  const onboardingHeld = useOnboardingHold((state) => state.held)
  const hasPendingOnboardingAnswers = useOnboardingHasPendingAnswers()
  const hasProAccess = profile?.hasProAccess ?? false
  const canViewGamification = profile?.canViewGamification ?? false
  const { count: totalHabitCount, isLoaded: habitCountLoaded } = useHabitCountLoaded()

  useEffect(() => {
    const cleanup = useAuthStore.getState().startExpiryMonitor()
    return cleanup
  }, [])

  useEffect(() => scheduleAfterFirstScreen(() => {
    for (const tabRoute of SHELL_ROOT_PATHS) router.prefetch(tabRoute)
  }), [router])
  useDestinationIntentPrefetch(router)
  useWindowHeight()
  const setShowCreateModal = useUIStore((s) => s.setShowCreateModal)
  const aiConversationOpen = useUIStore((s) => s.aiConversationOpen)
  const toastInConversation = aiConversationOpen
  const setAiConversationOpen = useUIStore((s) => s.setAiConversationOpen)
  const [showCalendarPrompt, setShowCalendarPrompt] = useAccountScopedState(false)
  const { sheetRef: calendarSheetRef, closeSheet: closeCalendarSheet } = useSheetHost()
  const [calendarPromptOffered, setCalendarPromptOffered] = useAccountScopedState(false)
  const calendarPromptId = useId()
  const importPromptId = useId()
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)

  const calendarPromptCriteriaMet = isCalendarPromptCriteriaMet(profile, pathname)
  const [previousCriteriaMet, setPreviousCriteriaMet] = useAccountScopedState(calendarPromptCriteriaMet)
  if (calendarPromptCriteriaMet !== previousCriteriaMet) {
    setPreviousCriteriaMet(calendarPromptCriteriaMet)
    if (!calendarPromptCriteriaMet) setCalendarPromptOffered(false)
  }
  const [showImportPrompt, setShowImportPrompt] = useAccountScopedState(false)
  const { sheetRef: importSheetRef, closeSheet: closeImportSheet } = useSheetHost()
  const [importPromptOffered, setImportPromptOffered] = useAccountScopedState(false)

  const importPromptCriteriaMet = isImportPromptCriteriaMet(profile, {
    calendarPromptCriteriaMet,
    showCalendarPrompt,
    hasPendingOnboardingAnswers,
  })
  const [previousImportCriteriaMet, setPreviousImportCriteriaMet] = useAccountScopedState(importPromptCriteriaMet)
  if (importPromptCriteriaMet !== previousImportCriteriaMet) {
    setPreviousImportCriteriaMet(importPromptCriteriaMet)
    if (!importPromptCriteriaMet) setImportPromptOffered(false)
  }
  const anotherOverlayOpen = useOverlayBlockingWaitingPrompt(
    [calendarPromptCriteriaMet, calendarPromptOffered],
    [importPromptCriteriaMet, importPromptOffered],
  )
  useEffect(() => {
    if (!calendarPromptCriteriaMet || calendarPromptOffered || anotherOverlayOpen) return
    if (!useUIStore.getState().tryReservePromptOverlay(calendarPromptId)) return
    setCalendarPromptOffered(true)
    setShowCalendarPrompt(true)
  }, [anotherOverlayOpen, calendarPromptCriteriaMet, calendarPromptId, calendarPromptOffered, setCalendarPromptOffered, setShowCalendarPrompt])
  useEffect(() => {
    if (!showCalendarPrompt) return
    return () => unregisterOpenOverlay(calendarPromptId)
  }, [calendarPromptId, showCalendarPrompt, unregisterOpenOverlay])
  useEffect(() => {
    if (!importPromptCriteriaMet || importPromptOffered || anotherOverlayOpen) return
    if (!useUIStore.getState().tryReservePromptOverlay(importPromptId)) return
    setImportPromptOffered(true)
    setShowImportPrompt(true)
  }, [anotherOverlayOpen, importPromptCriteriaMet, importPromptId, importPromptOffered, setImportPromptOffered, setShowImportPrompt])
  useEffect(() => {
    if (!showImportPrompt) return
    return () => unregisterOpenOverlay(importPromptId)
  }, [importPromptId, showImportPrompt, unregisterOpenOverlay])

  const handleCreate = useCallback(() => {
    if (pathname === '/habits/new') return
    if (!isOnline) {
      setShowCreateRefusal(true)
      return
    }
    if (showCreateRefusal) setShowCreateRefusal(false)
    if (profile !== undefined && !hasProAccess && habitCountLoaded && totalHabitCount >= 10) {
      setRouteTransitionIntent('forward')
      router.push(buildUpgradeHref(pathname))
      return
    }
    setShowCreateModal(true)
  }, [pathname, isOnline, profile, hasProAccess, habitCountLoaded, totalHabitCount, router, setShowCreateModal, showCreateRefusal, setShowCreateRefusal])

  const handleDismissCalendarPrompt = useCallback(() => {
    setShowCalendarPrompt(false)
    dismissCalendarImport(accountIntentWithOrigin(getHeldAccountId())).catch((error: unknown) => {
      if (reportsAccountChanged(error)) showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
    })
    patchProfile({ hasImportedCalendar: true })
  }, [patchProfile, setShowCalendarPrompt, showPersistentError, t])


  const handleCalendarImport = useCallback(() => {
    closeCalendarSheet(() => {
      handleDismissCalendarPrompt()
      setRouteTransitionIntent('forward')
      router.push('/calendar?import=1')
    })
  }, [closeCalendarSheet, handleDismissCalendarPrompt, router])


  const handleCalendarPromptOpenChange = useCallback(
    (open: boolean) => {
      if (!open && showCalendarPrompt) {
        handleDismissCalendarPrompt()
      }
    },
    [showCalendarPrompt, handleDismissCalendarPrompt],
  )

  const handleDismissImportPrompt = useCallback(() => {
    setShowImportPrompt(false)
    dismissImportPrompt(accountIntentWithOrigin(getHeldAccountId())).catch((error: unknown) => {
      if (reportsAccountChanged(error)) showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
    })
    patchProfile({ hasSeenImportPrompt: true })
  }, [patchProfile, setShowImportPrompt, showPersistentError, t])


  const handleImportWithAi = useCallback(() => {
    closeImportSheet(() => {
      handleDismissImportPrompt()
      if ('localStorage' in globalThis) {
        globalThis.localStorage.setItem(
          CHAT_DRAFT_STORAGE_KEY,
          t('onboarding.flow.meetAi.importPrompt'),
        )
      }
      setAiConversationOpen(true)
    })
  }, [closeImportSheet, handleDismissImportPrompt, setAiConversationOpen, t])


  const handleImportPromptOpenChange = useCallback(
    (open: boolean) => {
      if (!open && showImportPrompt) {
        handleDismissImportPrompt()
      }
    },
    [showImportPrompt, handleDismissImportPrompt],
  )

  return (
    <ChatComposerProvider
      pathname={pathname}
      today={today}
      selectedDate={pathname === '/' ? composerDate : undefined}
      totalHabitCount={habitCountLoaded ? totalHabitCount : null}
      includeGeneral={includeGeneral}
    >
    <CommandPaletteBackground className="relative isolate min-h-dvh overflow-x-clip bg-[var(--bg)] text-[var(--fg-1)]">
      <AccountAutomaticEffects profile={profile} />
      <KeptChecksSync />
      <Suspense fallback={null}>
        <SyncComposerDate onChange={setComposerDate} />
        <OpenAiFromQuery pathname={pathname} onOpen={setAiConversationOpen} />
        <PushHabitCreate />
      </Suspense>
      <DestinationShell
        onCreate={handleCreate}
        createRefusal={!isOnline && showCreateRefusal ? (
          <OfflineRefusal icon="create" title={t('offline.create.title')} reason={t('offline.create.reason')} />
        ) : undefined}
        composer={showComposer ? <ShellChatComposer kind={chrome.composerKind} /> : undefined}
        conversation={(
          <ShellChatConversation
            notice={toastInConversation ? (
              <>
                <UpdateAvailableBanner />
                <KeptChecksNotice />
                <AppToastHost />
              </>
            ) : undefined}
          />
        )}
        conversationOpen={aiConversationOpen}
        conversationLabel={t('chat.title')}
        notice={(
          <>
            <CelebrationPanel />
            <UpdateAvailableBanner inset={false} active={!toastInConversation && pathname !== '/wrapped'} />
            <NotificationDeleteNotice />
            {!toastInConversation && pathname !== '/wrapped' ? <><KeptChecksNotice /><AppToastHost /></> : null}
          </>
        )}
      >
        <PageOrOffline>{children}</PageOrOffline>
      </DestinationShell>

      <ChatFileInputs />
      <SkipQuestionHost />

      <GlobalOverlays
        profile={profile}
        canViewGamification={canViewGamification}
        suppressOnboardingOverlay={shouldSuppressOnboardingOverlay({
          draftHydrated,
          hasPendingOnboardingAnswers,
          held: onboardingHeld,
        })}
        showCalendarPrompt={showCalendarPrompt}
        calendarSheetRef={calendarSheetRef}
        onCalendarPromptOpenChange={handleCalendarPromptOpenChange}
        onCalendarImport={handleCalendarImport}
        onDismissCalendarPrompt={() => closeCalendarSheet(handleDismissCalendarPrompt)}
        showImportPrompt={showImportPrompt}
        importSheetRef={importSheetRef}
        onImportPromptOpenChange={handleImportPromptOpenChange}
        onImportWithAi={handleImportWithAi}
        onDismissImportPrompt={() => closeImportSheet(handleDismissImportPrompt)}
      />

      <ApiFetchI18nProvider />
    </CommandPaletteBackground>
    </ChatComposerProvider>
  )
}

function AccountAutomaticEffects({ profile }: Readonly<{ profile: ReturnType<typeof useProfile>['profile'] }>) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const heldAccountId = useHeldAccountId()
  return isAuthenticated && heldAccountId !== null ? <AccountAutomaticEffectsContent profile={profile} /> : null
}

function AccountAutomaticEffectsContent({ profile }: Readonly<{ profile: ReturnType<typeof useProfile>['profile'] }>) {
  const { syncThemeFromProfile, detectAndSaveThemeIfNeeded } = useColorScheme()
  const hasProfile = profile !== undefined
  const themePreference = profile?.themePreference
  useEffect(() => {
    if (!hasProfile) return
    syncThemeFromProfile(themePreference)
    detectAndSaveThemeIfNeeded(themePreference)
  }, [detectAndSaveThemeIfNeeded, hasProfile, syncThemeFromProfile, themePreference])
  useTimezoneAutoSync(profile)
  useOnboardingFlush()
  return null
}

// react-doctor-disable-next-line no-many-boolean-props -- private layout-internal overlay aggregator, not a reusable API; the flags are independent render gates, not a combinatorial surface https://github.com/orbit-habits/orbit-ui-mobile/issues/243
function GlobalOverlays({
  profile,
  canViewGamification,
  suppressOnboardingOverlay,
  showCalendarPrompt,
  calendarSheetRef,
  onCalendarPromptOpenChange,
  onCalendarImport,
  onDismissCalendarPrompt,
  showImportPrompt,
  importSheetRef,
  onImportPromptOpenChange,
  onImportWithAi,
  onDismissImportPrompt,
}: Readonly<{
  profile: ReturnType<typeof useProfile>['profile']
  canViewGamification: boolean
  suppressOnboardingOverlay: boolean
  showCalendarPrompt: boolean
  calendarSheetRef: ReturnType<typeof useSheetHost>['sheetRef']
  onCalendarPromptOpenChange: (open: boolean) => void
  onCalendarImport: () => void
  onDismissCalendarPrompt: () => void
  showImportPrompt: boolean
  importSheetRef: ReturnType<typeof useSheetHost>['sheetRef']
  onImportPromptOpenChange: (open: boolean) => void
  onImportWithAi: () => void
  onDismissImportPrompt: () => void
}>) {
  const t = useTranslations()
  const gamification = useGamificationProfile(canViewGamification)
  const { clearLevelUp, leveledUp, newLevel } = gamification

  useEffect(() => {
    if (!leveledUp || newLevel === null) return
    useUIStore.getState().enqueueCelebration('level-up', { level: newLevel })
    clearLevelUp()
  }, [clearLevelUp, leveledUp, newLevel])
  const armReferralPrompt = useEngagementPromptStore((s) => s.armReferralPrompt)
  const armMilestoneSharePrompt = useEngagementPromptStore(
    (s) => s.armMilestoneSharePrompt,
  )
  const armConsentPrompt = useEngagementPromptStore((s) => s.armConsentPrompt)
  const showPendingPro = useOnboardingProPending()
  const completionQueued = useOnboardingCompletionQueue()
  const retainedOnboarding = useRetainedOnboardingGuard(
    profile,
    suppressOnboardingOverlay || completionQueued,
    useOnboardingDraftStore((state) => state.pushRegistrationFailed),
  )

  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const retainedSession = useRetainedOnboardingSession(retainedOnboarding || showPendingPro)
  const showRetainedOnboarding = isAuthenticated && retainedSession.open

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

  useEffect(() => {
    if (gamification.leveledUp && gamification.newLevel) {
      armReferralPrompt(getReferralLevelMilestone(gamification.newLevel))
    }
  }, [gamification.leveledUp, gamification.newLevel, armReferralPrompt])

  useEffect(() => {
    const crossedStreak = gamification.crossedStreakMilestones.at(-1) ?? null
    const shareableAchievement = gamification.newAchievements.find(isShareableAchievement)
    let candidateKey: string | null = null
    if (crossedStreak !== null) {
      candidateKey = getMilestoneShareStreakKey(crossedStreak)
    } else if (shareableAchievement) {
      candidateKey = getMilestoneShareAchievementKey(shareableAchievement.id)
    }
    if (candidateKey) {
      armMilestoneSharePrompt(candidateKey)
    }
  }, [
    gamification.crossedStreakMilestones,
    gamification.newAchievements,
    armMilestoneSharePrompt,
  ])

  return (
    <div className="contents">
      <ExpiryWarning />
      {!showRetainedOnboarding ? <TrialExpiredModal /> : null}
      {showRetainedOnboarding && <RetainedOnboardingOverlay finalStepOnly={showPendingPro} onExit={retainedSession.dismiss} />}
      {profile?.hasCompletedOnboarding && !showRetainedOnboarding && <MarketingConsentPrompt />}
      {profile?.hasCompletedOnboarding && !showRetainedOnboarding && <ReferralPrompt />}
      {profile?.hasCompletedOnboarding && !showRetainedOnboarding && <MilestoneSharePrompt />}
      {showCalendarPrompt && !showRetainedOnboarding ? (<PromptMoment
        ref={calendarSheetRef}
        scene={{ act: 'chain', options: { target: 'sky', state: 'join', size: 0.85 } }}
        onClose={() => (onCalendarPromptOpenChange)(false)}
        title={t('onboarding.wizard.calendarQuestion')}
        sentence={t('onboarding.wizard.calendarDescription')}
        primaryLabel={t('onboarding.wizard.calendarButton')}
        onPrimary={onCalendarImport}
        secondaryLabel={t('common.later')}
        onSecondary={onDismissCalendarPrompt}
      />) : null}
      {showImportPrompt && !showRetainedOnboarding ? (<PromptMoment
        ref={importSheetRef}
        scene={{ act: 'lift', options: { target: 'sky', name: 'book', thing: 1.4, size: 0.9 } }}
        onClose={() => (onImportPromptOpenChange)(false)}
        title={t('onboarding.wizard.importTitle')}
        sentence={t('onboarding.wizard.importDescription')}
        primaryLabel={t('onboarding.wizard.importButton')}
        onPrimary={onImportWithAi}
        secondaryLabel={t('onboarding.wizard.importNotNow')}
        onSecondary={onDismissImportPrompt}
      />) : null}
    </div>
  )
}
