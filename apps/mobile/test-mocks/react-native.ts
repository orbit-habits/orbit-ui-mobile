import React from 'react'

type HostProps = Readonly<{
  children?: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode)
  onFocus?: (event: { nativeEvent: { target: number } }) => void
  onBlur?: (event: { nativeEvent: { target: number } }) => void
  onPressIn?: () => void
  onPressOut?: () => void
  [key: string]: unknown
}>

type MeasureInWindowCallback = (
  x: number,
  y: number,
  width: number,
  height: number,
) => void
type MeasureInWindowImpl = (callback: MeasureInWindowCallback, props: HostProps, name: string) => void
type ScrollToImpl = (options: {
  x?: number
  y?: number
  animated?: boolean
}) => void
type FocusImpl = (props: HostProps) => void

const DEFAULT_MEASURE_IN_WINDOW: MeasureInWindowImpl = (callback) =>
  callback(0, 0, 32, 32)

let measureInWindowImpl: MeasureInWindowImpl = DEFAULT_MEASURE_IN_WINDOW
// WHY: React Native returns an empty rect for a view with no layout https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/src/private/webapis/dom/nodes/ReadOnlyElement.js
const EMPTY_RECT = { x: 0, y: 0, width: 0, height: 0 }
let boundingClientRect = EMPTY_RECT
let scrollToImpl: ScrollToImpl = () => {}
let focusImpl: FocusImpl = () => {}
let hostRefsNull = false
let nextNativeTag = 1
type NativeHost = {
  name: string
  props: HostProps
  children: unknown
  ancestors: number[]
  focusableInTouchMode: boolean
  selection?: { start: number; end: number }
}
const nativeHosts = new Map<number, NativeHost>()
const HostAncestors = React.createContext<number[]>([])
let focusedNativeTag: number | null = null
const textInputHandles = new Map<number, unknown>()
let touchMode = true
const DEFAULT_WINDOW_DIMENSIONS = { width: 412, height: 892, scale: 1, fontScale: 1 }
let windowDimensions = DEFAULT_WINDOW_DIMENSIONS

export function __setBoundingClientRect(rect: Readonly<typeof EMPTY_RECT>) {
  boundingClientRect = rect
}

export function __setMeasureInWindowImpl(impl: MeasureInWindowImpl) {
  measureInWindowImpl = impl
}

/** Measures a host that another mock renders, such as the react-native-svg `Svg`, through the same test hook. */
export function __measureInWindow(callback: MeasureInWindowCallback, props: HostProps, name: string) {
  measureInWindowImpl(callback, props, name)
}

export function __setHostRefsNull(value: boolean) {
  hostRefsNull = value
}

export function __setScrollToImpl(impl: ScrollToImpl) {
  scrollToImpl = impl
}

export function __setFocusImpl(impl: FocusImpl) {
  focusImpl = impl
}

export function __setTouchMode(value: boolean) {
  touchMode = value
}

export function __getFocusedNativeTag() {
  return focusedNativeTag
}

/** The host name, the latest props and the latest children of the node that a native tag from `findNodeHandle` names. */
export function __getNativeHost(nativeTag: number) {
  const host = nativeHosts.get(nativeTag)
  return host ? { name: host.name, props: host.props, children: host.children } : undefined
}

export function __getFocusedInputSelection() {
  return focusedNativeTag === null ? undefined : nativeHosts.get(focusedNativeTag)?.selection
}

function emitNativeFocusEvent(nativeTag: number, event: 'onFocus' | 'onBlur') {
  const host = nativeHosts.get(nativeTag)
  if (!host) return
  for (const tag of [nativeTag, ...[...host.ancestors].reverse()]) {
    const handler = nativeHosts.get(tag)?.props[event]
    handler?.({ nativeEvent: { target: nativeTag } })
  }
}

export function __focusHost(nativeTag: number) {
  const host = nativeHosts.get(nativeTag)
  if (!host) return
  const accessibilityState = host.props.accessibilityState as { disabled?: boolean } | undefined
  const enabled = !accessibilityState?.disabled && host.props.disabled !== true
    && (host.name !== 'TextInput' || host.props.editable !== false)
  const focusable = host.name === 'TextInput' || host.name === 'Pressable' || host.props.focusable === true
    || host.focusableInTouchMode
  if (!enabled || !focusable || (touchMode && !host.focusableInTouchMode)) return
  if (focusedNativeTag === nativeTag) return
  if (focusedNativeTag !== null) emitNativeFocusEvent(focusedNativeTag, 'onBlur')
  focusedNativeTag = nativeTag
  focusImpl(host.props)
  emitNativeFocusEvent(nativeTag, 'onFocus')
}

