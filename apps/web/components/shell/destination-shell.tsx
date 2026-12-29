'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useParams, usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DESTINATION_ICONS, SHELL_DESTINATION_IDS, SHELL_DESTINATION_PATHS, resolveShellDestination, resolveShellChrome, type ShellDestinationId } from '@orbit/shared/utils'
import { getDestinationIcon } from '@/components/navigation/destination-icon'
import { requestHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'
import { CommandPalette, type CommandNavigationItem } from '@/components/command/command-palette'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { DestinationIcon } from '@/components/navigation/destination-icon'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { markBooted } from '@/components/kit/page-skeleton'
import { warmScene } from '@/components/scene'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useKeyboardShortcuts } from '@/hooks/use-keyboard-shortcuts'
import { useProfile } from '@/hooks/use-profile'
import { useShellStore } from '@/stores/shell-store'
import type { ActiveView } from '@orbit/shared/stores'
import { useUIStore } from '@/stores/ui-store'
import {
  getCurrentRouteTransitionIntent,
  resetRouteTransitionIntent,
  setRouteTransitionIntent,
} from '@/lib/motion/route-intent'
import { shouldAnimateTabSwitch } from '@/lib/motion/tab-view-transition'
import { mediaQueryMatches } from '@/lib/media-query'
import { ShellWide } from './shell-wide'
import { ScrollToTopButton } from '@/components/ui/scroll-to-top-button'
import { useShellScroller } from './shell-scroller-context'
import { useServerApplePlatform } from './keyboard-platform-provider'

interface DestinationShellProps {
  children: ReactNode
  notice?: ReactNode
  composer?: ReactNode
  conversation?: ReactNode
  conversationOpen?: boolean
  conversationLabel?: string
  onCreate: () => void
  createRefusal?: ReactNode
}

type ComposerRenderer = () => ReactNode

interface ShellComposerSlotContextValue {
  register: (renderer: ComposerRenderer) => () => void
}

const ShellComposerSlotContext = createContext<ShellComposerSlotContextValue | null>(null)
function useShellComposerHost() {
  const [renderer, setRenderer] = useState<ComposerRenderer | null>(null)
  const register = useCallback((nextRenderer: ComposerRenderer) => {
    setRenderer(() => nextRenderer)
    return () => setRenderer((current) => current === nextRenderer ? null : current)
  }, [])
  const value = useMemo(() => ({ register }), [register])
  return { value, content: renderer?.() }
}

export function useShellComposerSlot(
  enabled: boolean,
  renderer: ComposerRenderer,
  refreshKey: string,
) {
  const host = useContext(ShellComposerSlotContext)
  const registerRenderer = useEffectEvent(() => host?.register(renderer))

  useLayoutEffect(() => {
    if (!enabled) return
    return registerRenderer()
  }, [enabled, host, refreshKey])
}

export const DESTINATION_MAIN_CLASS_NAME = 'flex min-h-full flex-auto flex-col has-[[data-page-viewport]]:h-full has-[[data-screen=moment]]:h-full'

function hasPrimaryNavigation(pathname: string, coverKeepsRail: boolean): boolean {
  return pathname !== '/wrapped' || coverKeepsRail
}

// WHY: the label reads an answer of the API, and an answer with no name or no email must fall back instead of crashing the shell. https://github.com/orbit-habits/orbit-tickets/issues/3236
function getAccountLabel(profile: { name?: string | null; email?: string | null } | null | undefined) {
  if (!profile) return undefined
  return profile.name?.trim() || profile.email?.split('@').at(0)?.trim() || undefined
}

function subscribeToPlatform() {
  return () => {}
}

function getApplePlatform() {
  const platform = (navigator as Navigator & { userAgentData?: { platform: string } })
    .userAgentData?.platform || navigator.platform
  return /Mac|iPhone|iPad|iPod|iOS/i.test(platform)
}

function usePaletteHint() {
  const serverApplePlatform = useServerApplePlatform()
  const applePlatform = useSyncExternalStore(
    subscribeToPlatform,
    getApplePlatform,
    () => serverApplePlatform,
  )
  return applePlatform ? '⌘K' : 'Ctrl K'
}

