'use client'

import { ConversationComposerMotionProvider } from './conversation-composer-motion'
import { TabViewTransition } from '@/components/motion/tab-view-transition'
import { motion } from 'motion/react'
import { useKeyboardViewport } from '@/hooks/use-keyboard-viewport'
import { useConversationMotion } from '@/hooks/use-conversation-motion'

import { SidebarAccount } from './sidebar-account'
import { useTranslations } from 'next-intl'
import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefCallback,
  type CSSProperties,
} from 'react'
import { BUTTON_SIZES, SPACING, TAB_BAR_MIN_HEIGHT, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import type { ShellWideItem, ShellWideProps } from '@orbit/shared/contracts/shell'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { ASTRA_BUTTON_GAP, ASTRA_STACK_CLEARANCE } from '@orbit/shared/utils'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useIsClient } from '@/hooks/use-is-client'
import { PanelLeft, PanelLeftClose, Plus, Search } from '@/components/ui/icons'
import { useShellStore } from '@/stores/shell-store'
import { useInitialSidebarCollapsed } from './sidebar-preference-provider'
import { SHELL_DESTINATION_IDS } from '@orbit/shared/utils'
import { DestinationIcon } from '@/components/navigation/destination-icon'
import { useDestinationIntentPrefetch } from '@/hooks/use-destination-intent-prefetch'
import { Lockup } from '@/components/ui/lockup'
import { Keycap } from '@/components/ui/keycap'
import { FIELD_TRIGGER_PERIMETER, FieldTriggerFill } from '@/components/ui/field-trigger'
import { Button } from '@/components/ui/pill-button'
import { IconButton } from '@/components/ui/icon-button'
import { useShellScrollerRegistration } from './shell-scroller-context'
import { useModalFocusTrap } from './use-modal-focus-trap'
import { getShellHeading } from './shell-header'
import { OrbitNameText } from '@/components/ui/orbit-name-text'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'

function getConversationFocusTarget(container: HTMLElement): HTMLElement {
  return container.querySelector<HTMLElement>('[data-composer-input]:not([disabled])')
    ?? container.querySelector<HTMLElement>('[data-composer-root]')
    ?? container.querySelector<HTMLElement>('button:not([disabled])')
    ?? container
}

function getShellConversationFocusTarget(shell: HTMLElement): HTMLElement {
  const conversation = shell.querySelector<HTMLElement>('[data-shell-conversation]')
  return conversation ? getConversationFocusTarget(conversation) : shell
}

function getConversationReturnTarget(target: HTMLElement): HTMLElement {
  return target.closest('[data-composer-root]')?.querySelector<HTMLElement>('[data-open-conversation]') ?? target
}

type WebShellWideItem = ShellWideItem & { href: string }

type WithDestinationHrefs<Props> = Props extends { items: ShellWideItem[] }
  ? Omit<Props, 'items'> & { items: WebShellWideItem[]; themeAction?: ReactNode }
  : Props

type ResponsiveShellProps = WithDestinationHrefs<ShellWideProps> & { registerHeaderHost?: RefCallback<HTMLDivElement>; astraButton?: ReactNode; tabBar?: ReactNode; fab?: ReactNode; scrollToTop?: ReactNode; createRefusal?: ReactNode; onSidebarNavigate?: () => void; tabViewTransition?: boolean; landmark?: false }

