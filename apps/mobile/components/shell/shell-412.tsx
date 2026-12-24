import { ConversationComposerMotionProvider } from './conversation-composer-motion'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Keyboard, ScrollView, StyleSheet, View, type HostInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Shell412Props } from '@orbit/shared/contracts/shell'
import { ShellNoticeSlotProvider, useShellNoticeHost } from '@/hooks/use-shell-notice-slot'
import { SPACING, TOUCH_TARGET_MIN, BUTTON_SIZES, zLayers, SHELL_CONTENT_MAX_WIDTH, resolvePaper } from '@orbit/shared/theme'
import { createTokensV2 } from '@/lib/theme'
import { useHasMomentPage } from '@/stores/moment-page'
import { Paper, PaperScope, usePaperTokens } from '@/components/kit/paper'
import { useAppTheme } from '@/lib/use-app-theme'
import { ShellComposerSlotProvider, useShellComposerHost } from './shell-composer-slot'
import { KeyboardAwareSheetScrollView, KeyboardAwareView } from '@/components/ui/keyboard-aware-scroll-view'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { TopInset } from '@/components/kit/top-inset'
import { ShellScrollToTopSlotProvider, useShellScrollToTopHost } from './shell-scroll-to-top-slot'
import { ShellFocusTargetContext, ShellListFocusContext } from './shell-focus-target'
import { useScreen } from '@/components/kit/use-screen'
import { useShellContentStyle } from './shell-side-insets'
import { ShellContent } from './shell-content'
import { RootScrollProvider } from './root-scroll-context'
import { SHELL_SCROLLER_CLEARANCE, ShellScrollerClearanceContext } from './shell-scroller-clearance'

function ShellBottomViewport({ minimumHeight, children }: Readonly<{ minimumHeight: number; children: ReactNode }>) {
  const viewportRef = useRef<ScrollView>(null)
  function revealBottomControls() {
    viewportRef.current?.scrollTo({ y: 0, animated: false })
  }
  return <KeyboardAwareSheetScrollView
    ref={viewportRef}
    testID="shell-bottom-viewport"
    revealMargin={0}
    style={[styles.pinnedSlot, { minHeight: minimumHeight }]}
    contentContainerStyle={styles.plainBottomContent}
    scrollEnabled={false}
    keyboardShouldPersistTaps="handled"
    onLayout={revealBottomControls}
    onContentSizeChange={revealBottomControls}
  ><View testID="shell-bottom-content" style={[styles.bottomContent, styles.plainBottomContent]}>{children}</View></KeyboardAwareSheetScrollView>
}

function ShellBottomChrome({
  visible,
  conversationOpen,
  navigationEnabled,
  pinnedSlot,
  desk,
  notice,
  tabBar,
  typing,
  safeAreaBottom,
}: Readonly<{
  visible: boolean
  conversationOpen: boolean
  navigationEnabled: boolean
  pinnedSlot: ReactNode
  desk: boolean
  notice: ReactNode
  tabBar: ReactNode
  typing?: boolean
  safeAreaBottom: number
}>) {
  const { bg: backgroundColor } = usePaperTokens()
  const noticeStyle = useShellContentStyle(useScreen().margin)
  const [noticeFilled, setNoticeFilled] = useState(false)
  const bar = useSceneAnchor('bar')
  if (!visible) return null
  const actionMinimum = !navigationEnabled && pinnedSlot !== undefined ? BUTTON_SIZES.md.height : 0

  return (
    <View
      testID="shell-bottom"
      style={[
        styles.bottomChrome,
        { backgroundColor, paddingBottom: safeAreaBottom },
      ]}
    >
      <View style={[styles.bottomColumn, { minHeight: actionMinimum }]}>
        <ShellBottomViewport minimumHeight={actionMinimum}>
            {notice !== undefined ? <View testID="shell-notice" style={[styles.notice, noticeStyle, noticeFilled && styles.filledNotice]}>
              <View testID="shell-notice-content" style={styles.noticeContent} onLayout={event => setNoticeFilled(event.nativeEvent.layout.height > 0)}>{notice}</View>
            </View> : null}
            {pinnedSlot !== undefined ? (
              <View testID="shell-composer-band" style={[styles.composerBand, { minHeight: actionMinimum, display: conversationOpen ? 'none' : 'flex' }]}>
                <ScrollView testID="shell-pinned-slot" nestedScrollEnabled
                  style={[styles.pinnedSlot, { minHeight: actionMinimum }]}
                  keyboardShouldPersistTaps="handled">{navigationEnabled ? pinnedSlot : <ShellContent>{pinnedSlot}</ShellContent>}</ScrollView>
              </View>
            ) : null}
        </ShellBottomViewport>
      </View>
      {navigationEnabled && !typing ? <View ref={bar} collapsable={false} testID="shell-tab-bar">{tabBar}</View> : null}
      {desk ? <Paper tone="flip" testID="shell-desk-floor" style={[styles.deskFloor, { height: safeAreaBottom }]}>{null}</Paper> : null}
    </View>
  )
}