export function __setWindowDimensions(
  nextDimensions: Readonly<typeof DEFAULT_WINDOW_DIMENSIONS>,
) {
  windowDimensions = nextDimensions
}

let keyboardMetrics: { screenY: number } | undefined
const keyboardListeners = new Map<string, Set<(payload: unknown) => void>>()

export function __resetTestHostConfig() {
  measureInWindowImpl = DEFAULT_MEASURE_IN_WINDOW
  boundingClientRect = EMPTY_RECT
  scrollToImpl = () => {}
  focusImpl = () => {}
  hostRefsNull = false
  nextNativeTag = 1
  nativeHosts.clear()
  focusedNativeTag = null
  touchMode = true
  windowDimensions = DEFAULT_WINDOW_DIMENSIONS
  keyboardListeners.clear()
  keyboardMetrics = undefined
}

// WHY: React Native attaches its own ref to each TextInput, so a field that no caller holds can be the focused input https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/Libraries/Components/TextInput/TextInput.js
const keepHandle = () => {}

function createHostComponent(name: string) {
  const HostComponent = React.forwardRef<unknown, HostProps>(function HostComponent(
    { children, ...props }: HostProps,
    ref,
  ) {
    const [nativeTag] = React.useState(() => nextNativeTag++)
    const [pressed, setPressed] = React.useState(false)
    const tracksPressed = name === 'Pressable' && (typeof children === 'function' || typeof props.style === 'function')
    const ancestors = React.useContext(HostAncestors)
    const childAncestors = React.useMemo(() => [...ancestors, nativeTag], [ancestors, nativeTag])
    React.useLayoutEffect(() => {
      const existing = nativeHosts.get(nativeTag)
      nativeHosts.set(nativeTag, {
        name, props, ancestors, children,
        focusableInTouchMode: existing?.focusableInTouchMode ?? name === 'TextInput',
        selection: existing?.selection,
      })
    })
    React.useLayoutEffect(() => () => {
      nativeHosts.delete(nativeTag)
      textInputHandles.delete(nativeTag)
      if (focusedNativeTag === nativeTag) focusedNativeTag = null
    }, [nativeTag])
    React.useImperativeHandle(hostRefsNull ? null : ref ?? (name === 'TextInput' ? keepHandle : null), () => {
      const handle = {
        __nativeTag: nativeTag,
        measure: (callback?: (...args: number[]) => void) => callback?.(0, 0, 32, 32, 0, 0),
        measureInWindow: (callback?: MeasureInWindowCallback) => {
          if (callback) measureInWindowImpl(callback, props, name)
        },
        getBoundingClientRect: () => boundingClientRect,
        setNativeProps: (updates: HostProps) => {
          const host = nativeHosts.get(nativeTag)
          if (!host) return
          host.props = { ...host.props, ...updates }
          if (updates.hasTVPreferredFocus === true) {
            host.focusableInTouchMode = true
            __focusHost(nativeTag)
          }
        },
        focus: () => __focusHost(nativeTag),
        contains: (other: { __nativeTag: number }) => other.__nativeTag === nativeTag
          || (nativeHosts.get(other.__nativeTag)?.ancestors.includes(nativeTag) ?? false),
        setSelection: (start: number, end: number) => {
          const host = nativeHosts.get(nativeTag)
          if (host) host.selection = { start, end }
        },
        blur: () => {
          if (focusedNativeTag !== nativeTag) return
          emitNativeFocusEvent(nativeTag, 'onBlur')
          focusedNativeTag = null
        },
        scrollTo: scrollToImpl,
        scrollToOffset: ({ offset, animated }: { offset: number; animated?: boolean }) => scrollToImpl({ y: offset, animated }),
        scrollToEnd: () => { __scrollToEndCalls.count += 1 },
      }
      if (name === 'TextInput') textInputHandles.set(nativeTag, handle)
      return name === 'ScrollView' ? { ...handle, getNativeScrollRef: () => handle } : handle
    }, [nativeTag, props])

    return React.createElement(HostAncestors.Provider, { value: childAncestors },
      React.createElement(name, {
        ...props,
        __nativeTag: nativeTag,
        ...(name === 'Pressable' ? {
          onPressIn: () => {
            if (tracksPressed) setPressed(true)
            if (typeof props.onPressIn === 'function') props.onPressIn()
          },
          onPressOut: () => {
            if (tracksPressed) setPressed(false)
            if (typeof props.onPressOut === 'function') props.onPressOut()
          },
        } : {}),
      },
        typeof children === 'function' && name === 'Pressable' ? children({ pressed }) : children as React.ReactNode),
    )
  })

  HostComponent.displayName = name
  return HostComponent
}

