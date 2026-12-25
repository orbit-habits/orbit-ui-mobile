import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import {
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  findNodeHandle,
  useWindowDimensions,
  type KeyboardEvent,
  type FlatListProps,
  type KeyboardAvoidingViewProps,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { usePrefersReducedMotion } from '@/lib/motion'
interface KeyboardAwareViewProps {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  keyboardVerticalOffset?: number
  behavior?: Exclude<KeyboardAvoidingViewProps['behavior'], undefined>
  avoidKeyboard?: boolean
}

interface KeyboardAwareScrollViewProps extends ComponentProps<typeof ScrollView> {
  ref?: Ref<ScrollView>
  children: ReactNode
  containerStyle?: StyleProp<ViewStyle>
  keyboardVerticalOffset?: number
  revealMargin?: number
  behavior?: Exclude<KeyboardAvoidingViewProps['behavior'], undefined>
  avoidKeyboard?: boolean
}

interface KeyboardAwareSheetScrollViewProps
  extends ComponentProps<typeof ScrollView> {
  ref?: Ref<ScrollView>
  children: ReactNode
  keyboardVerticalOffset?: number
  revealMargin?: number
}

interface KeyboardAwareFlatListProps<ItemT> extends FlatListProps<ItemT> {
  keyboardVerticalOffset?: number
}

type KeyboardAwareScrollable = {
  measureInWindow?: MeasurableInWindow['measureInWindow']
  getNativeScrollRef?: () => MeasurableInWindow | null | undefined
  getScrollResponder?: () => {
    scrollResponderScrollNativeHandleToKeyboard?: (
      nodeHandle: number,
      additionalOffset?: number,
      preventNegativeScrollOffset?: boolean,
    ) => void
  } | null
  scrollResponderScrollNativeHandleToKeyboard?: (
    nodeHandle: number,
    additionalOffset?: number,
    preventNegativeScrollOffset?: boolean,
  ) => void
  scrollTo?: (
    y?: number | { x?: number; y?: number; animated?: boolean },
    x?: number,
    animated?: boolean,
  ) => void
  scrollToOffset?: (params: { animated?: boolean | null; offset: number }) => void
}

type KeyboardAwareInputTarget = Parameters<typeof findNodeHandle>[0]

type MeasurableInWindow = {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void
}

interface KeyboardAwareKeyboardFrame {
  top: number
  visibleTop?: number
}

interface KeyboardAwareContextValue {
  revealInput: (input: KeyboardAwareInputTarget, action?: MeasurableInWindow | null) => void
  handleScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
  refresh: () => void
  clearInput: (input: KeyboardAwareInputTarget) => void
  keyboardSpace: number
  recordScroll: (offset: number) => void
  yieldRevealMargin: () => () => void
  yieldEnclosingRevealMargin: (() => () => void) | null
}

const KeyboardAwareContext = createContext<KeyboardAwareContextValue | null>(null)

type KeyboardAwareScreenShift = () => number | null
const KeyboardAwareScreenShiftContext = createContext<KeyboardAwareScreenShift | null>(null)
export const KeyboardAwareScreenShiftProvider = KeyboardAwareScreenShiftContext.Provider

const REVEAL_MARGIN = 24

function resolveKeyboardBehavior(
  behavior?: KeyboardAvoidingViewProps['behavior'],
): KeyboardAvoidingViewProps['behavior'] {
  if (behavior) return behavior
  return Platform.OS === 'ios' ? 'padding' : 'height'
}

function scrollFocusedInputIntoView(
  scrollable: KeyboardAwareScrollable | null,
  input: KeyboardAwareInputTarget,
  action: MeasurableInWindow | null,
  keyboardFrame: KeyboardAwareKeyboardFrame | null,
  currentScrollY: number,
  additionalOffset: number,
  animated: boolean,
) {
  if (!scrollable || !input || !keyboardFrame) {
    return
  }

  const nodeHandle =
    typeof input === 'number' ? input : findNodeHandle(input)

  if (!nodeHandle) {
    return
  }

  const measurableInput =
    typeof input !== 'number' && 'measureInWindow' in input
      ? (input as MeasurableInWindow)
      : null

  if (!measurableInput) {
    return
  }

  const reveal = (y: number, height: number, margin: number) => {
    const desiredBottom = keyboardFrame.top - margin
    const desiredTop = (keyboardFrame.visibleTop ?? 0) + margin
    const delta = y < desiredTop || height > desiredBottom - desiredTop
      ? y - desiredTop
      : Math.max(0, y + height - desiredBottom)
    if (!delta) return
    const nextScrollY = Math.max(0, currentScrollY + delta)

    if (typeof scrollable.scrollToOffset === 'function') {
      scrollable.scrollToOffset({ offset: nextScrollY, animated })
      return
    }

    if (typeof scrollable.scrollTo === 'function') {
      scrollable.scrollTo({ y: nextScrollY, animated })
      return
    }

    if (
      typeof scrollable.scrollResponderScrollNativeHandleToKeyboard === 'function'
    ) {
      scrollable.scrollResponderScrollNativeHandleToKeyboard(
        nodeHandle,
        additionalOffset,
        true,
      )
      return
    }

    const responder =
      typeof scrollable.getScrollResponder === 'function'
        ? scrollable.getScrollResponder()
        : null

    responder?.scrollResponderScrollNativeHandleToKeyboard?.(
      nodeHandle,
      additionalOffset,
      true,
    )
  }

  measurableInput.measureInWindow((_x, y, _width, height) => {
    if (!action) return reveal(y, height, additionalOffset)
    action.measureInWindow((_actionX, actionY, _actionWidth, actionHeight) => {
      const together = actionY + actionHeight - y
      const spare = keyboardFrame.top - (keyboardFrame.visibleTop ?? 0) - together
      if (together < height || spare < 0) return reveal(y, height, additionalOffset)
      reveal(y, together, Math.min(additionalOffset, spare / 2))
    })
  })
}

function useKeyboardAwareContextValue(
  scrollableRef: RefObject<KeyboardAwareScrollable | null>,
  keyboardVerticalOffset: number,
  revealMargin = REVEAL_MARGIN,
) {
  const focusedInputRef = useRef<KeyboardAwareInputTarget>(null)
  const focusedActionRef = useRef<MeasurableInWindow | null>(null)
  const focusFrameRef = useRef<number | null>(null)
  const keyboardFrameRef = useRef<KeyboardAwareKeyboardFrame | null>(null)
  const scrollOffsetYRef = useRef(0)
  const [keyboardSpace, setKeyboardSpace] = useState(0)
  const screenShift = useContext(KeyboardAwareScreenShiftContext)
  const yieldEnclosingRevealMargin = useContext(KeyboardAwareContext)?.yieldRevealMargin ?? null
  const marginYieldsRef = useRef(0)
  const prefersReducedMotion = usePrefersReducedMotion()
  const prefersReducedMotionRef = useRef(prefersReducedMotion)
  useEffect(() => {
    prefersReducedMotionRef.current = prefersReducedMotion
  }, [prefersReducedMotion])

  const refresh = useCallback(() => {
    const scrollable = scrollableRef.current
    const frame = keyboardFrameRef.current
    if (!scrollable || !frame) return
    const viewport = scrollable.getNativeScrollRef?.() ?? scrollable
    viewport.measureInWindow?.((_x, y, _width, viewportHeight) => {
      const visibleBottom = Math.min(
        y + viewportHeight,
        frame.top - (screenShift?.() ?? 0) - keyboardVerticalOffset,
      )
      const revealSpace = marginYieldsRef.current > 0 ? 0 : revealMargin
      setKeyboardSpace(Math.max(0, y + viewportHeight - visibleBottom) + revealSpace)
      scrollFocusedInputIntoView(
        scrollable,
        focusedInputRef.current,
        focusedActionRef.current,
        { top: visibleBottom, visibleTop: y },
        scrollOffsetYRef.current,
        revealMargin,
        !prefersReducedMotionRef.current,
      )
    })
  }, [keyboardVerticalOffset, revealMargin, screenShift, scrollableRef])
  const refreshNextFrame = useCallback(() => {
    if (!keyboardFrameRef.current) return
    if (focusFrameRef.current !== null) cancelAnimationFrame(focusFrameRef.current)
    focusFrameRef.current = requestAnimationFrame(() => {
      focusFrameRef.current = null
      refresh()
    })
  }, [refresh])
  const revealInput = useCallback((input: KeyboardAwareInputTarget, action: MeasurableInWindow | null = null) => {
    focusedInputRef.current = input
    focusedActionRef.current = action
    refreshNextFrame()
  }, [refreshNextFrame])
  const clearInput = useCallback((input: KeyboardAwareInputTarget) => {
    if (focusedInputRef.current !== input) return
    focusedInputRef.current = null
    focusedActionRef.current = null
  }, [])
  const yieldRevealMargin = useCallback(() => {
    marginYieldsRef.current += 1
    const releaseEnclosing = yieldEnclosingRevealMargin?.()
    refreshNextFrame()
    return () => {
      marginYieldsRef.current -= 1
      releaseEnclosing?.()
      refreshNextFrame()
    }
  }, [yieldEnclosingRevealMargin, refreshNextFrame])
  const recordScroll = useCallback((offset: number) => {
    scrollOffsetYRef.current = offset
  }, [])
  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    recordScroll(event.nativeEvent.contentOffset.y)
  }, [recordScroll])

  useEffect(() => () => {
    if (focusFrameRef.current !== null) cancelAnimationFrame(focusFrameRef.current)
  }, [refresh])
  useKeyboardFrameListener(keyboardFrameRef, refresh, setKeyboardSpace)

  return useMemo(
    () => ({ revealInput, clearInput, handleScroll, recordScroll, refresh, keyboardSpace, yieldRevealMargin, yieldEnclosingRevealMargin }),
    [revealInput, clearInput, handleScroll, recordScroll, refresh, keyboardSpace, yieldRevealMargin, yieldEnclosingRevealMargin],
  )
}

