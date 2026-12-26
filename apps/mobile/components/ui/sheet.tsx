import { PersonalText } from '@/components/ui/personal-text'
import { ActionRow } from './action-row'
import { MotionPressable as Pressable } from '@/components/ui/motion-pressable'
import { PressScale } from '@/components/motion/press-scale'
import { usePressValue } from '@/components/motion/press-value'
import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import type { Rect } from '@orbit/scene'
import { SHEET_SCENE, type SheetProps } from '@orbit/shared/contracts/overlay'
import { DESK_RADIUS, PADDING, SPACING, SHEET_BODY_INSETS, SHELL_CONTENT_MAX_WIDTH } from '@orbit/shared/theme'
import { getPrefersReducedMotion, usePrefersReducedMotion } from '@/lib/motion'
import { blurFocusedInputIfSame, currentFocusedInput, dismissFocusedInput } from '@/lib/focused-field'
import { TrueSheet, type DidPresentEvent } from '@lodev09/react-native-true-sheet'
import { AccessibilityInfo, Platform, StyleSheet, Text, View, experimental_LayoutConformance as LayoutConformance, type LayoutChangeEvent, type ScrollView, type NativeSyntheticEvent, type NativeScrollEvent } from 'react-native'
import { useOverlayFocus } from './focus-provenance-view'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from '@/components/ui/icons'
import { KeyboardAwareScreenShiftProvider, KeyboardAwareSheetScrollView } from '@/components/ui/keyboard-aware-scroll-view'
import { PaperScope } from '@/components/kit/paper'
import { SceneLayerContext } from '@/components/scene'
import { SceneSlot, SceneStage, useSceneAnchor, useSceneMoved, type SheetEdge } from '@/components/kit/scene-slot'
import { SIZES } from '@/components/kit/sizes'
import { useScreen } from '@/components/kit/use-screen'
import { createTokensV2, kitType } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { useUIStore } from '@/stores/ui-store'
import { getModalError } from '@orbit/shared/stores'
import { useAppToastStore } from '@/stores/app-toast-store'
import { AppToast } from '@/components/ui/app-toast'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'

const MAX_HEIGHT_RATIO = 0.88
const SCROLL_EDGE_PEEK = 24
// WHY: A dimmed backdrop captures outside taps instead of passing them to the underlying form. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/android/src/main/java/com/lodev09/truesheet/core/TrueSheetDimView.kt#L24-L27
const TRUE_SHEET_DIMMED = true

export function dismissAllSheets(): Promise<void> {
  return TrueSheet.dismissAll()
}

export interface SheetHandle {
  /**
   * Dismisses the native sheet and runs `exitAction` once the dismissal
   * completes. Without an `exitAction` the sheet's own `onClose` runs instead.
   * `onRejected` runs instead of either when the native dismissal rejects.
   */
  requestClose: (exitAction?: () => void, onRejected?: () => void) => void
  /** Reports whether the native dismissal finished, so a host can unmount without a second dismissal. */
  isDismissed: () => boolean
}

/**
 * The one close path a sheet host may use. Direct navigation from a presented TrueSheet requires the react-native-screens patch (https://sheet.lodev09.com/guides/navigation).
 * This app ships without it, so dismiss before navigating and never flip the open state directly.
 * The all-Modals claim was an inference: `main`'s `anchored-menu.tsx`, absent from this branch, raced render-phase `setState` with queued async `setState` at mount (thomasluizon/orbit-tickets#134; fixed in thomasluizon/orbit-ui-mobile#1041).
 * Apply D136: "Reproduce a device bug on the exact shipped build before calling it fixed."
 */
export function useSheetHost() {
  const sheetRef = useRef<SheetHandle>(null)

  const closeSheet = useCallback((exitAction?: () => void, onRejected?: () => void) => {
    const handle = sheetRef.current
    if (handle) handle.requestClose(exitAction, onRejected)
    else exitAction?.()
  }, [])

  return { sheetRef, closeSheet }
}

