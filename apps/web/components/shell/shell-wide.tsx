'use client'

// eslint-disable react/no-unescaped-entities -- WHY: the parser reports TSX attribute delimiters as literal text. https://github.com/jsx-eslint/eslint-plugin-react/blob/master/docs/rules/no-unescaped-entities.md

import { ConversationComposerMotionProvider } from './conversation-composer-motion'
import { motion } from 'motion/react'
import { useKeyboardViewport } from '@/hooks/use-keyboard-viewport'
import { useConversationMotion } from '@/hooks/use-conversation-motion'

import { markBooted } from '@/components/kit/page-skeleton'
import { SidebarAccount } from './sidebar-account'
import { useTranslations } from 'next-intl'
import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefCallback,
} from 'react'
import { BUTTON_SIZES } from '@orbit/shared/theme'
import type { ShellWideItem, ShellWideProps } from '@orbit/shared/contracts/shell'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useIsClient } from '@/hooks/use-is-client'
import { PanelLeft, PanelLeftClose, Plus, Search } from '@/components/ui/icons'
import { useShellStore } from '@/stores/shell-store'
import { useInitialSidebarCollapsed } from './sidebar-preference-provider'
import { SHELL_DESTINATION_IDS } from '@orbit/shared/utils'
import { DestinationIcon } from '@/components/navigation/destination-icon'
import { IconButton } from '@/components/ui/icon-button'
import { useShellScrollerRegistration } from './shell-scroller-context'
import { useModalFocusTrap } from './use-modal-focus-trap'
import { getShellHeading } from './shell-heading'
import { getConversationFocusTarget } from './conversation-focus'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { PageName } from '@/components/kit/big-title'

function getShellConversationFocusTarget(shell: HTMLElement): HTMLElement {
  const conversation = shell.querySelector<HTMLElement>('[data-shell-conversation]')
  return conversation ? getConversationFocusTarget(conversation) : shell
}

function getConversationReturnTarget(target: HTMLElement, shell: HTMLElement | null): HTMLElement {
  if (target.matches('[data-composer-input]') || !target.closest('[data-composer-root]')) return target
  return shell?.querySelector<HTMLElement>('[data-shell-conversation-entry]') ?? target
}

type WebShellWideItem = ShellWideItem & { href: string }

type WithDestinationHrefs<Props> = Props extends { items: ShellWideItem[] }
  ? Omit<Props, 'items'> & { items: WebShellWideItem[]; themeAction?: ReactNode }
  : Props

type ResponsiveShellProps = WithDestinationHrefs<ShellWideProps> & { tabBar?: ReactNode; scrollToTop?: ReactNode; createRefusal?: ReactNode; onSidebarNavigate?: () => void }