function useKeyboardFrameListener(
  keyboardFrameRef: RefObject<KeyboardAwareKeyboardFrame | null>,
  refresh: () => void,
  setKeyboardSpace: (space: number) => void,
) {
  const { width, height } = useWindowDimensions()
  useEffect(() => {
    let frame: number | null = null
    const scheduleRefresh = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = null
        refresh()
      })
    }
    const show = (event: KeyboardEvent) => {
      keyboardFrameRef.current = { top: event.endCoordinates.screenY }
      scheduleRefresh()
    }
    const hide = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      keyboardFrameRef.current = null
      setKeyboardSpace(0)
    }
    // WHY: iOS posts the frame change that ends a hide after the will-hide notification, so only a shown keyboard may record a frame. https://developer.apple.com/documentation/uikit/uiresponder/keyboarddidchangeframenotification
    const changeFrame = (event: KeyboardEvent) => {
      if (keyboardFrameRef.current) show(event)
    }
    const metrics = Keyboard.metrics()
    if (metrics) {
      keyboardFrameRef.current = { top: metrics.screenY }
      scheduleRefresh()
    }
    const showSubscription = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', show,
    )
    const hideSubscription = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', hide,
    )
    const frameSubscription = Keyboard.addListener('keyboardDidChangeFrame', changeFrame)
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      showSubscription.remove()
      hideSubscription.remove()
      frameSubscription.remove()
    }
  }, [keyboardFrameRef, refresh, setKeyboardSpace, width, height])
}

