import { AstraButton, useAstraButtonBlocked } from './astra-button'
import { ConversationComposerMotionProvider } from './conversation-composer-motion'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Keyboard, ScrollView, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Shell412Props } from '@orbit/shared/contracts/shell'
import { ShellNoticeSlotProvider, useShellNoticeHost } from '@/hooks/use-shell-notice-slot'
import { PADDING, SPACING, TOUCH_TARGET_MIN, BUTTON_SIZES, zLayers, SHELL_CONTENT_MAX_WIDTH, TAB_BAR_MIN_HEIGHT } from '@orbit/shared/theme'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { ShellComposerSlotProvider, useShellComposerHost } from './shell-composer-slot'
import { ShellHeaderSlotProvider, useShellHeaderHost } from './shell-header-slot'
import { KeyboardAwareSheetScrollView, KeyboardAwareView } from '@/components/ui/keyboard-aware-scroll-view'
import { ShellScrollToTopSlotProvider, useShellScrollToTopHost } from './shell-scroll-to-top-slot'
import { ShellFocusTargetContext, ShellListFocusContext } from './shell-focus-target'
import { useShellContentStyle } from './shell-side-insets'
import { ShellContent } from './shell-content'
import { RootScrollProvider } from './root-scroll-context'
import { ASTRA_BUTTON_GAP, ASTRA_STACK_CLEARANCE } from '@orbit/shared/utils'
import { SHELL_SCROLLER_CLEARANCE, ShellScrollerClearanceContext } from './shell-scroller-clearance'

function ShellBottomViewport({ floating, minimumHeight, onSlotHeight, children }: Readonly<{
  floating: boolean
  minimumHeight: number
  onSlotHeight: (height: number) => void
  children: ReactNode
}>) {
  const viewportRef = useRef<ScrollView>(null)
  const viewportSize = useRef({ height: 0, contentHeight: 0 })
  function revealBottomControls() {
    const { height, contentHeight } = viewportSize.current
    viewportRef.current?.scrollTo({ y: floating ? Math.max(0, contentHeight - height) : 0, animated: false })
  }
  return <KeyboardAwareSheetScrollView
    ref={viewportRef}
    testID="shell-bottom-viewport"
    style={[floating ? styles.bottomViewport : styles.pinnedSlot, { minHeight: minimumHeight }]}
    contentContainerStyle={floating ? undefined : styles.plainBottomContent}
    scrollEnabled={floating}
    keyboardShouldPersistTaps="handled"
    nestedScrollEnabled={floating}
    onLayout={event => { viewportSize.current.height = event.nativeEvent.layout.height; revealBottomControls() }}
    onContentSizeChange={(_width, height) => { viewportSize.current.contentHeight = height; revealBottomControls() }}
  ><View testID="shell-bottom-content" onLayout={event => onSlotHeight(event.nativeEvent.layout.height)} style={[styles.bottomContent, !floating && styles.plainBottomContent]}>{children}</View></KeyboardAwareSheetScrollView>
}