// WHY: present() sizes the sheet from the content laid out at that moment, so a busy phone that lays out the footer after 500 ms got a sheet with its buttons below the screen edge. Only a footer that never lays out stops the wait. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/android/src/main/java/com/lodev09/truesheet/TrueSheetViewController.kt#L914-L939
const FOOTER_LAYOUT_STALL_MS = 30000
const PIXEL_ROUNDING_TOLERANCE = 1
const SHEET_ROOM = 150
const FOOTER_RESYNC_PX = 1

function canPresentSheet(hasActions: boolean, isMounted: boolean, footerHeight: number, footerSpaceHeight: number, footerLayoutStalled: boolean): boolean {
  if (!hasActions) return true
  if (!isMounted) return false
  return footerLayoutStalled || (footerHeight > 0 && Math.abs(footerHeight - footerSpaceHeight) < PIXEL_ROUNDING_TOLERANCE)
}

/** Reads the footer and its reserved space as they lay out, for the Android update sheet footer report (#2030). */
export interface SheetFooterProbe {
  footerRef: RefObject<View | null>
  onFooterLayout: (height: number) => void
  onFooterSpaceLayout: (height: number) => void
}

interface MobileSheetProps extends SheetProps {
  initialFocus?: RefObject<View | null>
  onDidPresent?: (event: DidPresentEvent) => void
  onBackPress?: () => void
  ref?: Ref<SheetHandle>
  virtualizedBody?: boolean
  footerProbe?: SheetFooterProbe
}

/** The native overlay surface. Callers mount it only while it is open, and keep it mounted until its native dismissal finishes (`useSheetPresence`). */
export function Sheet(props: Readonly<MobileSheetProps>) {
  const edge = useRef<Rect | null>(null)
  return <PaperScope tone="flip"><SceneStage edge={edge}><SheetSurface {...props} edge={edge} /></SceneStage></PaperScope>
}

function SheetRoom({ scene }: Readonly<Pick<SheetProps, 'scene'>>) {
  return scene?.options?.target === 'room' ? <RoomAnchor /> : null
}

function RoomAnchor() {
  return <View ref={useSceneAnchor('room')} collapsable={false} style={{ height: SHEET_ROOM }} />
}

// WHY: UIKit and TrueSheet remember a focused field behind a dimmed sheet and restore it on dismiss, opening the keyboard over the page https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/android/src/main/java/com/lodev09/truesheet/TrueSheetViewController.kt#L1377-L1386
function useDismissBackgroundInput() {
  const [focusedBeforeSheet] = useState(currentFocusedInput)
  useLayoutEffect(() => {
    blurFocusedInputIfSame(focusedBeforeSheet)
  }, [focusedBeforeSheet])
}