function SidebarItem({
  item,
  active,
  current,
  collapsed,
  onSelect,
}: Readonly<{
  item: WebShellWideItem
  active: boolean
  current: boolean
  collapsed: boolean
  onSelect?: (id: string) => void
}>) {
  const destination = SHELL_DESTINATION_IDS.find((id) => id === item.icon)
  const prefetchDestination = useDestinationIntentPrefetch()
  const content = (
    <>
      {destination ? (
        <DestinationIcon
          destination={destination}
          active={active}
          size={20}
          color={active ? 'var(--primary)' : 'var(--fg-3)'}
        />
      ) : null}
      <span className={collapsed ? 'sr-only' : 'min-w-0 truncate'}>{item.label}</span>
    </>
  )

  return (
    <a
      href={item.href}
      data-habit-create-navigation={onSelect ? '' : undefined}
      className={[
        'flex min-h-[var(--touch-min)] w-full items-center gap-3 rounded-[12px] px-3 text-left text-[14px] font-medium',
        'press-hit-layer transition-[background-color,color,scale] duration-[var(--dur-hover-control),var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-standard),var(--ease-out)] motion-safe:active:scale-[0.96]',
        active
          ? 'text-[var(--primary-soft)] hover:text-[var(--primary-text)] active:text-[var(--primary-text)]'
          : 'text-[var(--fg-3)]',
        'orbit-hover-text hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] touch-manipulation focus-visible:-outline-offset-2',
        collapsed ? 'justify-center' : undefined,
      ].join(' ')}
      aria-current={current ? 'page' : undefined}
      title={collapsed ? item.label : undefined}
      onPointerEnter={() => prefetchDestination(item.href)}
      onTouchStart={() => prefetchDestination(item.href)}
      onFocus={() => prefetchDestination(item.href)}
      onClick={(event) => {
        if (!onSelect || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        onSelect(item.id)
      }}
    >
      {content}
    </a>
  )
}

function SidebarAstraRow({ row, open, conversationId, collapsed }: Readonly<{
  row: { label: string; onOpen: () => void }
  open: boolean
  conversationId: string
  collapsed: boolean
}>) {
  return <button
            type="button"
            data-shell-astra-row=""
            aria-expanded={open}
            aria-controls={open ? conversationId : undefined}
            title={collapsed ? row.label : undefined}
            onClick={row.onOpen}
            className={[
              'flex min-h-[var(--touch-min)] w-full items-center gap-3 rounded-[12px] px-3 text-left text-[14px] font-medium',
              'press-hit-layer transition-[background-color,color,scale] duration-[var(--dur-hover-control),var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-standard),var(--ease-out)] motion-safe:active:scale-[0.96]',
              open
                ? 'text-[var(--primary-soft)] hover:text-[var(--primary-text)] active:text-[var(--primary-text)]'
                : 'text-[var(--fg-3)]',
              'orbit-hover-text hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] touch-manipulation focus-visible:-outline-offset-2',
              collapsed ? 'justify-center' : undefined,
            ].join(' ')}
          >
            <OrbitMascot size={20} />
            <span className={collapsed ? 'sr-only' : 'min-w-0 truncate'}>
              <OrbitNameText text={row.label} />
            </span>
          </button>
}

function SidebarSearch({ onPalette, paletteLabel, paletteHint, collapsed }: Readonly<{ onPalette?: () => void; paletteLabel?: string; paletteHint?: string; collapsed: boolean }>) {
  return <>{onPalette ? (
          <button
            type="button"
            data-shell-search=""
            onClick={onPalette}
            aria-label={paletteLabel}
            title={collapsed ? paletteLabel : undefined}
            className={`press-hit-layer ${FIELD_TRIGGER_PERIMETER} orbit-hover-text ${collapsed ? 'justify-center' : ''} flex min-h-[var(--touch-min)] items-center gap-3 rounded-[12px] bg-[var(--bg-field)] px-3 text-[14px] text-[var(--fg-3)] transition-[color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)] hover:text-[var(--fg-1)] hover:[--fg-3:var(--fg-2)] active:text-[var(--fg-1)] active:[--fg-3:var(--fg-2)] motion-safe:active:scale-[0.96]`}
          >
            <Search size={20} strokeWidth={1.5} aria-hidden="true" />
            <span className={collapsed ? 'sr-only' : 'min-w-0 flex-1 truncate text-left'}>{paletteLabel}</span>
            {!collapsed && paletteHint ? (
              <Keycap>{paletteHint}</Keycap>
            ) : null}
            <FieldTriggerFill />
          </button>
        ) : null}</>
}

function SidebarBrandRow({ collapsed, navigationId, notifications, themeAction }: Readonly<{ collapsed: boolean; navigationId: string; notifications?: ReactNode; themeAction?: ReactNode }>) {
  const client = useIsClient()
  const t = useTranslations()
  const toggleSidebar = useShellStore(state => state.toggleSidebar)
  const toggleLabel = collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')
  const expandedControlsLayout = themeAction ? 'w-full justify-between' : 'self-end'
  const notificationsSlot = notifications ? <span key="notifications" className="flex shrink-0 items-center gap-3">{notifications}</span> : null
  const sidebarToggle = (
    <IconButton
      key="toggle"
      type="button"
      data-shell-sidebar-toggle=""
      label={toggleLabel}
      aria-expanded={!collapsed}
      aria-controls={navigationId}
      disabled={!client}
      onClick={toggleSidebar}
    >
      {collapsed ? <PanelLeft size={20} aria-hidden="true" /> : <PanelLeftClose size={20} aria-hidden="true" />}
    </IconButton>
  )

  return (
    <div data-shell-brand-row="" data-focus-inset="" className={`flex min-h-12 flex-col gap-3 ${collapsed ? 'items-center px-6' : 'items-start ps-6 pe-3'}`}>
      <div className={collapsed ? 'sr-only' : 'flex w-full items-center justify-between gap-3'}>
        <span className="shrink-0"><Lockup /></span>
        {!collapsed ? notificationsSlot : null}
      </div>
      <div className={`flex items-center gap-3 ${collapsed ? 'flex-col' : expandedControlsLayout}`}>
        {themeAction}
        {sidebarToggle}
        {collapsed ? notificationsSlot : null}
      </div>
    </div>
  )
}

function ShellSidebar(props: Readonly<Extract<ResponsiveShellProps, { nav?: true }> & { layerOpen: boolean; wide: boolean; conversationId: string; collapsed: boolean }>) {
  const client = useIsClient()
  const collapsed = props.collapsed
  const navigationId = useId()

  return (
    <aside
      data-shell-sidebar=""
      data-collapsed={collapsed ? 'true' : undefined}
      onClickCapture={(event) => {
        if (!props.layerOpen || !(event.target instanceof Element)) return
        const control = event.target.closest('button, a[href]')
        if (control?.hasAttribute('data-habit-create-navigation') && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
        if (control && !control.hasAttribute('data-shell-astra-row') && !control.hasAttribute('data-shell-sidebar-toggle') && !control.hasAttribute('data-theme-toggle')) props.onSidebarNavigate?.()
      }}
      inert={props.layerOpen && !props.wide || undefined}
      className={`z-sticky hidden h-[var(--keyboard-viewport-height)] ${collapsed ? 'w-[96px]' : 'w-[232px]'} shrink-0 flex-col overflow-y-auto bg-[var(--bg)] pb-6 pt-[max(var(--orbit-space-24),var(--safe-top))] shadow-[inset_-1px_0_0_var(--hairline)] lg:flex`}
    >
      <div className="flex flex-col gap-6">
        <SidebarBrandRow collapsed={collapsed} navigationId={navigationId} notifications={props.notifications} themeAction={props.themeAction} />

        <div className="flex flex-col gap-6 px-6">
          <SidebarSearch onPalette={props.onPalette} paletteLabel={props.paletteLabel} paletteHint={props.paletteHint} collapsed={collapsed} />

          <nav id={navigationId} aria-label={props.navLabel} className="flex flex-col gap-2">
            {props.wide || !client ? <SidebarAstraRow row={props.astraRow} open={props.layerOpen} conversationId={props.conversationId} collapsed={collapsed} /> : null}
            {props.items.map((item) => (
              <SidebarItem
                key={item.id}
                item={item}
                active={!props.layerOpen && item.id === props.activeId}
                current={item.id === props.activeId}
                collapsed={collapsed}
                onSelect={props.onSelect}
              />
            ))}
          </nav>
        </div>
      </div>

      <div className="flex-1 shrink-0 min-h-6" />
      <div className="flex flex-col gap-6 px-6">
        {props.onCreate ? (
          <div className="flex flex-col gap-3">
            <div aria-live="polite" aria-atomic="true">{collapsed ? null : props.createRefusal}</div>
            {collapsed ? <Button onClick={props.onCreate} iconOnly label={props.createLabel} minimumHeight={48}>
              <Plus size={20} aria-hidden="true" />
            </Button> : <Button onClick={props.onCreate}>{props.createLabel}</Button>}
          </div>
        ) : null}
        <SidebarAccount account={props.account} accountEmail={props.accountEmail} collapsed={collapsed} />
      </div>
    </aside>
  )
}

function getPinnedSlot(props: ResponsiveShellProps) {
  if (props.nav === false) return props.action
  return props.composer
}

function ShellBottomViewport({ floating, hasPinnedSlot, minimumHeight, children }: Readonly<{ floating: boolean; hasPinnedSlot: boolean; minimumHeight?: number; children: ReactNode }>) {
  const viewportRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const viewport = viewportRef.current
    const content = viewport?.firstElementChild
    if (!floating || !viewport || !content) return
    const revealBottomControls = () => {
      viewport.style.setProperty('--shell-bottom-content-height', `${content.getBoundingClientRect().height}px`)
      viewport.scrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
    }
    const observer = new ResizeObserver(revealBottomControls)
    observer.observe(viewport)
    observer.observe(content)
    revealBottomControls()
    return () => observer.disconnect()
  }, [floating])
  return <div ref={viewportRef} data-shell-bottom-viewport="" data-floating={floating}
    className={floating ? `${hasPinnedSlot ? 'min-h-[max(var(--orbit-space-64),calc(1.5rem+var(--orbit-space-32)))]' : 'min-h-[min(max(var(--orbit-space-64),calc(1.5rem+var(--orbit-space-32))),var(--shell-bottom-content-height))]'} overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable] lg:contents lg:overflow-visible` : 'contents'}
    style={{ minHeight: minimumHeight }}>
    <div className={floating ? 'lg:contents' : 'contents'}><div className="relative flex min-h-0 flex-col">{children}</div></div>
  </div>
}

