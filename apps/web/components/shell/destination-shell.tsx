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
  type RefCallback,
} from 'react'
import { useParams, usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ShellNoticeSlotProvider, useShellNoticeHost } from '@/hooks/use-shell-notice-slot'
import { DESTINATION_ICONS, SHELL_DESTINATION_IDS, SHELL_DESTINATION_PATHS, resolveShellDestination, resolveShellChrome, type ShellDestinationId } from '@orbit/shared/utils'
import { Plus } from '@/components/ui/icons'
import { DestinationIcon, getDestinationIcon } from '@/components/navigation/destination-icon'
import { requestHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'
import { CommandPalette, type CommandNavigationItem } from '@/components/command/command-palette'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { Fab } from '@/components/ui/fab'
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
import { AstraButton } from './astra-button'
import { ShellWide } from './shell-wide'
import { ScrollToTopButton } from '@/components/ui/scroll-to-top-button'
import { useShellScroller } from './shell-scroller-context'
import { useServerApplePlatform } from './keyboard-platform-provider'
import { getShellHeading, ShellHeaderHostContext } from './shell-header'

interface DestinationShellProps {
  children: ReactNode
  notice?: ReactNode
  composer?: ReactNode
  conversation?: ReactNode
  conversationOpen?: boolean
  conversationLabel?: string
  onCreate: () => void
  createRefusal?: ReactNode
  todayFabHidden?: boolean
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

  useEffect(() => {
    if (!enabled) return
    return registerRenderer()
  }, [enabled, host, refreshKey])
}

export const DESTINATION_MAIN_CLASS_NAME = 'flex min-h-full flex-auto flex-col has-[[data-page-viewport]]:h-full'

function hasPrimaryNavigation(pathname: string): boolean {
  return pathname !== '/wrapped'
}

function getAccountLabel(profile: { name: string; email: string } | null | undefined) {
  if (!profile) return undefined
  return profile.name.trim() || profile.email.split('@').at(0)?.trim() || undefined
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
  todayFabHidden,
}: Readonly<DestinationShellProps>) {
  const registeredComposer = useShellComposerHost()
  const headerHostRef = useRef<HTMLDivElement>(null)
  const registerHeaderHost = useCallback((element: HTMLDivElement | null) => { headerHostRef.current = element }, [])
  const registeredNotice = useShellNoticeHost()
  const hostedNotice = registeredNotice.content === undefined
    ? notice
    : <>{notice}{registeredNotice.content}</>

  return (
    <ShellNoticeSlotProvider value={registeredNotice.value}>
      <ShellComposerSlotContext.Provider value={registeredComposer.value}>
        <ShellHeaderHostContext.Provider value={headerHostRef}>
          <DestinationShellContent
            registerHeaderHost={registerHeaderHost}
            registeredComposer={registeredComposer.content}
            notice={hostedNotice}
            composer={composer}
            conversation={conversation}
            conversationOpen={conversationOpen}
            conversationLabel={conversationLabel}
            onCreate={onCreate}
            createRefusal={createRefusal}
            todayFabHidden={todayFabHidden}
          >
            {children}
          </DestinationShellContent>
        </ShellHeaderHostContext.Provider>
      </ShellComposerSlotContext.Provider>
    </ShellNoticeSlotProvider>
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

function ShellCreateFab({ onCreate, refusal }: Readonly<{ onCreate: () => void; refusal?: ReactNode }>) {
  const t = useTranslations()
  return (
    <div className="pointer-events-none flex items-end gap-3">
      <div aria-live="polite" aria-atomic="true" className={refusal ? 'pointer-events-auto min-w-0 max-w-[min(68vw,280px)]' : ''}>{refusal}</div>
      <Fab label={t('nav.createHabit')} onClick={onCreate}>
        <Plus size={24} strokeWidth={2} aria-hidden="true" />
      </Fab>
    </div>
  )
}

function DestinationShellContent({
  children,
  registerHeaderHost,
  notice,
  composer,
  conversation,
  conversationOpen,
  conversationLabel,
  onCreate,
  createRefusal,
  registeredComposer,
  todayFabHidden = false,
}: Readonly<DestinationShellProps & { registerHeaderHost: RefCallback<HTMLDivElement>; registeredComposer?: ReactNode }>) {
  const t = useTranslations()
  const router = useRouter()
  const scroller = useShellScroller()
  const pathname = usePathname()
  const params = useParams<{ missing?: string[] }>()
  const notFoundVisible = Array.isArray(params.missing)
  const previousPathname = useRef(pathname)
  const requestTodayTopOnArrival = useTodayTopOnArrival(pathname, scroller)
  const wide = useIsWideDesktop()
  const { profile } = useProfile()
  const setPaletteOpen = useShellStore((state) => state.setPaletteOpen)
  const lastDestination = useShellStore((state) => state.lastDestination)
  const setLastDestination = useShellStore((state) => state.setLastDestination)
  const paletteHint = usePaletteHint()
  const destination = resolveShellDestination(pathname)
  const chrome = resolveShellChrome(pathname, lastDestination)
  const activeId = notFoundVisible ? '' : chrome.activeId
  useEffect(() => {
    if (destination && !notFoundVisible && pathname !== '/upgrade') setLastDestination(destination)
  }, [destination, notFoundVisible, pathname, setLastDestination])
  useEffect(() => {
    if (previousPathname.current === pathname) return
    previousPathname.current = pathname
    const frame = requestAnimationFrame(() => {
      if (document.querySelector('[data-menu-trigger][aria-expanded="true"]')) return
      const heading = getShellHeading(document)
      const leftToRouteFocus = heading?.closest('[data-route-loading]')
      if (leftToRouteFocus) return
      const target = heading ?? document.querySelector<HTMLElement>('[data-shell-scroller]')
      if (target && !target.hasAttribute('tabindex')) target.tabIndex = -1
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [pathname])
  const pinnedComposer = getPinnedComposer(notFoundVisible, registeredComposer, composer, chrome.composer)
  const navigationEnabled = hasPrimaryNavigation(pathname) && (wide || !chrome.flow)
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
          router.replace(route)
        })
        return
      }
      useUIStore.getState().setAstraConversationOpen(false)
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
      useUIStore.getState().setAstraConversationOpen(false)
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

  if (pathname === '/wrapped') {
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
        astraRow={{ label: t('shell.astraButton.open'), onOpen: () => useUIStore.getState().setAstraConversationOpen(true) }}
        activeId={activeId}
        navLabel={t('nav.mainNavigation')}
        onSelect={(id) => navigate(id as ShellDestinationId)}
        onSidebarNavigate={() => useUIStore.getState().setAstraConversationOpen(false)}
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
        registerHeaderHost={registerHeaderHost}
        scrollToTop={todayScrollToTop(pathname, notFoundVisible)}
        composer={pinnedComposer}
        astraButton={pathname === '/' && !notFoundVisible && !wide ? <AstraButton /> : undefined}
        tabBar={
          !chrome.flow ? <BottomTabBar
            activeId={activeId}
            items={SHELL_DESTINATION_IDS.map((id) => ({ id, href: SHELL_DESTINATION_PATHS[id], label: labels[id], icon: ({ active }) => <DestinationIcon destination={id} active={active} color={active ? 'var(--primary)' : 'var(--fg-3)'} /> }))}
            label={t('nav.mainNavigation')}
            onSelect={(id) => navigate(id as ShellDestinationId)}
          /> : undefined
        }
        fab={
          pathname === '/' && !todayFabHidden && !conversationOpen ? <ShellCreateFab onCreate={onCreate} refusal={createRefusal} /> : undefined
        }
        tabViewTransition
      >
        <div id="orbit-main" className={DESTINATION_MAIN_CLASS_NAME}>{children}</div>
      </ShellWide>
      {!chrome.flow || wide ? palette : null}
    </>
  )
}