export function DestinationShell({
  children,
  notice,
  composer,
  conversation,
  conversationOpen,
  conversationLabel,
  onCreate,
  createRefusal,
}: Readonly<DestinationShellProps>) {
  'use memo'
  const registeredComposer = useShellComposerHost()
  useEffect(() => { warmScene() }, [])

  return (
    <ShellComposerSlotContext.Provider value={registeredComposer.value}>
      <DestinationShellContent
        registeredComposer={registeredComposer.content}
        notice={notice}
        composer={composer}
        conversation={conversation}
        conversationOpen={conversationOpen}
        conversationLabel={conversationLabel}
        onCreate={onCreate}
        createRefusal={createRefusal}
      >
        {children}
      </DestinationShellContent>
    </ShellComposerSlotContext.Provider>
  )
}

function todayScrollToTop(pathname: string, notFoundVisible: boolean) {
  return pathname === '/' && !notFoundVisible ? <ScrollToTopButton /> : undefined
}

function getPinnedComposer(notFoundVisible: boolean, registeredComposer: ReactNode, composer: ReactNode, enabled: boolean) {
  if (notFoundVisible) return undefined
  return registeredComposer ?? (enabled ? composer : undefined)
}

function useTodayTopOnArrival(pathname: string, scroller: HTMLElement | null) {
  const requestedFrom = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (requestedFrom.current === null || requestedFrom.current === pathname) return
    requestedFrom.current = null
    if (pathname === '/') scroller?.scrollTo({ top: 0, behavior: 'instant' })
  })
  return useCallback(() => { requestedFrom.current = pathname }, [pathname])
}