function getBottomViewportClasses(floating: boolean) {
  return floating
    ? { scrollOwner: 'lg:overflow-y-auto lg:overflow-x-hidden lg:[scrollbar-gutter:stable]', columnMinimum: 'min-h-16 lg:min-h-0', safeAreaPadding: 'pb-0', safeBottom: '0px' }
    : { scrollOwner: 'overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]', columnMinimum: 'min-h-0', safeAreaPadding: 'pb-[var(--safe-bottom)] lg:pb-0', safeBottom: 'var(--safe-bottom)' }
}

function ShellBottomChrome({ props, conversationOpen, visible }: Readonly<{
  props: ResponsiveShellProps
  conversationOpen: boolean
  visible: boolean
}>) {
  const navigationEnabled = props.nav !== false
  const pinnedSlot = getPinnedSlot(props)
  const floating = props.fab !== undefined
  const { scrollOwner, columnMinimum, safeAreaPadding, safeBottom } = getBottomViewportClasses(floating)
  if (!visible) return null
  const actionMinimum = !conversationOpen && pinnedSlot !== undefined && (!navigationEnabled || props.tabBar === undefined) ? BUTTON_SIZES.md.height + 8 : undefined

  return (
    <div
      data-shell-bottom=""
      className={`z-sticky relative flex min-h-0 flex-col bg-[var(--bg)] ${safeAreaPadding}`}
      style={actionMinimum === undefined ? undefined : { minHeight: `calc(${actionMinimum}px + ${safeBottom})` }}
    >
      <div className={`relative mx-auto flex w-full flex-col ${columnMinimum}`} style={{ minHeight: actionMinimum }}>
        <ShellBottomViewport floating={floating} hasPinnedSlot={pinnedSlot !== undefined} minimumHeight={actionMinimum}>
          {props.notice !== undefined ? (
            <div data-shell-notice="" className={`pointer-events-none ${scrollOwner} px-4 has-[>div>:not(:empty)]:pt-[calc(var(--sh-2-blur)-var(--sh-2-offset-y))] has-[>div>:not(:empty)]:pb-6`}>
              <div data-shell-notice-content="" className="pointer-events-auto mx-auto flex w-full max-w-[740px] flex-col gap-3 [&>:empty]:contents">{props.notice}</div>
            </div>
          ) : null}
          {pinnedSlot !== undefined ? (
            <div data-shell-pinned-slot="" hidden={conversationOpen} className={`pointer-events-none min-h-0 overscroll-contain ${scrollOwner} ${actionMinimum === undefined ? '' : 'py-1'} lg:pb-4`} style={{ minHeight: actionMinimum }}>
                <div data-shell-pinned-content="" className="pointer-events-auto">{pinnedSlot}</div>
            </div>
          ) : null}
        </ShellBottomViewport>
        {navigationEnabled && props.tabBar !== undefined ? (
          <div data-shell-tab-bar="" className="shrink-0 lg:hidden"><div data-shell-tab-content="">{props.tabBar}</div></div>
        ) : null}
      </div>
    </div>
  )
}

