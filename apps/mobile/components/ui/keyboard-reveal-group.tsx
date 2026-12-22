import { createContext, useContext, useEffect, useRef, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { useKeyboardAwareInputReveal } from './keyboard-aware-scroll-view'

const KeyboardRevealGroupContext = createContext<RefObject<View | null> | null>(null)

/** The main action that belongs to a field, such as the Save of a card. The scroller shows both when they fit above the keyboard, else the field alone. */
export const KeyboardRevealActionContext = createContext<RefObject<View | null> | null>(null)

/**
 * Brings a field, its check and its main action above the keyboard together. The group needs its
 * scroller to reach the keyboard edge, so the scrollers around that scroller reserve no reveal margin.
 */
export function KeyboardRevealGroup({ children, style, testID }: Readonly<{
  children: ReactNode
  style?: StyleProp<ViewStyle>
  testID?: string
}>) {
  const groupRef = useRef<View>(null)
  const keyboardAware = useKeyboardAwareInputReveal()
  const yieldEnclosingRevealMargin = keyboardAware?.yieldEnclosingRevealMargin
  useEffect(() => yieldEnclosingRevealMargin?.(), [yieldEnclosingRevealMargin])
  return (
    <KeyboardRevealGroupContext.Provider value={groupRef}>
      <View ref={groupRef} testID={testID} style={style} onLayout={() => keyboardAware?.refresh()}>{children}</View>
    </KeyboardRevealGroupContext.Provider>
  )
}

/** Keeps a standalone field together with its marks and captions during keyboard reveal without overriding an outer group. */
export function FieldRevealGroup({ children, onLayout, ...props }: Readonly<ComponentProps<typeof View>>) {
  const fieldRef = useRef<View>(null)
  const enclosing = useContext(KeyboardRevealGroupContext)
  const keyboardAware = useKeyboardAwareInputReveal()
  return (
    <KeyboardRevealGroupContext.Provider value={enclosing ?? fieldRef}>
      <View {...props} ref={fieldRef} onLayout={(event) => { keyboardAware?.refresh(); onLayout?.(event) }}>{children}</View>
    </KeyboardRevealGroupContext.Provider>
  )
}

export function useKeyboardRevealGroup() {
  return useContext(KeyboardRevealGroupContext)
}