function SheetSurface({
  title,
  titleMode = 'label',
  accessibleTitle,
  headerAccessory,
  actions,
  minimumBodyWidth,
  boundedBody = false,
  onClose,
  onAttemptDismiss,
  onBackPress,
  virtualizedBody = false,
  initialFocus,
  onDidPresent,
  footerProbe,
  children,
  scene = SHEET_SCENE,
  closable = true,
  edge,
  ref,
}: Readonly<MobileSheetProps & { edge: SheetEdge }>) {
  const reducedMotion = usePrefersReducedMotion()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  useDismissBackgroundInput()
  useOverlayFocus(true)
  const insets = useSafeAreaInsets()
  const { height, width, margin } = useScreen()
  const styles = useMemo(() => createStyles(tokens, margin + insets.left, margin + insets.right), [tokens, margin, insets.left, insets.right])
  const bodyPaddingHorizontal = minimumBodyWidth == null
    ? margin
    : SHEET_BODY_INSETS.reduce<number>((inset, step) => (
      minimumBodyWidth + step * 2 <= Math.min(width, SHELL_CONTENT_MAX_WIDTH) - insets.left - insets.right ? step : inset
    ), SHEET_BODY_INSETS[0])
  const bodyStyle = [styles.body, { paddingHorizontal: bodyPaddingHorizontal, paddingLeft: bodyPaddingHorizontal + insets.left, paddingRight: bodyPaddingHorizontal + insets.right }]
  const bottomInset = insets.bottom
  const { titleClamped, titleExpanded, titleFocused, onTitleFocusChange, onClampedChange, bodyRef, handleBodyScroll, toggleTitle } = useSheetTitleDisclosure(title)
  const [headerHeight, setHeaderHeight] = useState(0)
  const [footerHeight, setFooterHeight] = useState(0)
  const [footerSpaceHeight, setFooterSpaceHeight] = useState(0)
  const [isMounted, setIsMounted] = useState(false)
  const [footerLayoutStalled, setFooterLayoutStalled] = useState(false)
  const { t } = useTranslation()
  const closePress = usePressValue()
  const overlayId = useId()
  const sheetId = `sheet:${overlayId}`
  const registerOpenOverlay = useUIStore((state) => state.registerOpenOverlay)
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)
  const topOverlayId = useUIStore((state) => state.openOverlayIds.at(-1))
  const modalError = useAppToastStore(getModalError)
  // WHY: TrueSheetViewController.present runs setupSheetDetents before setting isPresented, so a sheet-footer-space resize that lands during present drops updateSheetIfNeeded while positionFooter translates the absolute footer below the shorter sheet. Wait until sheet-footer-space lays out at the measured footer height. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/android/src/main/java/com/lodev09/truesheet/TrueSheetViewController.kt#L914-L939
  const canPresent = canPresentSheet(Boolean(actions), isMounted, footerHeight, footerSpaceHeight, footerLayoutStalled)
  const sheetRef = useRef<TrueSheet>(null)
  const exitActionRef = useRef<(() => void) | null>(null)
  const onCloseRef = useRef(onClose)
  const closeCompletedRef = useRef(false)
  const presentationPendingRef = useRef(false)
  const presentationRequestedRef = useRef(false)
  const waitsForActionsRef = useRef(Boolean(actions))

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const handleDidDismiss = useCallback(() => {
    if (closeCompletedRef.current) return
    closeCompletedRef.current = true
    unregisterOpenOverlay(sheetId)
    const exitAction = exitActionRef.current
    exitActionRef.current = null
    if (exitAction) {
      exitAction()
      return
    }
    onCloseRef.current?.()
  }, [sheetId, unregisterOpenOverlay])

  useEffect(() => {
    registerOpenOverlay(sheetId)
    return () => unregisterOpenOverlay(sheetId)
  }, [sheetId, registerOpenOverlay, unregisterOpenOverlay])

  useEffect(() => {
    if (!isMounted) return
    const timer = setTimeout(() => { if (!presentationRequestedRef.current) setFooterLayoutStalled(true) }, FOOTER_LAYOUT_STALL_MS)
    return () => clearTimeout(timer)
  }, [isMounted])

  useEffect(() => {
    if (!canPresent) return
    let active = true
    void getPrefersReducedMotion().then((reduceMotion) => {
      if (!active || closeCompletedRef.current || presentationRequestedRef.current) return
      presentationRequestedRef.current = true
      const presentation = sheetRef.current?.present(0, !reduceMotion)
      if (!presentation) return
      presentationPendingRef.current = true
      return presentation.finally(() => { presentationPendingRef.current = false })
    }).catch(() => {
      // WHY: A rejected presentation leaves no native sheet to keep mounted. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/src/TrueSheet.tsx#L473-L518
      handleDidDismiss()
    })
    return () => { active = false }
  }, [handleDidDismiss, canPresent])

  const requestClose = useCallback((exitAction?: () => void, onRejected?: () => void) => {
    if (closeCompletedRef.current) return
    dismissFocusedInput()
    exitActionRef.current = exitAction ?? null
    if (waitsForActionsRef.current && !presentationRequestedRef.current) {
      handleDidDismiss()
      return
    }
    const presentationWasPending = presentationPendingRef.current
    // WHY: Cancelling a lazy presentation resolves dismiss() without onDidDismiss; both completions share one latch. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/src/TrueSheet.tsx#L524-L558
    void sheetRef.current?.dismiss(!reducedMotion).then(() => {
      if (presentationWasPending) handleDidDismiss()
    }, () => {
      // WHY: A rejected dismissal leaves the native sheet visible. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/src/TrueSheet.tsx#L554-L558
      exitActionRef.current = null
      onRejected?.()
    })
  }, [reducedMotion, handleDidDismiss])

  const handle = useMemo<SheetHandle>(() => ({ requestClose, isDismissed: () => closeCompletedRef.current }), [requestClose])

  useImperativeHandle(ref, () => handle, [handle])

  const handleDismissAttempt = useCallback(() => {
    if (onBackPress) onBackPress()
    else onAttemptDismiss?.()
  }, [onAttemptDismiss, onBackPress])

  const head = useSceneAnchor('sheet')
  const closeButton = closable && (onClose || onAttemptDismiss) ? (
    <Pressable
      static
      onPressIn={closePress.onPressIn}
      onPressOut={closePress.onPressOut}
      accessibilityLabel={t('common.close')}
      accessibilityRole="button"
      onPress={() => {
        if (onClose) requestClose()
        else onAttemptDismiss?.()
      }}
      style={styles.close}
    >
      <PressScale pressed={closePress.pressed} disabled={false}><X color={tokens.fg3} size={24} strokeWidth={2} /></PressScale>
    </Pressable>
  ) : null
  const header = renderSheetHeader({ title, titleMode, accessibleTitle, headerAccessory, onClose, onAttemptDismiss,
    styles, titleClamped, titleExpanded, titleFocused, onTitleFocusChange, onClampedChange, t, closeButton, onToggleTitle: toggleTitle, head,
    onLayout: (event) => setHeaderHeight(event.nativeEvent.layout.height) })
  const expandedTitle = title && titleExpanded && titleMode === 'typed' ? <View style={styles.fullTitle}><PersonalText expanded selectable role="body" size="md">{title}</PersonalText></View> : null

  const showSheetError = topOverlayId === sheetId && modalError !== undefined
  const footer = renderSheetFooter(actions, showSheetError, sheetId, styles, setFooterHeight, footerProbe)
  const { extraFooterSpace, startFooterResync, onFooterSpaceHeight } = useFooterResync(Boolean(actions), footerHeight, setFooterSpaceHeight)
  const handleFooterSpaceLayout = footerSpaceLayoutHandler(onFooterSpaceHeight, footerProbe)
  // WHY: Native padding owns the footer inset, so the measured child height needs no inset subtraction. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/common/cpp/react/renderer/components/TrueSheetSpec/TrueSheetFooterViewShadowNode.cpp#L36-L56
  const reservedFooterHeight = footer ? footerHeight + extraFooterSpace : 0
  const maxBodyHeight = Math.max(0, height * MAX_HEIGHT_RATIO - SCROLL_EDGE_PEEK - headerHeight - bottomInset)
  const maxScrollHeight = Math.max(0, maxBodyHeight - reservedFooterHeight)
  const { recordPresentedTop, screenShift, virtualizedBodyRef } = useSheetScreenShift(bodyRef, headerHeight)
  const sceneMoved = useSceneMoved()
  const followSheet = (event: { nativeEvent: { position: number } }) => {
    recordPresentedTop(event)
    const sheetWidth = Math.min(width, SHELL_CONTENT_MAX_WIDTH)
    const top = event.nativeEvent.position
    edge.current = { left: (width - sheetWidth) / 2, top, width: sheetWidth, height: Math.max(0, height - top) }
    sceneMoved?.()
  }
  const room = <SheetRoom scene={scene} />
  const body = virtualizedBody ? (
    <View ref={virtualizedBodyRef} testID="sheet-virtualized-body" style={[bodyStyle, virtualizedBodyStyle(maxBodyHeight, Boolean(footer))]}>
      {expandedTitle}
      {room}
      {children}
      <View testID="sheet-footer-space" onLayout={handleFooterSpaceLayout} style={{ height: reservedFooterHeight }} />
    </View>
  ) : (
    <>
      <KeyboardAwareSheetScrollView
        ref={bodyRef}
        onScroll={handleBodyScroll}
        testID="sheet-body-scroll"
        style={{ maxHeight: maxScrollHeight }}
        contentContainerStyle={[bodyStyle, boundedBody ? { maxHeight: maxScrollHeight } : null]}
        // WHY: The native footer adds safe-area padding outside the measured child, so focus clearance reserves both heights. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/src/TrueSheet.tsx#L706-L720
        keyboardVerticalOffset={footer ? footerHeight + bottomInset : undefined}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {expandedTitle}
        {room}
        {children}
      </KeyboardAwareSheetScrollView>
      <View testID="sheet-footer-space" onLayout={handleFooterSpaceLayout} style={{ height: reservedFooterHeight }} />
    </>
  )

  return (
    <OrbitOverlayLayer>
    <SceneLayerContext.Provider value="over"><SceneSlot scene={scene ?? undefined} /></SceneLayerContext.Provider>
    <TrueSheet
      ref={sheetRef}
      lazy={!actions}
      onMount={actions ? () => setIsMounted(true) : undefined}
      backgroundStyle={{ backgroundColor: tokens.bg }}
      cornerRadius={DESK_RADIUS}
      // WHY: The last detent sets the expanded height, so a second stop would let short content expand into blank space. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/android/src/main/java/com/lodev09/truesheet/TrueSheetViewController.kt#L1095-L1114
      detents={['auto']}
      dimmed={TRUE_SHEET_DIMMED}
      dismissible={onClose != null && onBackPress == null}
      footer={footer}
      footerOptions={{ position: 'absolute' }}
      footerStyle={styles.footer}
      grabber={false}
      header={header}
      maxContentHeight={height * MAX_HEIGHT_RATIO - SCROLL_EDGE_PEEK}
      maxContentWidth={SHELL_CONTENT_MAX_WIDTH}
      placement="center"
      insetAdjustment="automatic"
      onDismissAttempt={handleDismissAttempt}
      onDidDismiss={handleDidDismiss}
      onPositionChange={followSheet}
      onDetentChange={followSheet}
      onDidPresent={(event) => {
        startFooterResync()
        followSheet(event)
        onDidPresent?.(event)
        const target = initialFocus?.current
        if (!target) return
        // WHY: view focus on the control falls to the first field of the page, the composer, when the sheet closes, and the composer opens the chat. https://developer.android.com/reference/android/view/View#clearFocus()
        AccessibilityInfo.sendAccessibilityEvent(target, 'focus')
      }}
    >
      {Platform.OS === 'android' ? <KeyboardAwareScreenShiftProvider value={screenShift}>{body}</KeyboardAwareScreenShiftProvider> : body}
    </TrueSheet>
    </OrbitOverlayLayer>
  )
}