function DestinationShellContent({
  children,
  notice,
  composer,
  conversation,
  conversationOpen,
  conversationLabel,
  onCreate,
  createRefusal,
  registeredComposer,
}: Readonly<DestinationShellProps & { registeredComposer?: ReactNode }>) {
  'use memo'
  const t = useTranslations()
  const router = useRouter()
  const scroller = useShellScroller()
  const pathname = usePathname()
  const params = useParams<{ missing?: string[] }>()
  const notFoundVisible = Array.isArray(params.missing)
  const requestTodayTopOnArrival = useTodayTopOnArrival(pathname, scroller)
  const wide = useIsWideDesktop()
  const { profile } = useProfile()
  const setPaletteOpen = useShellStore((state) => state.setPaletteOpen)
  const lastDestination = useShellStore((state) => state.lastDestination)
  const setLastDestination = useShellStore((state) => state.setLastDestination)
  const selecting = useUIStore((state) => state.isSelectMode || state.barHolds > 0)
  const paletteHint = usePaletteHint()
  const destination = resolveShellDestination(pathname)
  const chrome = resolveShellChrome(pathname, lastDestination)
  const activeId = notFoundVisible ? '' : chrome.activeId
  useEffect(() => {
    if (destination && !notFoundVisible && pathname !== '/upgrade') setLastDestination(destination)
  }, [destination, notFoundVisible, pathname, setLastDestination])
  const pinnedComposer = getPinnedComposer(notFoundVisible, registeredComposer, composer, chrome.composer)
  const coverKeepsRail = wide
  const navigationEnabled = hasPrimaryNavigation(pathname, coverKeepsRail) && (wide || !chrome.flow)
  const conversationSlot = conversation !== undefined && conversationLabel
    ? { conversation, conversationOpen, conversationLabel }
    : {}

  useKeyboardShortcuts(navigationEnabled)

  const labels = useMemo<Record<ShellDestinationId, string>>(
    () => Object.fromEntries(SHELL_DESTINATION_IDS.map((id) => [id, t(DESTINATION_ICONS[id].labelKey)])) as Record<ShellDestinationId, string>,
    [t],
  )

  const navigate = useCallback(
    (id: ShellDestinationId) => {
      // WHY: the next page can bring its waiting shape before the frame in which the last one's markBooted looks, so a choice on a ready page marks it first. https://html.spec.whatwg.org/multipage/webappapis.html#event-loop-processing-model
      markBooted()
      const route = SHELL_DESTINATION_PATHS[id]
      const reselected = route === pathname
      const animated = shouldAnimateTabSwitch(
        pathname,
        route,
        getCurrentRouteTransitionIntent(),
        mediaQueryMatches('(prefers-reduced-motion: reduce)', true),
      )
      const pushRoute = () => {
        if (animated) setRouteTransitionIntent('tab')
        router.push(route)
      }
      if (id === 'hoje') {
        requestHabitCreateNavigation(() => {
          useUIStore.getState().resetToday()
          if (!reselected) {
            requestTodayTopOnArrival()
            pushRoute()
            return
          }
          resetRouteTransitionIntent()
          scroller?.scrollTo({ top: 0, behavior: 'instant' })
          window.history.replaceState(null, '', route)
        })
        return
      }
      useUIStore.getState().setAiConversationOpen(false)
      if (reselected) {
        resetRouteTransitionIntent()
        scroller?.scrollTo({ top: 0, behavior: 'instant' })
        return
      }
      requestHabitCreateNavigation(pushRoute)
    },
    [pathname, requestTodayTopOnArrival, router, scroller],
  )

  const wideItems = useMemo(
    () => SHELL_DESTINATION_IDS.map((id) => ({ id, href: SHELL_DESTINATION_PATHS[id], label: labels[id], icon: id })),
    [labels],
  )

  const selectHabitView = useCallback((view: ActiveView) => {
    requestHabitCreateNavigation(() => {
      useUIStore.getState().clearSelection()
      useUIStore.getState().setActiveView(view)
      useUIStore.getState().setAiConversationOpen(false)
      router.push('/')
    })
  }, [router])
  const commandItems = useMemo<CommandNavigationItem[]>(
    () => [
      ...SHELL_DESTINATION_IDS.map((id) => ({ id, label: labels[id], icon: getDestinationIcon(id), onSelect: () => navigate(id) })),
      { id: 'all', label: t('habits.viewAll'), icon: getDestinationIcon('hoje'), onSelect: () => selectHabitView('all') },
      { id: 'general', label: t('habits.viewGeneral'), icon: getDestinationIcon('hoje'), onSelect: () => selectHabitView('general') },
    ],
    [labels, navigate, selectHabitView, t],
  )

  const palette = (
    <CommandPalette
      navItems={commandItems}
      onCreateHabit={onCreate}
    />
  )
  const wideCreate = pathname === '/upgrade' || pathname === '/habits/new'
    ? { onCreate: undefined, createLabel: undefined }
    : { onCreate, createLabel: t('nav.createHabit') }

  if (pathname === '/wrapped' && !coverKeepsRail) {
    return children
  }

  return (
    <>
      <a
        href="#orbit-main"
        className="z-tooltip fixed left-[max(16px,var(--safe-left))] right-[max(16px,var(--safe-right))] w-fit top-0 -translate-y-full rounded-[8px] bg-[var(--fg-1)] px-4 py-3 text-[var(--bg)] focus:top-[max(1rem,var(--safe-top))] focus:translate-y-0"
      >
        {t('common.skipToContent')}
      </a>
      <ShellWide
        {...conversationSlot}
        items={wideItems}
        conversationEntryRow={{ label: t('shell.conversationEntry.open'), onOpen: () => useUIStore.getState().setAiConversationOpen(true) }}
        activeId={activeId}
        navLabel={t('nav.mainNavigation')}
        onSelect={(id) => navigate(id as ShellDestinationId)}
        onSidebarNavigate={() => useUIStore.getState().setAiConversationOpen(false)}
        {...wideCreate}
        createRefusal={createRefusal}
        account={getAccountLabel(profile)}
        accountEmail={profile?.email}
        themeAction={<ThemeToggle />}
        notifications={<NotificationBell countPlacement="corner" />}
        onPalette={() => setPaletteOpen(true)}
        paletteLabel={t('nav.search')}
        paletteHint={paletteHint}
        notice={notice}
        scrollToTop={todayScrollToTop(pathname, notFoundVisible)}
        composer={pinnedComposer}
        tabBar={
          !chrome.flow && chrome.bar && !selecting ? <BottomTabBar
            activeId={activeId}
            items={SHELL_DESTINATION_IDS.map((id) => ({ id, href: SHELL_DESTINATION_PATHS[id], label: labels[id], icon: () => <DestinationIcon destination={id} /> }))}
            createLabel={t('nav.createHabit')}
            talkLabel={t('shell.conversationEntry.open')}
            onTalk={() => { useUIStore.getState().setAiConversationOpen(true) }}
            createRefusal={createRefusal}
            onCreate={onCreate}
            label={t('nav.mainNavigation')}
            onSelect={(id) => navigate(id as ShellDestinationId)}
          /> : undefined
        }
        tabViewTransition
      >
        <div id="orbit-main" className={DESTINATION_MAIN_CLASS_NAME}>{children}</div>
      </ShellWide>
      {!chrome.flow || wide ? palette : null}
    </>
  )
}