function ShellBottomChrome({
  visible,
  conversationOpen,
  navigationEnabled,
  pinnedSlot,
  notice,
  floating,
  tabBar,
  backgroundColor,
  safeAreaBottom,
  minimumViewportHeight,
  onTabBarHeight,
  onSlotHeight,
}: Readonly<{
  visible: boolean
  conversationOpen: boolean
  navigationEnabled: boolean
  pinnedSlot: ReactNode
  notice: ReactNode
  floating: boolean
  tabBar: ReactNode
  backgroundColor: string
  safeAreaBottom: number
  minimumViewportHeight: number
  onTabBarHeight: (height: number) => void
  onSlotHeight: (height: number) => void
}>) {
  const noticeStyle = useShellContentStyle(PADDING.screenGutter)
  const [noticeFilled, setNoticeFilled] = useState(false)
  if (!visible) return null
  const actionMinimum = !navigationEnabled && pinnedSlot !== undefined ? BUTTON_SIZES.md.height : 0
  const minimumHeight = floating ? minimumViewportHeight : actionMinimum

  return (
    <View
      testID="shell-bottom"
      style={[
        styles.bottomChrome,
        { backgroundColor, paddingBottom: safeAreaBottom },
      ]}
    >
      <View style={[styles.bottomColumn, { minHeight: minimumHeight }, floating && styles.floatingColumn]}>
        <ShellBottomViewport floating={floating} minimumHeight={minimumHeight} onSlotHeight={onSlotHeight}>
            {notice !== undefined ? <View testID="shell-notice" style={[styles.notice, noticeStyle, noticeFilled && styles.filledNotice]}>
              <View testID="shell-notice-content" style={styles.noticeContent} onLayout={event => setNoticeFilled(event.nativeEvent.layout.height > 0)}>{notice}</View>
            </View> : null}
            {pinnedSlot !== undefined ? (
              <View testID="shell-composer-band" style={[styles.composerBand, { minHeight: actionMinimum, display: conversationOpen ? 'none' : 'flex' }]}>
                <ScrollView testID="shell-pinned-slot" scrollEnabled={!floating} nestedScrollEnabled={!floating}
                  style={[styles.pinnedSlot, floating && styles.floatingPinnedSlot, { minHeight: actionMinimum }]}
                  keyboardShouldPersistTaps="handled">{navigationEnabled ? pinnedSlot : <ShellContent>{pinnedSlot}</ShellContent>}</ScrollView>
              </View>
            ) : null}
        </ShellBottomViewport>
      </View>
      {navigationEnabled ? <View testID="shell-tab-bar" onLayout={event => onTabBarHeight(event.nativeEvent.layout.height)}>{tabBar}</View> : null}
    </View>
  )
}

function FlowViewport({ enabled, constrained, minimumHeight, revealEnd, children }: Readonly<{
  enabled: boolean
  constrained: boolean
  minimumHeight: number
  revealEnd: boolean
  children: ReactNode
}>) {
  const viewportRef = useRef<ScrollView>(null)
  const viewportSize = useRef({ height: 0, contentHeight: 0 })
  const followingEnd = useRef(true)
  const wasRecovering = useRef(false)
  const recovering = enabled && constrained && revealEnd
  const revealTrailingControls = useCallback(() => {
    const { height, contentHeight } = viewportSize.current
    if (!recovering || !followingEnd.current || height === 0 || contentHeight === 0) return
    viewportRef.current?.scrollTo({ y: Math.max(0, contentHeight - height), animated: false })
  }, [recovering])
  useEffect(() => {
    if (recovering) {
      followingEnd.current = true
      revealTrailingControls()
    } else if (wasRecovering.current) {
      viewportRef.current?.scrollTo({ y: 0, animated: false })
    }
    wasRecovering.current = recovering
  }, [recovering, revealTrailingControls])
  return (
    <KeyboardAwareSheetScrollView
      ref={viewportRef}
      testID="shell-flow-viewport"
      scrollEnabled={enabled && constrained}
      nestedScrollEnabled={enabled && constrained}
      keyboardShouldPersistTaps="handled"
      onLayout={event => { viewportSize.current.height = event.nativeEvent.layout.height; revealTrailingControls() }}
      onContentSizeChange={(_width, height) => { viewportSize.current.contentHeight = height; revealTrailingControls() }}
      onScroll={event => {
        const { height, contentHeight } = viewportSize.current
        followingEnd.current = Math.ceil(event.nativeEvent.contentOffset.y) >= Math.max(0, contentHeight - height)
      }}
      scrollEventThrottle={16}
      style={styles.flowViewport}
      contentContainerStyle={enabled && constrained
        ? { flexGrow: 1, minHeight: minimumHeight + TOUCH_TARGET_MIN }
        : styles.flowViewportContent}
    >
      {children}
    </KeyboardAwareSheetScrollView>
  )
}

function ShellScrollToTopSlot({ visible, content }: Readonly<{ visible: boolean; content: React.ReactNode }>) {
  if (!visible || content === undefined) return null
  return <View testID="shell-scroll-to-top" pointerEvents="box-none" style={styles.scrollToTop}>{content}</View>
}

function ShellFabColumn({ astraVisible, fab, height }: Readonly<{ astraVisible: boolean; fab: ReactNode; height: number }>) {
  if (!astraVisible && fab === undefined) return null
  return <View testID="shell-fab-band" pointerEvents="box-none" style={[styles.fabBand, { height }]}>
    <ShellContent style={{ height }} pointerEvents="box-none"><View style={styles.fabBandFill} pointerEvents="box-none">
      <View testID="shell-fab-column" pointerEvents="box-none" style={styles.fabColumn}>
        {astraVisible ? <AstraButton /> : null}
        {fab !== undefined ? <View testID="shell-fab" pointerEvents="box-none">{fab}</View> : null}
      </View>
    </View></ShellContent>
  </View>
}