function keyboardContentStyle(style: StyleProp<ViewStyle>, keyboardSpace: number) {
  if (!keyboardSpace) return style
  const padding = StyleSheet.flatten([style])
  const bottomPadding = (padding.paddingBottom ?? padding.paddingVertical ?? padding.padding ?? 0) as number
  return [style, { paddingBottom: bottomPadding + keyboardSpace }]
}

export function useKeyboardAwareInputReveal() {
  return useContext(KeyboardAwareContext)
}

type KeyboardScrollHostBindings = Pick<ComponentProps<typeof ScrollView>, 'contentContainerStyle' | 'onLayout' | 'onContentSizeChange'> & {
  onScrollOffsetChange: (offset: number) => void
}

export function KeyboardAwareScrollHost({ scrollRef, contentContainerStyle, children }: Readonly<{
  scrollRef: RefObject<Pick<FlatList<never>, 'scrollToOffset'> | null>
  contentContainerStyle?: StyleProp<ViewStyle>
  children: (bindings: KeyboardScrollHostBindings) => ReactNode
}>) {
  const context = useKeyboardAwareContextValue(scrollRef, 0)
  return (
    <KeyboardAwareContext.Provider value={context}>
      {children({
        contentContainerStyle: keyboardContentStyle(contentContainerStyle, context.keyboardSpace),
        onLayout: context.refresh,
        onContentSizeChange: context.refresh,
        onScrollOffsetChange: context.recordScroll,
      })}
    </KeyboardAwareContext.Provider>
  )
}