// WHY: Android drops a content size change that lands while present() runs (updateSheetIfNeeded returns until isPresented), so a busy phone can keep a sheet sized without its footer space. One pixel more space after the sheet presents makes the native sheet measure its content again, and the layout of that pixel takes it back. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/android/src/main/java/com/lodev09/truesheet/TrueSheetView.kt#L589-L600
function useFooterResync(hasActions: boolean, footerHeight: number, setFooterSpaceHeight: (height: number) => void) {
  const [resyncing, setResyncing] = useState(false)
  const startFooterResync = useCallback(() => {
    if (hasActions) setResyncing(true)
  }, [hasActions])
  const onFooterSpaceHeight = useCallback((height: number) => {
    setFooterSpaceHeight(height)
    if (height >= footerHeight + FOOTER_RESYNC_PX - PIXEL_ROUNDING_TOLERANCE / 2) setResyncing(false)
  }, [footerHeight, setFooterSpaceHeight])
  return { extraFooterSpace: resyncing ? FOOTER_RESYNC_PX : 0, startFooterResync, onFooterSpaceHeight }
}

// WHY: TrueSheet puts only the container size into the Fabric state, so a measured sheet field is off by the sheet's top on Android. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/android/src/main/java/com/lodev09/truesheet/TrueSheetStateUpdater.kt#L23-L35
function useSheetScreenShift(scrollBodyRef: RefObject<ScrollView | null>, headerHeight: number) {
  const presentedTopRef = useRef<number | null>(null)
  const virtualizedBodyRef = useRef<View>(null)
  const recordPresentedTop = useCallback((event: { nativeEvent: { position: number } }) => {
    presentedTopRef.current = event.nativeEvent.position
  }, [])
  const screenShift = useCallback(() => {
    const presentedTop = presentedTopRef.current
    const body = virtualizedBodyRef.current ?? scrollBodyRef.current?.getNativeScrollRef()
    const measured = { shift: null as number | null }
    if (presentedTop !== null) body?.measureInWindow((_x, bodyTop) => { measured.shift = presentedTop + headerHeight - bodyTop })
    return measured.shift
  }, [headerHeight, scrollBodyRef])
  return { recordPresentedTop, screenShift, virtualizedBodyRef }
}