const SCROLLER_END_PADDING = 'pb-[var(--shell-scroller-end)]'
const SHELL_PAGE_CLEARANCE = { '--shell-astra-clearance': `${ASTRA_STACK_CLEARANCE}px` } as CSSProperties
const RESERVED_SCROLLER_END = `[--shell-scroller-end:var(--orbit-space-96)] lg:[--shell-scroller-end:var(--orbit-space-32)] ${SCROLLER_END_PADDING}`

function getScrollerSpacing(hasBottomChrome: boolean, reservesComposerSpace: boolean, floating: boolean) {
  const focusClearance = floating ? SPACING.s96 : undefined
  if (!hasBottomChrome) return { padding: '', minimum: 'min-h-0', focusClearance }
  if (floating) return { padding: RESERVED_SCROLLER_END, minimum: 'min-h-[calc(var(--orbit-space-96)+var(--orbit-space-96))] lg:min-h-8', focusClearance }
  return reservesComposerSpace
    ? { padding: RESERVED_SCROLLER_END, minimum: 'min-h-24 lg:min-h-8', focusClearance }
    : { padding: `[--shell-scroller-end:var(--orbit-space-32)] ${SCROLLER_END_PADDING}`, minimum: 'min-h-8', focusClearance }
}

function getFabColumnSpacing({ hasBottomChrome, hasPinnedSlot, floating, astraButton, wide }: Readonly<{
  hasBottomChrome: boolean
  hasPinnedSlot: boolean
  floating: boolean
  astraButton: boolean
  wide: boolean
}>) {
  const fabColumn = floating || astraButton
  const spacing = getScrollerSpacing(hasBottomChrome, hasPinnedSlot || fabColumn, floating)
  return { fabColumn, minimum: spacing.minimum, ...getAstraScrollerSpacing(spacing, floating && astraButton, wide) }
}