function useShellViewport({ navigationEnabled, hasFab, hasHeader, hasTabBar, safeTop, safeBottom, minimumBottomHeight }: Readonly<{
  navigationEnabled: boolean
  hasFab: boolean
  hasHeader: boolean
  hasTabBar: boolean
  safeTop: number
  safeBottom: number
  minimumBottomHeight: number
}>) {
  const [height, setHeight] = useState<number | null>(null)
  const [headerHeight, setHeaderHeight] = useState<number>(hasHeader ? TOUCH_TARGET_MIN : 0)
  const [tabBarHeight, setTabBarHeight] = useState<number>(hasTabBar ? TAB_BAR_MIN_HEIGHT : 0)
  const minimumFlowHeight = safeTop + TOUCH_TARGET_MIN + BUTTON_SIZES.md.height + safeBottom
  const minimumDestinationHeight = headerHeight + SPACING.s96 + (hasFab ? SHELL_SCROLLER_CLEARANCE : 0) + minimumBottomHeight + tabBarHeight
  const constrainedFlow = !navigationEnabled && height !== null && height < minimumFlowHeight
  const constrainedDestination = navigationEnabled && hasFab && height !== null
    && height - safeTop - safeBottom < minimumDestinationHeight
  return {
    setHeight, setHeaderHeight, setTabBarHeight, headerHeight, tabBarHeight,
    scrollable: !navigationEnabled || constrainedDestination,
    constrained: constrainedFlow || constrainedDestination,
    minimumHeight: navigationEnabled ? minimumDestinationHeight - TOUCH_TARGET_MIN : minimumFlowHeight,
    outerInsets: constrainedDestination ? { paddingTop: safeTop, paddingBottom: safeBottom } : undefined,
    innerInsets: constrainedDestination ? { top: 0, bottom: 0 } : { top: safeTop, bottom: safeBottom },
    relaxedScroller: !navigationEnabled && !constrainedFlow,
  }
}

function ShellPageContent({ framed, navigationEnabled, safeAreaTop, children }: Readonly<{
  framed: boolean
  navigationEnabled: boolean
  safeAreaTop?: boolean
  children: ReactNode
}>) {
  return <ShellContent inset={framed || navigationEnabled && safeAreaTop !== false} style={styles.pageContent}>{children}</ShellContent>
}

function getBottomViewportMinimum(minimum: number, slotHeight: number, hasPinnedSlot: boolean) {
  return hasPinnedSlot ? minimum : Math.min(minimum, slotHeight)
}

function useFabColumn({ astraButton, conversationOpen, floating, reservesSpace }: Readonly<{
  astraButton?: boolean
  conversationOpen: boolean
  floating: boolean
  reservesSpace: boolean
}>) {
  const astraEnabled = astraButton === true && !conversationOpen
  const astraBlocked = useAstraButtonBlocked(astraEnabled)
  const astraVisible = astraEnabled && !astraBlocked
  const scrollerClearance = astraButton === true && floating ? ASTRA_STACK_CLEARANCE
    : astraButton === true || reservesSpace ? SHELL_SCROLLER_CLEARANCE : 32
  return { astraVisible, scrollerClearance, height: astraVisible && floating ? ASTRA_STACK_CLEARANCE : SHELL_SCROLLER_CLEARANCE }
}