const KeyboardAvoidedContext = createContext(false)

/** True when a parent already keeps this part above the keyboard. */
export function useKeyboardAvoided() {
  return useContext(KeyboardAvoidedContext)
}

// WHY: the view of React Native learns the keyboard only from its events, so a page that opens while the keyboard is open got no room. https://github.com/facebook/react-native/blob/main/packages/react-native/Libraries/Components/Keyboard/KeyboardAvoidingView.js
function useKeyboardOpenBefore() {
  const { height } = useWindowDimensions()
  const [before] = useState(() => {
    const metrics = Keyboard.metrics()
    return metrics ? Math.max(0, height - metrics.screenY) : 0
  })
  const [space, setSpace] = useState(before)
  useEffect(() => {
    if (before === 0) return
    const clear = () => setSpace(0)
    const watches = [Keyboard.addListener('keyboardDidShow', clear), Keyboard.addListener('keyboardDidHide', clear)]
    return () => { for (const watch of watches) watch.remove() }
  }, [before])
  return { wasOpen: before > 0, space }
}

export function KeyboardAwareView({
  children,
  style,
  keyboardVerticalOffset = 0,
  behavior,
  avoidKeyboard = true,
}: Readonly<KeyboardAwareViewProps>) {
  const avoided = useKeyboardAvoided()
  const { wasOpen, space } = useKeyboardOpenBefore()
  return (
    <KeyboardAvoidingView
      style={style}
      behavior={avoidKeyboard ? resolveKeyboardBehavior(behavior) : undefined}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <KeyboardAvoidedContext.Provider value={avoided || avoidKeyboard}>
        {wasOpen ? <View testID="keyboard-open-before" style={{ flex: 1, paddingBottom: avoidKeyboard ? space : 0 }}>{children}</View> : children}
      </KeyboardAvoidedContext.Provider>
    </KeyboardAvoidingView>
  )
}

export function KeyboardAwareScrollView({
  children,
  ref,
  containerStyle,
  keyboardVerticalOffset = 0,
  revealMargin = REVEAL_MARGIN,
  behavior,
  avoidKeyboard = true,
  keyboardShouldPersistTaps = 'always',
  contentInsetAdjustmentBehavior = 'automatic',
  ...props
}: Readonly<KeyboardAwareScrollViewProps>) {
  const scrollRef = useRef<ScrollView>(null)
  const keyboardAwareContext = useKeyboardAwareContextValue(
    scrollRef,
    keyboardVerticalOffset,
    revealMargin,
  )
  const assignRef = useCallback((node: ScrollView | null) => {
    scrollRef.current = node
    if (typeof ref === 'function') {
      ref(node)
    } else if (ref) {
      ref.current = node
    }
  }, [ref])
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      keyboardAwareContext.handleScroll(event)
      props.onScroll?.(event)
    },
    [keyboardAwareContext, props],
  )

  const scrollContent = (
    <ScrollView
      {...props}
      ref={assignRef}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      contentInsetAdjustmentBehavior={contentInsetAdjustmentBehavior}
      onScroll={handleScroll}
      scrollEventThrottle={props.scrollEventThrottle ?? 16}
      contentContainerStyle={keyboardContentStyle(props.contentContainerStyle, keyboardAwareContext.keyboardSpace)}
      onLayout={(event) => {
        keyboardAwareContext.refresh()
        props.onLayout?.(event)
      }}
      onContentSizeChange={(width, height) => {
        keyboardAwareContext.refresh()
        props.onContentSizeChange?.(width, height)
      }}
    >
      {children}
    </ScrollView>
  )

  return (
    <KeyboardAwareContext.Provider value={keyboardAwareContext}>
      {avoidKeyboard ? (
        <KeyboardAwareView
          style={[styles.container, containerStyle]}
          keyboardVerticalOffset={keyboardVerticalOffset}
          behavior={behavior}
        >
          {scrollContent}
        </KeyboardAwareView>
      ) : (
        <View style={[styles.container, containerStyle]}>{scrollContent}</View>
      )}
    </KeyboardAwareContext.Provider>
  )
}