function getAstraScrollerSpacing(spacing: ReturnType<typeof getScrollerSpacing>, stacked: boolean, wide: boolean) {
  if (!stacked) return { padding: spacing.padding, focusClearance: wide ? undefined : spacing.focusClearance }
  return {
    padding: `[--shell-scroller-end:var(--shell-astra-clearance)] lg:[--shell-scroller-end:var(--orbit-space-32)] ${SCROLLER_END_PADDING}`,
    focusClearance: 'min(var(--shell-astra-clearance), 50%)',
  }
}

function getSidebarCreateRefusal(props: ResponsiveShellProps, wide: boolean, collapsed: boolean) {
  if (props.nav === false || !wide || !collapsed || !props.createRefusal) return null
  return <div className="py-4">{props.createRefusal}</div>
}

function ShellDestinationViewport({ floating, hasHeader, hasTabBar, children }: Readonly<{
  floating: boolean
  hasHeader: boolean
  hasTabBar: boolean
  children: ReactNode
}>) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const minimumPageHeight = SPACING.s96 + (floating ? SPACING.s96 : 0)
  const minimumHeight = minimumPageHeight + SPACING.s64 + (hasHeader ? TOUCH_TARGET_MIN : 0) + (hasTabBar ? TAB_BAR_MIN_HEIGHT : 0)
  useEffect(() => {
    const viewport = viewportRef.current
    if (!floating || !viewport) return
    const header = viewport.querySelector('[data-shell-header]')
    const tabs = viewport.querySelector('[data-shell-tab-bar]')
    const bottom = viewport.querySelector('[data-shell-bottom-viewport]')
    const resize = () => {
      const bottomMinimum = bottom ? Math.max(SPACING.s64, Number.parseFloat(getComputedStyle(bottom).minHeight)) : SPACING.s64
      const height = minimumPageHeight + bottomMinimum + (header?.getBoundingClientRect().height ?? 0) + (tabs?.getBoundingClientRect().height ?? 0)
      viewport.style.setProperty('--shell-destination-min-height', `${height}px`)
    }
    const observer = new ResizeObserver(resize)
    if (header) observer.observe(header)
    if (tabs) observer.observe(tabs)
    if (bottom) observer.observe(bottom)
    return () => observer.disconnect()
  }, [floating, hasHeader, hasTabBar, minimumPageHeight])
  return <div className={floating ? 'min-h-0 w-screen flex-1 self-center pb-[var(--safe-bottom)] lg:contents' : 'contents'}>
    <div ref={viewportRef} data-shell-destination-viewport="" data-floating={floating}
      className={floating ? 'flex h-full flex-col-reverse overflow-y-auto overflow-x-hidden overscroll-contain [&>[data-shell-background]]:min-h-[var(--shell-destination-min-height)] lg:contents lg:overflow-visible lg:[&>[data-shell-background]]:min-h-0' : 'contents'}
      style={{ '--shell-destination-min-height': `${minimumHeight}px` } as CSSProperties}>
      {children}
    </div>
  </div>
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
            className="z-modal fixed inset-y-0 inset-x-0 lg:max-w-[740px] mx-auto overflow-hidden bg-[var(--bg)] pt-[var(--safe-top)] pb-[var(--safe-bottom)] lg:absolute lg:inset-x-0 lg:bottom-0 lg:top-[max(32px,var(--safe-top))] lg:pt-0 lg:pb-0"

          ><main className="h-full">{children}</main></motion.div>
}