const View = createHostComponent('View')
const Text = createHostComponent('Text')
const TouchableOpacity = createHostComponent('TouchableOpacity')
const Pressable = createHostComponent('Pressable')
/** How many times a mocked scroll view was told to scroll to its end. A test reads the change. */
export const __scrollToEndCalls = { count: 0 }

const ScrollView = createHostComponent('ScrollView')
const FlatListHost = createHostComponent('FlatList')

type ListPart = React.ComponentType | React.ReactElement | null | undefined
const listPart = (part: ListPart) => (!part || React.isValidElement(part) ? part : React.createElement(part))

/** The list draws its header, its rows or the empty part, and its footer, as the native list does. Children from a test replace them. */
const FlatList = React.forwardRef<unknown, HostProps>(function FlatList({ children, ...props }, ref) {
  const { data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent } = props as {
    data?: ArrayLike<unknown> | null
    renderItem?: (entry: { item: unknown; index: number }) => React.ReactNode
    keyExtractor?: (item: unknown, index: number) => string
    ListHeaderComponent?: ListPart
    ListEmptyComponent?: ListPart
    ListFooterComponent?: ListPart
  }
  const items = Array.from(data ?? [])
  return React.createElement(FlatListHost, { ...props, ref }, (children as React.ReactNode) ?? React.createElement(React.Fragment, null,
    listPart(ListHeaderComponent),
    items.length === 0 ? listPart(ListEmptyComponent) : items.map((item, index) =>
      React.createElement(React.Fragment, { key: keyExtractor?.(item, index) ?? String(index) }, renderItem?.({ item, index }))),
    listPart(ListFooterComponent)))
})
FlatList.displayName = 'FlatListRows'
const RefreshControl = createHostComponent('RefreshControl')
const TextInput = Object.assign(createHostComponent('TextInput'), {
  State: { currentlyFocusedInput: () => (focusedNativeTag === null ? null : textInputHandles.get(focusedNativeTag) ?? null) },
})
const Switch = createHostComponent('Switch')
const Image = createHostComponent('Image')
const Modal = createHostComponent('Modal')
const AnimatedView = createHostComponent('AnimatedView')
const AnimatedText = createHostComponent('AnimatedText')
const KeyboardAvoidingView = createHostComponent('KeyboardAvoidingView')
const LayoutConformance = createHostComponent('LayoutConformance')

export const Animated = {
  Value: class AnimatedValue {
    constructor(public value: number) {}

    setValue(nextValue: number) {
      this.value = nextValue
    }

    stopAnimation(callback?: (value: number) => void) {
      callback?.(this.value)
    }

    interpolate<T>(config: { outputRange: T[] }) {
      return config.outputRange[0]
    }
  },
  View: AnimatedView,
  Text: AnimatedText,
  multiply: (a: { value: number }, b: { value: number }) => ({
    get value() {
      return a.value * b.value + 0
    },
  }),
  timing: () => ({ start: () => {}, stop: () => {} }),
  spring: () => ({ start: () => {}, stop: () => {} }),
  sequence: (animations: { start?: () => void; stop?: () => void }[]) => ({
    start: () => animations.forEach((animation) => animation.start?.()),
    stop: () => animations.forEach((animation) => animation.stop?.()),
  }),
  parallel: (animations: { start?: () => void; stop?: () => void }[]) => ({
    start: () => animations.forEach((animation) => animation.start?.()),
    stop: () => animations.forEach((animation) => animation.stop?.()),
  }),
  loop: (animation: { start?: () => void; stop?: () => void }) => animation,
  event: () => () => {},
  createAnimatedComponent: <C>(component: C): C => component,
}

export const PanResponder = {
  create: () => ({ panHandlers: {} }),
}

export const Dimensions = {
  get: (_dimension: 'window' | 'screen') => windowDimensions,
  addEventListener: (
    _event: string,
    _listener: (...args: unknown[]) => void,
  ) => ({
    remove: () => {},
  }),
}

/** The theme layer reads the OS scheme; tests pin it so a render never depends on the host. */
export function useColorScheme(): 'light' | 'dark' {
  return 'dark'
}

export function useWindowDimensions() {
  return windowDimensions
}