function FlowViewport({ enabled, constrained, minimumHeight, children }: Readonly<{
  enabled: boolean
  constrained: boolean
  minimumHeight: number
  children: ReactNode
}>) {
  if (!enabled) return <View testID="shell-flow-viewport" style={[styles.flowViewport, styles.flowViewportContent]}>{children}</View>
  if (!constrained) return <View testID="shell-flow-viewport" style={[styles.flowViewport, styles.flowViewportContent]}>{children}</View>
  return (
    <KeyboardAwareSheetScrollView
      testID="shell-flow-viewport"
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      style={styles.flowViewport}
      contentContainerStyle={{ flexGrow: 1, minHeight: minimumHeight + TOUCH_TARGET_MIN }}
    >
      {children}
    </KeyboardAwareSheetScrollView>
  )
}

function ShellScrollToTopSlot({ visible, content }: Readonly<{ visible: boolean; content: React.ReactNode }>) {
  if (!visible || content === undefined) return null
  return <View testID="shell-scroll-to-top" pointerEvents="box-none" style={styles.scrollToTop}>{content}</View>
}

function useShellViewport(navigationEnabled: boolean, safeTop: number, safeBottom: number) {
  const [height, setHeight] = useState<number | null>(null)
  const minimumHeight = safeTop + TOUCH_TARGET_MIN + BUTTON_SIZES.md.height + safeBottom
  const constrained = !navigationEnabled && height !== null && height < minimumHeight
  return { setHeight, constrained, minimumHeight, relaxedScroller: !navigationEnabled && !constrained }
}

function ShellPageContent({ navigationEnabled, safeAreaTop, children }: Readonly<{
  navigationEnabled: boolean
  safeAreaTop?: boolean
  children: ReactNode
}>) {
  return <ShellContent inset={navigationEnabled && safeAreaTop !== false} style={styles.pageContent}>{children}</ShellContent>
}