function ShellFabColumn({ astraButton, fab }: Readonly<{ astraButton: ReactNode; fab: ReactNode }>) {
  return <div data-shell-fab-clip="" className="pointer-events-none absolute inset-x-0 bottom-2 z-sticky flex justify-end overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] px-4 py-2 lg:hidden">
    <div data-shell-fab-content="" className="pointer-events-none mx-auto flex w-full max-w-[740px] flex-col items-end" style={{ gap: ASTRA_BUTTON_GAP }}>
      {astraButton !== undefined ? <div data-shell-astra-button="" className="pointer-events-none [&_button]:pointer-events-auto">{astraButton}</div> : null}
      {fab !== undefined ? <div data-shell-fab="" className="pointer-events-none [&_button]:pointer-events-auto">{fab}</div> : null}
    </div>
  </div>
}

function ShellWideBackground({
  props: { registerHeaderHost, tabViewTransition, ...props },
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
  const pinnedSlot = getPinnedSlot(props)
  const hasFlowAction = pinnedSlot !== undefined && (!navigationEnabled || props.tabBar === undefined)
  const hasBottomChrome = (navigationEnabled && props.tabBar !== undefined)
    || props.notice !== undefined || pinnedSlot !== undefined
  const floating = props.fab !== undefined
  const astraSpacing = getFabColumnSpacing({ hasBottomChrome, hasPinnedSlot: pinnedSlot !== undefined, floating, astraButton: props.astraButton !== undefined, wide })
  // WHY: a shell inside a modal dialog sits over a page that already owns the one main landmark. https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/
  const Scroller = props.landmark === false ? 'div' : 'main'
  const scroller = (
    <Scroller
      ref={registerScroller}
      data-shell-scroller=""
      style={{ scrollPaddingBottom: astraSpacing.focusClearance }}
      className={`relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] ${astraSpacing.padding} has-[[data-question-flow]]:[--shell-scroller-end:0px]`}
    >
      <span
        aria-hidden="true"
        data-shell-scroll-origin=""
        className="pointer-events-none absolute left-0 top-0 h-px w-px"
      />
      <div data-shell-page-content="" className="mx-auto min-h-full w-full max-w-[740px] has-[[data-list-motion][inert]]:min-h-[var(--shell-scroll-min-height,100%)] has-[[data-page-viewport]]:h-full">{props.children}</div>
    </Scroller>
  )
  return (
    <ConversationComposerMotionProvider><div
      className="isolate flex min-w-0 flex-1"
    >
      {navigationEnabled ? <ShellSidebar {...props} layerOpen={conversationOpen} wide={wide} conversationId={conversationId} collapsed={collapsed} /> : null}

      <div className="relative flex h-[var(--keyboard-viewport-height)] min-w-0 flex-1 justify-center lg:pl-[max(var(--orbit-space-32),var(--safe-left))] lg:pr-[max(var(--orbit-space-32),var(--safe-right))]">
        <div data-shell-column="" className="orbit-centred-column lg:max-w-[740px] relative flex h-full w-full min-w-0 flex-col pt-[var(--safe-top)] lg:pt-[max(var(--orbit-space-32),var(--safe-top))]">
          <ShellDestinationViewport floating={floating} hasHeader={registerHeaderHost !== undefined || props.header !== undefined} hasTabBar={navigationEnabled && props.tabBar !== undefined}>
          <div data-shell-background="" data-shell-destination="" inert={conversationOpen || undefined} aria-hidden={conversationOpen || undefined}
            className="relative flex h-full w-screen min-h-0 self-center flex-col lg:w-full" style={conversationOpen ? { visibility: 'hidden' } : undefined}>
          {registerHeaderHost !== undefined || props.header !== undefined ? <div data-shell-header-surface="" data-focus-inset="" className={`flex min-h-0 flex-col has-[[data-shell-header-content]:empty]:hidden ${hasFlowAction ? 'min-h-[var(--touch-min)]' : 'shrink-0'}`}>
            <div data-shell-header="" data-shell-header-viewport="" className="mx-auto min-h-0 w-full overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
              <div ref={registerHeaderHost} data-shell-header-content="" className="w-full">{props.header}</div>
            </div>
          </div> : null}
          <div data-shell-page="" className={`relative mx-auto flex w-full flex-1 flex-col ${astraSpacing.minimum}`} style={SHELL_PAGE_CLEARANCE}>
            {tabViewTransition ? <TabViewTransition>{scroller}</TabViewTransition> : scroller}
            {astraSpacing.fabColumn ? <ShellFabColumn astraButton={props.astraButton} fab={props.fab} /> : null}
            {props.scrollToTop !== undefined && !conversationOpen ? (
              <div data-shell-scroll-to-top="" className="pointer-events-none absolute inset-x-0 top-2 z-sticky flex justify-center">
                <div className="pointer-events-auto">{props.scrollToTop}</div>
              </div>
            ) : null}
          </div>
          <ShellBottomChrome props={props} conversationOpen={conversationOpen} visible={hasBottomChrome} />
          <div data-shell-create-refusal="" aria-live="polite" aria-atomic="true" className="min-h-0 overflow-y-auto px-4">{sidebarRefusal}</div>
          </div>
          </ShellDestinationViewport>
          {conversationOpen ? <OrbitOverlayLayer><ShellConversation conversationId={conversationId} label={props.conversationLabel} wide={wide}>{props.conversation}</ShellConversation></OrbitOverlayLayer> : null}
        </div>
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
          returnFocusTriggerRef.current = getConversationReturnTarget(event.target)
        }
      }}
      onClickCapture={(event) => {
        if (!conversationOpen && event.target instanceof Element) {
          const trigger = event.target.closest<HTMLElement>('button, a[href], [role="button"]')
          if (trigger) returnFocusTriggerRef.current = getConversationReturnTarget(trigger)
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