type Tokens = ReturnType<typeof createTokensV2>

function headerStyle(styles: ReturnType<typeof createStyles>, closeButton: ReactNode) {
  return closeButton ? [styles.header, styles.headerWithClose] : styles.header
}

function renderSheetHeader({ title, titleMode, accessibleTitle, headerAccessory, onClose, onAttemptDismiss,
  styles, titleClamped, titleExpanded, titleFocused, onTitleFocusChange, onClampedChange, t, closeButton, onToggleTitle, onLayout, head,
}: Pick<SheetProps, 'title' | 'titleMode' | 'accessibleTitle' | 'headerAccessory' | 'onClose' | 'onAttemptDismiss'> & {
  styles: ReturnType<typeof createStyles>
  titleExpanded: boolean
  titleClamped: boolean
  titleFocused: boolean
  onTitleFocusChange: (focused: boolean) => void
  onClampedChange: (clamped: boolean) => void
  t: ReturnType<typeof useTranslation>['t']
  closeButton: ReactNode
  onToggleTitle: () => void
  head: (node: View | null) => void
  onLayout: NonNullable<import('react-native').ViewProps['onLayout']>
}) {
  // WHY: TrueSheet gives the header the container height, and the default Yoga errata lets a flexGrow child (the MotionPressable face) fill it. Strict layout sizes the header by content. https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/ReactCommon/yoga/yoga/algorithm/CalculateLayout.cpp#L2031-L2046
  return title || accessibleTitle || headerAccessory || onClose || onAttemptDismiss ? (
    <LayoutConformance mode="strict">
    <View ref={head} collapsable={false} style={headerStyle(styles, closeButton)} accessibilityLabel={accessibleTitle} onLayout={onLayout}>
      {title ? titleMode === 'typed' ? (
        <View style={styles.titleSlot}>{titleClamped ? <Pressable focusInset accessibilityLabel={title} accessibilityRole="button"
          accessibilityHint={t(titleExpanded ? 'common.collapse' : 'common.expand')}
          accessibilityState={{ expanded: titleExpanded }}
          onPress={onToggleTitle}
          onFocus={() => onTitleFocusChange(true)} onBlur={() => onTitleFocusChange(false)}
          style={({ pressed }) => [styles.titleButton, pressed || titleFocused ? styles.titlePressed : null]}>
          <PersonalText onClampedChange={onClampedChange} size="xl" weight={500} tone="fg1">{title}</PersonalText>
        </Pressable> : <View style={styles.titleText}>
          <PersonalText accessibilityRole="header" onClampedChange={onClampedChange} size="xl" weight={500} tone="fg1">{title}</PersonalText>
        </View>}</View>
      ) : <Text accessibilityRole="header" accessibilityLabel={accessibleTitle} style={styles.title}>{title}</Text> : (
        <View accessible={Boolean(accessibleTitle)} accessibilityLabel={accessibleTitle} style={styles.titleSpacer} />
      )}
      {headerAccessory}
      {closeButton}
    </View>
    </LayoutConformance>
  ) : undefined
}