export function Shell412(props: Readonly<Shell412Props & { safeAreaTop?: boolean }>) {
  const mainRef = useRef<View>(null)
  const focusTarget = useRef<number | null>(null)
  const focusElement = useRef<HostInstance | null>(null)
  const focusHost = useMemo(() => ({ currentTarget: () => focusTarget.current, currentHost: () => focusElement.current, focusMain: () => mainRef.current?.focus() }), [])
  const focusCapture = { onFocusCapture: (event: { nativeEvent: { target: number }; target?: HostInstance }) => { focusTarget.current = event.nativeEvent.target; focusElement.current = event.target ?? null } }
  const registeredScrollToTop = useShellScrollToTopHost()
  const registeredComposer = useShellComposerHost()
  const registeredNotice = useShellNoticeHost()
  const navigationEnabled = props.nav !== false
  const pinnedSlot = navigationEnabled ? (registeredComposer.content ?? props.composer) : props.action
  const notice = registeredNotice.content === undefined
    ? props.notice
    : <>{props.notice}{registeredNotice.content}</>
  const hasBottomChrome = navigationEnabled
    || notice !== undefined
    || pinnedSlot !== undefined
  const conversationOpen = props.conversation !== undefined && props.conversationOpen !== false
  function revealListFocus(target: HostInstance, scrollBy: (offset: number) => void) {
    if (conversationOpen) return
    mainRef.current?.measureInWindow((_left, top, _width, height) => {
      target.measureInWindow((_targetLeft, targetTop, _targetWidth, targetHeight) => {
        if (focusElement.current !== target) return
        const delta = targetTop < top ? targetTop - top
          : Math.max(0, targetTop + targetHeight - (top + height - SHELL_SCROLLER_CLEARANCE))
        if (delta !== 0) scrollBy(delta)
      })
    })
  }
  const insets = useSafeAreaInsets()
  const safeTop = (props.safeAreaTop ?? navigationEnabled) ? insets.top : 0
  const [keyboardVisible, setKeyboardVisible] = useState(false)
  const safeBottom = keyboardVisible ? 0 : insets.bottom
  const viewport = useShellViewport(navigationEnabled, safeTop, safeBottom)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  const scrollToTop = registeredScrollToTop.content ?? props.scrollToTop
  const momentPage = useHasMomentPage()
  const { currentScheme, currentTheme, savedTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const paperColor = useMemo(
    () => (momentPage ? createTokensV2(currentScheme, resolvePaper('moment', savedTheme, currentTheme)).bg : tokens.bg),
    [momentPage, currentScheme, currentTheme, savedTheme, tokens.bg],
  )

  const shell = (
    <View
      {...focusCapture}
      testID="shell-412"
      onLayout={(event) => viewport.setHeight(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: paperColor }]}
    >
      <FlowViewport enabled={!navigationEnabled} constrained={viewport.constrained} minimumHeight={viewport.minimumHeight}>
        <View
          testID="shell-background"
          style={[styles.background, { paddingTop: safeTop }]}
          importantForAccessibility={conversationOpen ? 'no-hide-descendants' : 'auto'}
        >
          <View ref={mainRef} focusable testID="shell-scroller" style={[styles.scroller, viewport.relaxedScroller && styles.flowScroller]}>
            <ShellListFocusContext.Provider value={revealListFocus}><ShellPageContent navigationEnabled={navigationEnabled} safeAreaTop={props.safeAreaTop}><TopInset taken={safeTop > 0}>{props.children}</TopInset></ShellPageContent></ShellListFocusContext.Provider>
            <ShellScrollToTopSlot visible={!conversationOpen} content={scrollToTop} />
          </View>

          <PaperScope tone={momentPage ? 'moment' : 'page'}>
            <ShellBottomChrome
              visible={hasBottomChrome}
              conversationOpen={conversationOpen}
              navigationEnabled={navigationEnabled}
              pinnedSlot={pinnedSlot}
              desk={navigationEnabled && registeredComposer.content !== null}
              notice={notice}
              tabBar={props.tabBar}
              typing={keyboardVisible}
              safeAreaBottom={safeBottom}
            />
          </PaperScope>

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
          <OrbitOverlayLayer><TopInset taken>{props.conversation}</TopInset></OrbitOverlayLayer>
        </View>
      ) : null}
    </View>
  )

  return (
    <ConversationComposerMotionProvider><ShellFocusTargetContext.Provider value={focusHost}>
    <ShellNoticeSlotProvider value={registeredNotice.value}>
      <ShellComposerSlotProvider value={registeredComposer.value}>
        <KeyboardAwareView style={styles.keyboardOwner} avoidKeyboard={navigationEnabled}>
          <ShellScrollerClearanceContext.Provider value={hasBottomChrome ? SHELL_SCROLLER_CLEARANCE : 0}>
            <RootScrollProvider>
              <ShellScrollToTopSlotProvider value={registeredScrollToTop.value}>
                {shell}
              </ShellScrollToTopSlotProvider>
            </RootScrollProvider>
          </ShellScrollerClearanceContext.Provider>
        </KeyboardAwareView>
      </ShellComposerSlotProvider>
    </ShellNoticeSlotProvider>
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
  scrollToTop: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center', zIndex: zLayers.sticky },
  flowScroller: { minHeight: 0 },
  bottomChrome: {
    flexShrink: 1,
    minHeight: 0,
    position: 'relative',
    zIndex: zLayers.sticky,
  },
  pinnedSlot: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  deskFloor: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  composerBand: {
    flexShrink: 1,
    minHeight: 0,
    position: 'relative',
  },
  notice: {
    alignSelf: 'center', maxWidth: SHELL_CONTENT_MAX_WIDTH, width: '100%',
  },
  noticeContent: { gap: SPACING.s12 },
  filledNotice: { paddingTop: SPACING.s12, paddingBottom: SPACING.s24 },
  bottomColumn: {
    flexShrink: 1,
    minHeight: 0,
    alignSelf: 'center',
    width: '100%',
  },
  bottomContent: { position: 'relative' },
  plainBottomContent: { flexShrink: 1 },
  conversation: {
    alignSelf: 'center',
    width: '100%',
    bottom: 0,
    position: 'absolute',
    top: 0,
    zIndex: zLayers.modal,
  },
})