export function KeyboardAwareSheetScrollView({
  children,
  ref,
  keyboardVerticalOffset = 0,
  revealMargin = REVEAL_MARGIN,
  keyboardShouldPersistTaps = 'always',
  ...props
}: Readonly<KeyboardAwareSheetScrollViewProps>) {
  const scrollRef = useRef<ScrollView>(null)
  const keyboardAwareContext = useKeyboardAwareContextValue(
    scrollRef,
    keyboardVerticalOffset,
    revealMargin,
  )
  const assignRef = useCallback((node: ScrollView | null) => {
    scrollRef.current = node
    if (typeof ref === 'function') {
      ref(node)
    } else if (ref) {
      ref.current = node
    }
  }, [ref])
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      keyboardAwareContext.handleScroll(event)
      props.onScroll?.(event)
    },
    [keyboardAwareContext, props],
  )
  return (
    <KeyboardAwareContext.Provider value={keyboardAwareContext}>
      <ScrollView
        {...props}
        ref={assignRef}
        style={props.style}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        nestedScrollEnabled
        onScroll={handleScroll}
        scrollEventThrottle={props.scrollEventThrottle ?? 16}
        contentContainerStyle={keyboardContentStyle(props.contentContainerStyle, keyboardAwareContext.keyboardSpace)}
        onLayout={(event) => {
          keyboardAwareContext.refresh()
          props.onLayout?.(event)
        }}
        onContentSizeChange={(width, height) => {
          keyboardAwareContext.refresh()
          props.onContentSizeChange?.(width, height)
        }}
      >
        {children}
      </ScrollView>
    </KeyboardAwareContext.Provider>
  )
}

function KeyboardAwareFlatListInner<ItemT>(
  {
    keyboardVerticalOffset = 0,
    keyboardShouldPersistTaps = 'handled',
    ...props
  }: Readonly<KeyboardAwareFlatListProps<ItemT>>,
  ref: Ref<FlatList<ItemT>>,
) {
  const listRef = useRef<FlatList<ItemT>>(null)
  const keyboardAwareContext = useKeyboardAwareContextValue(
    listRef as RefObject<KeyboardAwareScrollable | null>,
    keyboardVerticalOffset,
  )

  const assignRef = useCallback(
    (node: FlatList<ItemT> | null) => {
      listRef.current = node

      if (typeof ref === 'function') {
        ref(node)
        return
      }

      if (ref) {
        ref.current = node
      }
    },
    [ref],
  )
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      keyboardAwareContext.handleScroll(event)
      props.onScroll?.(event)
    },
    [keyboardAwareContext, props],
  )

  return (
    <KeyboardAwareContext.Provider value={keyboardAwareContext}>
      <FlatList
        {...props}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        ref={assignRef}
        onScroll={handleScroll}
        scrollEventThrottle={props.scrollEventThrottle ?? 16}
        contentContainerStyle={keyboardContentStyle(props.contentContainerStyle, keyboardAwareContext.keyboardSpace)}
        onLayout={(event) => {
          keyboardAwareContext.refresh()
          props.onLayout?.(event)
        }}
        onContentSizeChange={(width, height) => {
          keyboardAwareContext.refresh()
          props.onContentSizeChange?.(width, height)
        }}
      />
    </KeyboardAwareContext.Provider>
  )
}

type KeyboardAwareFlatListComponent = <ItemT>(
  props: KeyboardAwareFlatListProps<ItemT> & {
    ref?: Ref<FlatList<ItemT>>
  },
) => ReactElement | null

export const KeyboardAwareFlatList = forwardRef(
  KeyboardAwareFlatListInner,
) as KeyboardAwareFlatListComponent

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
})