function renderSheetFooter(
  actions: ReactNode,
  showSheetError: boolean,
  sheetId: string,
  styles: ReturnType<typeof createStyles>,
  setFooterHeight: (height: number) => void,
  footerProbe: SheetFooterProbe | undefined,
) {
  if (!actions && !showSheetError) return undefined
  const handleFooterLayout = (event: LayoutChangeEvent) => {
    setFooterHeight(event.nativeEvent.layout.height)
    footerProbe?.onFooterLayout(event.nativeEvent.layout.height)
  }
  return (
    <View ref={footerProbe?.footerRef} testID="sheet-footer" style={styles.footer} onLayout={handleFooterLayout}>
      {showSheetError ? <View style={styles.notice}><AppToast placement="sheet" sheetId={sheetId} /></View> : null}
      {actions ? <View style={styles.actions}><ActionRow>{actions}</ActionRow></View> : null}
    </View>
  )
}

function footerSpaceLayoutHandler(
  setFooterSpaceHeight: (height: number) => void,
  footerProbe: SheetFooterProbe | undefined,
) {
  return (event: LayoutChangeEvent) => {
    setFooterSpaceHeight(event.nativeEvent.layout.height)
    footerProbe?.onFooterSpaceLayout(event.nativeEvent.layout.height)
  }
}