function RailItem({ item, active, current, collapsed, onSelect }: Readonly<{
  item: WebShellWideItem
  active: boolean
  current: boolean
  collapsed: boolean
  onSelect?: (id: string) => void
}>) {
  const destination = SHELL_DESTINATION_IDS.find((id) => id === item.icon)
  return (
    <a
      href={item.href}
      data-habit-create-navigation={onSelect ? '' : undefined}
      className={`k-way k-press${active ? ' k-on' : ''}`}
      aria-label={item.label}
      aria-current={current ? 'page' : undefined}
      title={collapsed ? item.label : undefined}
      onClick={(event) => {
        if (!onSelect || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        onSelect(item.id)
      }}
    >
      {destination ? <DestinationIcon destination={destination} size={collapsed ? 24 : 20} color="currentColor" /> : null}
      <span className={collapsed ? 'sr-only' : 'min-w-0 truncate'}>{item.label}</span>
    </a>
  )
}

function RailBrand({ row, open, conversationId, collapsed }: Readonly<{
  row: { label: string; onOpen: () => void }
  open: boolean
  conversationId: string
  collapsed: boolean
}>) {
  return (
    <button type="button" className="k-brand k-press" data-shell-conversation-entry="" aria-label={row.label} aria-expanded={open} aria-controls={open ? conversationId : undefined} title={collapsed ? row.label : undefined} onClick={row.onOpen}>
      <OrbitMascot size={24} />
      {collapsed ? null : <b translate="no">Orbit</b>}
    </button>
  )
}

function RailTools({ props, collapsed, navigationId }: Readonly<{ props: Extract<ResponsiveShellProps, { nav?: true }>; collapsed: boolean; navigationId: string }>) {
  const client = useIsClient()
  const t = useTranslations()
  const toggleSidebar = useShellStore((state) => state.toggleSidebar)
  const searchLabel = [props.paletteLabel, props.paletteHint].filter(Boolean).join(', ')
  return (
    <footer>
      {props.onPalette ? <IconButton data-shell-search="" label={searchLabel} title={searchLabel} onClick={props.onPalette}><Search size={20} strokeWidth={2} aria-hidden="true" /></IconButton> : null}
      {props.notifications}
      {props.themeAction}
      <IconButton data-shell-sidebar-toggle="" label={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')} aria-expanded={!collapsed} aria-controls={navigationId} disabled={!client} onClick={toggleSidebar}>
        {collapsed ? <PanelLeft size={20} aria-hidden="true" /> : <PanelLeftClose size={20} aria-hidden="true" />}
      </IconButton>
    </footer>
  )
}

function ShellRail(props: Readonly<Extract<ResponsiveShellProps, { nav?: true }> & { layerOpen: boolean; wide: boolean; conversationId: string; collapsed: boolean }>) {
  const { collapsed } = props
  const navigationId = useId()
  return (
    <aside
      data-shell-sidebar=""
      data-collapsed={collapsed ? 'true' : undefined}
      onClickCapture={(event) => {
        if (!props.layerOpen || !(event.target instanceof Element)) return
        const control = event.target.closest('button, a[href]')
        if (control?.hasAttribute('data-habit-create-navigation') && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
        if (control && !control.hasAttribute('data-shell-conversation-entry') && !control.hasAttribute('data-shell-sidebar-toggle') && !control.hasAttribute('data-theme-toggle')) props.onSidebarNavigate?.()
      }}
      inert={props.layerOpen && !props.wide || undefined}
      className={`k-rail z-sticky${collapsed ? ' k-slim' : ''}`}
    >
      <RailBrand row={props.conversationEntryRow} open={props.layerOpen} conversationId={props.conversationId} collapsed={collapsed} />
      <nav id={navigationId} aria-label={props.navLabel}>
        {props.items.map((item) => (
          <RailItem key={item.id} item={item} active={!props.layerOpen && item.id === props.activeId} current={item.id === props.activeId} collapsed={collapsed} onSelect={props.onSelect} />
        ))}
      </nav>
      {props.onCreate ? (
        <button type="button" className="k-make k-press" aria-label={props.createLabel} title={collapsed ? props.createLabel : undefined} onClick={props.onCreate}>
          <Plus size={20} strokeWidth={2.6} aria-hidden="true" />
          {collapsed ? null : <span>{props.createLabel}</span>}
        </button>
      ) : null}
      <div aria-live="polite" aria-atomic="true">{collapsed ? null : props.createRefusal}</div>
      <span className="k-gap" />
      <SidebarAccount account={props.account} accountEmail={props.accountEmail} collapsed={collapsed} />
      <RailTools props={props} collapsed={collapsed} navigationId={navigationId} />
    </aside>
  )
}

function getPinnedSlot(props: ResponsiveShellProps) {
  if (props.nav === false) return props.action
  return props.composer
}

function ShellBottomChrome({ props, conversationOpen, visible }: Readonly<{
  props: ResponsiveShellProps
  conversationOpen: boolean
  visible: boolean
}>) {
  const navigationEnabled = props.nav !== false
  const pinnedSlot = getPinnedSlot(props)
  if (!visible) return null
  const actionMinimum = !conversationOpen && pinnedSlot !== undefined && (!navigationEnabled || props.tabBar === undefined) ? BUTTON_SIZES.md.height + 8 : undefined
  const slotClass = 'pointer-events-none overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable]'

  return (
    <div
      data-shell-bottom=""
      className="z-sticky relative flex min-h-0 flex-col bg-[var(--bg)] pb-[var(--safe-bottom)] lg:pb-0"
      style={actionMinimum === undefined ? undefined : { minHeight: `calc(${actionMinimum}px + var(--safe-bottom))` }}
    >
      <div className="relative mx-auto flex min-h-0 w-full flex-col" style={{ minHeight: actionMinimum }}>
        {props.notice !== undefined ? (
          <div data-shell-notice="" className={`${slotClass} px-4 has-[>div>:not(:empty)]:pt-4 has-[>div>:not(:empty)]:pb-6`}>
            <div data-shell-notice-content="" className="pointer-events-auto mx-auto flex w-full max-w-[740px] flex-col gap-3 [&>:empty]:contents">{props.notice}</div>
          </div>
        ) : null}
        {pinnedSlot !== undefined ? (
          <div data-shell-pinned-slot="" hidden={conversationOpen} className={`${slotClass} min-h-0 ${actionMinimum === undefined ? '' : 'py-1'} lg:pb-4 has-[.k-desk]:p-0! has-[.k-desk]:[scrollbar-gutter:auto]!`} style={{ minHeight: actionMinimum }}>
            <div data-shell-pinned-content="" className="pointer-events-auto mx-auto w-full max-w-[740px] px-[calc(var(--screen-margin)-16px)] pb-3 has-[.k-desk]:p-0! lg:p-0">{pinnedSlot}</div>
          </div>
        ) : null}
        {navigationEnabled && props.tabBar !== undefined ? (
          <div data-shell-tab-bar="" className="shrink-0 lg:hidden"><div data-shell-tab-content="">{props.tabBar}</div></div>
        ) : null}
      </div>
    </div>
  )
}

function getScrollerEnd(hasBottomChrome: boolean) {
  return hasBottomChrome ? '[--shell-scroller-end:var(--orbit-space-64)] lg:[--shell-scroller-end:var(--orbit-space-32)] pb-[var(--shell-scroller-end)]' : ''
}

function getSidebarCreateRefusal(props: ResponsiveShellProps, wide: boolean, collapsed: boolean) {
  if (props.nav === false || !wide || !collapsed || !props.createRefusal) return null
  return <div className="py-4">{props.createRefusal}</div>
}

function ShellConversation({ conversationId, label, wide, children }: Readonly<{
  conversationId: string
  label?: string
  wide: boolean
  children: ReactNode
}>) {
  const configuration = useConversationMotion()
  return <motion.div
            initial={configuration.duration > 0 ? { opacity: 0.6 } : false} animate={{ opacity: 1 }} transition={{ duration: configuration.duration / 1000, ease: configuration.easing }}
            id={conversationId}
            role="dialog"
            aria-modal={!wide || undefined}
            aria-label={label}
            tabIndex={-1}
            data-shell-conversation="overlay"
            className="z-modal fixed inset-0 overflow-hidden bg-[var(--bg)] pt-[var(--safe-top)] pb-[var(--safe-bottom)] lg:absolute lg:pb-0"
          ><main className="h-full"><PageName>{label}</PageName>{children}</main></motion.div>
}

function ShellWideBackground({
  props,
  conversationOpen,
  wide,
  conversationId,
  registerScroller,
}: Readonly<{
  props: ResponsiveShellProps
  conversationOpen: boolean
  wide: boolean
  conversationId: string
  registerScroller?: RefCallback<HTMLElement>
}>) {
  const navigationEnabled = props.nav !== false
  const client = useIsClient()
  const savedCollapsed = useShellStore(state => state.sidebarCollapsed)
  const initialCollapsed = useInitialSidebarCollapsed()
  const collapsed = client ? savedCollapsed : initialCollapsed
  const sidebarRefusal = getSidebarCreateRefusal(props, wide, collapsed)
  const hasBottomChrome = (navigationEnabled && props.tabBar !== undefined)
    || props.notice !== undefined || getPinnedSlot(props) !== undefined
  const scroller = (
    <main ref={registerScroller} data-shell-scroller="" className={`relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] max-lg:has-[.k-desk]:[scrollbar-gutter:auto]! ${getScrollerEnd(hasBottomChrome)} has-[[data-screen]]:[--shell-scroller-end:0px] has-[[data-screen]]:scroll-pt-16`}>
      <span aria-hidden="true" data-shell-scroll-origin="" className="pointer-events-none absolute left-0 top-0 h-px w-px" />
      <div data-shell-page-content="" className="mx-auto min-h-full w-full max-w-[740px] has-[[data-screen]]:h-full has-[[data-screen]]:max-w-none has-[[data-page-viewport]]:h-full">{props.children}</div>
    </main>
  )
  return (
    <ConversationComposerMotionProvider><div className="isolate flex min-w-0 flex-1">
      {navigationEnabled ? <ShellRail {...props} layerOpen={conversationOpen} wide={wide} conversationId={conversationId} collapsed={collapsed} /> : null}
      <div data-shell-column="" className="relative flex h-[var(--keyboard-viewport-height)] min-w-0 flex-1 flex-col pt-[var(--safe-top)]">
        <div data-shell-background="" data-shell-destination="" inert={conversationOpen || undefined} aria-hidden={conversationOpen || undefined}
          className="relative flex h-full min-h-0 w-full flex-col" style={conversationOpen ? { visibility: 'hidden' } : undefined}>
          <div data-shell-page="" className="relative mx-auto flex min-h-24 w-full flex-1 flex-col lg:min-h-8">
            {scroller}
            {props.scrollToTop !== undefined && !conversationOpen ? (
              <div data-shell-scroll-to-top="" className="pointer-events-none absolute inset-x-0 top-16 lg:top-24 z-sticky flex justify-center">
                <div className="pointer-events-auto">{props.scrollToTop}</div>
              </div>
            ) : null}
          </div>
          <ShellBottomChrome props={props} conversationOpen={conversationOpen} visible={hasBottomChrome} />
          <div data-shell-create-refusal="" aria-live="polite" aria-atomic="true" className="min-h-0 overflow-y-auto px-4">{sidebarRefusal}</div>
        </div>
        {conversationOpen ? <OrbitOverlayLayer><ShellConversation conversationId={conversationId} label={props.conversationLabel} wide={wide}>{props.conversation}</ShellConversation></OrbitOverlayLayer> : null}
      </div>
    </div></ConversationComposerMotionProvider>
  )
}

export function ShellWide(props: Readonly<ResponsiveShellProps>) {
  const conversationOpen = props.conversation !== undefined && props.conversationOpen !== false
  const wide = useIsWideDesktop()
  const conversationId = useId()
  const shellRef = useRef<HTMLDivElement>(null)
  useKeyboardViewport(shellRef)
  const returnFocusTriggerRef = useRef<HTMLElement>(null)
  const registerScroller = useShellScrollerRegistration()
  useEffect(markBooted, [])
  useModalFocusTrap(conversationOpen, shellRef, returnFocusTriggerRef, getShellConversationFocusTarget)
  useEffect(() => {
    if (!conversationOpen) return
    const shell = shellRef.current
    const trigger = returnFocusTriggerRef.current
    return () => {
      if (trigger?.isConnected || !shell?.isConnected) return
      const target = getShellHeading(shell)
        ?? shell.querySelector<HTMLElement>('[data-shell-scroller]')
      if (target && !target.hasAttribute('tabindex')) target.tabIndex = -1
      target?.focus({ preventScroll: true })
    }
  }, [conversationOpen])

  return (
    <div
      ref={shellRef}
      data-shell="wide"
      className="flex h-dvh min-h-dvh overflow-hidden bg-[var(--bg)] text-[var(--fg-1)]"
      onFocusCapture={(event) => {
        if (!conversationOpen && event.target instanceof HTMLElement) {
          returnFocusTriggerRef.current = getConversationReturnTarget(event.target, shellRef.current)
        }
      }}
      onClickCapture={(event) => {
        if (!conversationOpen && event.target instanceof Element) {
          const trigger = event.target.closest<HTMLElement>('button, a[href], [role="button"], [data-composer-input]')
          if (trigger) returnFocusTriggerRef.current = getConversationReturnTarget(trigger, shellRef.current)
        }
      }}
    >
      <ShellWideBackground
        props={props}
        conversationOpen={conversationOpen}
        wide={wide}
        conversationId={conversationId}
        registerScroller={registerScroller}
      />
    </div>
  )
}