export const Easing = {
  out: <T>(value: T) => value,
  cubic: 'cubic',
  bezier: () => (value: number) => value,
}

export const AppState = {
  currentState: 'active' as 'active' | 'background' | 'inactive',
  addEventListener: (_event: string, _listener: (status: string) => void) => ({
    remove: () => {},
  }),
}

const backHandlerListeners = new Set<() => boolean>()

export const BackHandler = {
  addEventListener: (_event: string, listener: () => boolean) => {
    backHandlerListeners.add(listener)
    return {
      remove: () => {
        backHandlerListeners.delete(listener)
      },
    }
  },
  exitApp: () => {},
  emitBackPress: (): boolean => {
    for (const listener of [...backHandlerListeners].reverse()) {
      if (listener()) return true
    }
    return false
  },
}

export const AccessibilityInfo = {
  isReduceMotionEnabled: () => Promise.resolve(false),
  isScreenReaderEnabled: () => Promise.resolve(false),
  addEventListener: (_event: string, _listener: (enabled: boolean) => void) => ({
    remove: () => {},
  }),
  announceForAccessibility: (_announcement: string) => {},
  setAccessibilityFocus: (_reactTag: number) => {},
  sendAccessibilityEvent: (_handle: unknown, _eventType: 'focus' | 'click' | 'viewHoverEnter') => {},
}

export const UIManager = {
  measure: (_target: unknown, callback: (x: number, y: number, width: number, height: number, pageX: number, pageY: number) => void) => callback(0, 0, 100, 44, 0, 0),
}

export const Vibration = {
  vibrate: (_duration: number) => {},
}

export const Keyboard = {
  addListener: (event: string, listener: (payload: unknown) => void) => {
    const listeners = keyboardListeners.get(event) ?? new Set<(payload: unknown) => void>()
    listeners.add(listener)
    keyboardListeners.set(event, listeners)
    return {
      remove: () => {
        listeners.delete(listener)
      },
    }
  },
  metrics: (): { screenY: number } | undefined => keyboardMetrics,
  isVisible: (): boolean => keyboardMetrics !== undefined,
  dismiss: () => {},
  scheduleLayoutAnimation: () => {},
}

export function __emitKeyboardEvent(event: string, payload: unknown = { duration: 0, easing: 'keyboard', endCoordinates: { screenX: 0, screenY: windowDimensions.height - 300, width: windowDimensions.width, height: 300 } }) {
  if (event === 'keyboardDidShow' || event === 'keyboardWillShow') keyboardMetrics = (payload as { endCoordinates: { screenY: number } }).endCoordinates
  if (event === 'keyboardDidHide' || event === 'keyboardWillHide') keyboardMetrics = undefined
  for (const listener of keyboardListeners.get(event) ?? []) {
    listener(payload)
  }
}

export function findNodeHandle(input: unknown): number | null {
  if (input === null || input === undefined) return null
  if (typeof input === 'number') return input
  if (typeof input === 'object' && '__nativeTag' in input) {
    const nativeTag = (input as { __nativeTag?: unknown }).__nativeTag
    return typeof nativeTag === 'number' ? nativeTag : null
  }
  return null
}

export const I18nManager = { isRTL: false }

export const Platform = {
  OS: 'android',
  select: <T,>(values: { android?: T; default?: T }) => values.android ?? values.default,
}

export const StyleSheet = {
  get hairlineWidth() {
    const scale = windowDimensions.scale
    return Math.round(0.4 * scale) / scale || 1 / scale
  },
  absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  create: <T extends Record<string, unknown>>(styles: T) => styles,
  flatten: (style: unknown): unknown => {
    if (style === null || typeof style !== 'object') return undefined
    if (!Array.isArray(style)) return style

    return style.reduce<Record<string, unknown>>((flattened, entry) => {
      const computedStyle = StyleSheet.flatten(entry)
      return computedStyle && typeof computedStyle === 'object'
        ? Object.assign(flattened, computedStyle)
        : flattened
    }, {})
  },
}

export const LayoutAnimation = {
  configureNext: () => {},
  Presets: {
    easeInEaseOut: {},
  },
}

export {
  LayoutConformance as experimental_LayoutConformance,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
}

export default {
  experimental_LayoutConformance: LayoutConformance,
  Animated,
  AppState,
  AccessibilityInfo,
  UIManager,
  BackHandler,
  Dimensions,
  Easing,
  FlatList,
  useWindowDimensions,
  findNodeHandle,
  Image,
  I18nManager,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
}