export function Shell412(props: Readonly<Shell412Props & { safeAreaTop?: boolean; astraButton?: boolean; headerSlot?: boolean }>) {
  const [slotHeight, setSlotHeight] = useState(0)
  const mainRef = useRef<View>(null)
  const focusTarget = useRef<number | null>(null)
  const focusElement = useRef<HostInstance | null>(null)
  const focusHost = useMemo(() => ({ currentTarget: () => focusTarget.current, currentHost: () => focusElement.current, focusMain: () => mainRef.current?.focus() }), [])
  const focusCapture = { onFocusCapture: (event: { nativeEvent: { target: number }; target?: HostInstance }) => { focusTarget.current = event.nativeEvent.target; focusElement.current = event.target ?? null } }
  const registeredScrollToTop = useShellScrollToTopHost()
  const registeredHeader = useShellHeaderHost()
  const registeredHeaderShown = props.headerSlot !== false
  const header = registeredHeaderShown ? registeredHeader.content ?? props.header : props.header
  const registeredComposer = useShellComposerHost()
  const registeredNotice = useShellNoticeHost()
  const navigationEnabled = props.nav !== false
  const floating = props.fab !== undefined
  const pinnedSlot = navigationEnabled ? (registeredComposer.content ?? props.composer) : props.action
  const notice = registeredNotice.content === undefined
    ? props.notice
    : <>{props.notice}{registeredNotice.content}</>
  const hasBottomChrome = navigationEnabled
    || notice !== undefined
    || pinnedSlot !== undefined
    || props.fab !== undefined
  const conversationOpen = props.conversation !== undefined && props.conversationOpen !== false
  const fabColumn = useFabColumn({ astraButton: props.astraButton, conversationOpen, floating,
    reservesSpace: pinnedSlot !== undefined || floating })
  const scrollerClearance = fabColumn.scrollerClearance
  function revealListFocus(target: HostInstance, scrollBy: (offset: number) => void) {
    if (props.fab === undefined || conversationOpen) return
    mainRef.current?.measureInWindow((_left, top, _width, height) => {
      target.measureInWindow((_targetLeft, targetTop, _targetWidth, targetHeight) => {
        if (focusElement.current !== target) return
        const delta = targetTop < top ? targetTop - top
          : Math.max(0, targetTop + targetHeight - (top + height - scrollerClearance))
        if (delta !== 0) scrollBy(delta)
      })
    })
  }
  const insets = useSafeAreaInsets()
  const { fontScale } = useWindowDimensions()
  const minimumBottomHeight = Math.max(SPACING.s64, SPACING.s24 * fontScale + SPACING.s32)
  const safeTop = (props.safeAreaTop ?? navigationEnabled) ? insets.top : 0
  const [keyboardVisible, setKeyboardVisible] = useState(false)
  const safeBottom = keyboardVisible ? 0 : insets.bottom
  const viewport = useShellViewport({ navigationEnabled, hasFab: floating, hasHeader: header !== undefined,
    hasTabBar: props.tabBar !== undefined, safeTop, safeBottom, minimumBottomHeight })
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  const scrollToTop = registeredScrollToTop.content ?? props.scrollToTop
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )

  const shell = (
    <View
      {...focusCapture}
      testID="shell-412"
      onLayout={(event) => viewport.setHeight(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: tokens.bg }, viewport.outerInsets]}
    >
      <FlowViewport enabled={viewport.scrollable} constrained={viewport.constrained} minimumHeight={viewport.minimumHeight} revealEnd={navigationEnabled && floating}>
        <View
          testID="shell-background"
          style={[styles.background, { paddingTop: viewport.innerInsets.top }]}
          importantForAccessibility={conversationOpen ? 'no-hide-descendants' : 'auto'}
        >
          {header !== undefined ? (
            navigationEnabled ? <View testID="shell-header" onLayout={event => viewport.setHeaderHeight(event.nativeEvent.layout.height)}><ShellContent>{header}</ShellContent></View> : (
              <KeyboardAwareSheetScrollView testID="shell-header" style={[styles.pinnedSlot, styles.flowHeader]} keyboardShouldPersistTaps="handled"><ShellContent>{header}</ShellContent></KeyboardAwareSheetScrollView>
            )
          ) : null}

          <View ref={mainRef} focusable testID="shell-scroller" style={[styles.scroller, floating && styles.floatingScroller, viewport.relaxedScroller && styles.flowScroller]}>
            <ShellListFocusContext.Provider value={revealListFocus}><ShellPageContent framed={header !== undefined} navigationEnabled={navigationEnabled} safeAreaTop={props.safeAreaTop}>{props.children}</ShellPageContent></ShellListFocusContext.Provider>
            <ShellScrollToTopSlot visible={!conversationOpen} content={scrollToTop} />
            <ShellFabColumn astraVisible={fabColumn.astraVisible} fab={props.fab} height={fabColumn.height} />
          </View>

          <ShellBottomChrome
            visible={hasBottomChrome}
            conversationOpen={conversationOpen}
            navigationEnabled={navigationEnabled}
            pinnedSlot={pinnedSlot}
            notice={notice}
            floating={floating}
            tabBar={props.tabBar}
            backgroundColor={tokens.bg}
            safeAreaBottom={viewport.innerInsets.bottom}
            minimumViewportHeight={getBottomViewportMinimum(minimumBottomHeight, slotHeight, pinnedSlot !== undefined)}
            onTabBarHeight={viewport.setTabBarHeight}
            onSlotHeight={setSlotHeight}
          />

          {props.sheets}
        </View>
      </FlowViewport>

      {conversationOpen ? (
        <View
          accessibilityRole="none"
          accessibilityLabel={props.conversationLabel}
          accessibilityViewIsModal
          testID="shell-conversation"
          style={[styles.conversation, { backgroundColor: tokens.bg, paddingTop: insets.top }]}
        >
          <OrbitOverlayLayer>{props.conversation}</OrbitOverlayLayer>
        </View>
      ) : null}
    </View>
  )

  return (
    <ConversationComposerMotionProvider><ShellFocusTargetContext.Provider value={focusHost}>
    <ShellHeaderSlotProvider value={registeredHeader.value}>
      <ShellNoticeSlotProvider value={registeredNotice.value}>
        <ShellComposerSlotProvider value={registeredComposer.value}>
          <KeyboardAwareView style={styles.keyboardOwner} avoidKeyboard={navigationEnabled}>
            <ShellScrollerClearanceContext.Provider value={hasBottomChrome ? scrollerClearance : 0}>
              <RootScrollProvider>
                <ShellScrollToTopSlotProvider value={registeredScrollToTop.value}>
                  {shell}
                </ShellScrollToTopSlotProvider>
              </RootScrollProvider>
            </ShellScrollerClearanceContext.Provider>
          </KeyboardAwareView>
        </ShellComposerSlotProvider>
      </ShellNoticeSlotProvider>
    </ShellHeaderSlotProvider>
    </ShellFocusTargetContext.Provider></ConversationComposerMotionProvider>
  )
}