function virtualizedBodyStyle(maxHeight: number, hasFooter: boolean) {
  return [{ maxHeight }, hasFooter ? { paddingBottom: SPACING.s0 } : null]
}

function createStyles(tokens: Tokens, left: number, right: number) {
  return StyleSheet.create({
    header: { alignItems: 'flex-start', flexDirection: 'row', gap: 8, paddingLeft: left, paddingRight: right, paddingTop: SIZES.sheet.top, paddingBottom: SPACING.s8 },
    headerWithClose: { minHeight: 56 },
    title: { ...kitType.sheetTitle, color: tokens.title, flex: 1, paddingVertical: SPACING.s8 },
    titleSlot: { flex: 1, minWidth: 0, minHeight: 48, marginLeft: -SPACING.s8, justifyContent: 'center', alignItems: 'flex-start' },
    titleText: { maxWidth: '100%', paddingHorizontal: SPACING.s8, paddingVertical: SPACING.s8 },
    titleButton: { maxWidth: '100%', minWidth: 0, minHeight: 48, justifyContent: 'center', paddingHorizontal: SPACING.s8, paddingVertical: SPACING.s8, borderRadius: 12, overflow: 'hidden' },
    titlePressed: { backgroundColor: tokens.bgHover, borderRadius: 12, overflow: 'hidden' },
    fullTitle: { paddingBottom: SPACING.s16 },
    titleSpacer: { flex: 1 },
    close: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44, marginRight: SIZES.sheet.close },
    body: { paddingTop: PADDING.sheetTop, paddingBottom: PADDING.sheetBottom },
    actions: { flexDirection: 'row', paddingLeft: left, paddingRight: right, paddingTop: PADDING.sheetFooterTop, paddingBottom: PADDING.sheetBottom },
    footer: { backgroundColor: tokens.bg },
    notice: { paddingLeft: left, paddingRight: right, paddingVertical: SPACING.s16 },
  })
}

function useSheetTitleDisclosure(title: string | undefined) {
  const [disclosure, setDisclosure] = useState({ title, clamped: false, expanded: false, focused: false })
  if (disclosure.title !== title) setDisclosure({ title, clamped: false, expanded: false, focused: false })
  const titleClamped = disclosure.title === title && disclosure.clamped
  const titleExpanded = titleClamped && disclosure.expanded
  const onClampedChange = useCallback((clamped: boolean) => {
    setDisclosure((current) => current.clamped === clamped ? current : { ...current, clamped, expanded: clamped && current.expanded, focused: clamped && current.focused })
  }, [])
  const onTitleFocusChange = useCallback((focused: boolean) => setDisclosure((current) => ({ ...current, focused })), [])
  const bodyRef = useRef<ScrollView>(null)
  const currentScroll = useRef(0)
  const previousScroll = useRef<number | null>(null)
  useEffect(() => {
    if (previousScroll.current !== null) {
      bodyRef.current?.scrollTo({ y: titleExpanded ? 0 : previousScroll.current, animated: false })
    }
  }, [titleExpanded])
  function toggleTitle() {
    if (!titleExpanded) previousScroll.current = currentScroll.current
    setDisclosure((current) => ({ ...current, expanded: !current.expanded }))
  }
  function handleBodyScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    currentScroll.current = event.nativeEvent.contentOffset.y
  }
  return { titleClamped, titleExpanded, titleFocused: titleClamped && disclosure.focused, onTitleFocusChange, onClampedChange, bodyRef, handleBodyScroll, toggleTitle }
}