const styles = StyleSheet.create({
  flowViewport: { flex: 1 },
  flowViewportContent: { flex: 1 },
  keyboardOwner: {
    flex: 1,
  },
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  background: {
    alignSelf: 'center',
    width: '100%',
    flex: 1,
  },
  pageContent: { flex: 1 },
  scroller: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
  },
  floatingScroller: { minHeight: SPACING.s96 + SHELL_SCROLLER_CLEARANCE },
  scrollToTop: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center', zIndex: zLayers.sticky },
  flowScroller: { minHeight: 0 },
  flowHeader: { minHeight: TOUCH_TARGET_MIN },
  bottomChrome: {
    flexShrink: 1,
    minHeight: 0,
    position: 'relative',
    zIndex: zLayers.sticky,
  },
  pinnedSlot: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  floatingPinnedSlot: { flexShrink: 0 },
  composerBand: {
    flexShrink: 1,
    minHeight: 0,
    position: 'relative',
  },
  notice: {
    alignSelf: 'center', maxWidth: SHELL_CONTENT_MAX_WIDTH, width: '100%',
    paddingHorizontal: PADDING.screenGutter,
  },
  noticeContent: { gap: SPACING.s12 },
  filledNotice: { paddingTop: SPACING.s12, paddingBottom: SPACING.s24 },
  bottomColumn: {
    flexShrink: 1,
    minHeight: 0,
    alignSelf: 'center',
    width: '100%',
  },
  floatingColumn: { flexGrow: 1 },
  bottomContent: { position: 'relative' },
  plainBottomContent: { flexShrink: 1 },
  bottomViewport: { flexGrow: 1, flexShrink: 1, minHeight: 0 },
  fabBand: { position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: zLayers.sticky },
  fabBandFill: { flex: 1 },
  fabColumn: { bottom: 16, position: 'absolute', right: 16, alignItems: 'center', gap: ASTRA_BUTTON_GAP },
  conversation: {
    alignSelf: 'center',
    width: '100%',
    bottom: 0,
    position: 'absolute',
    top: 0,
    zIndex: zLayers.modal,
  },
})
