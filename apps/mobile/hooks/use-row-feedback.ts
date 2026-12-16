import { useState } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated'

export type RowPressState = Readonly<{ pressed: SharedValue<boolean>; focused: boolean; hovered: boolean; disabled: boolean }>

/** A view that takes one of the animated row feedback styles. */
export const FeedbackView = Animated.createAnimatedComponent(View)

/** Holds row press state in a shared value so a press lights the row on the UI thread with no React render. */
export function useRowPressFeedback(disabled = false) {
  const pressed = useSharedValue(false)
  const [focused, setFocused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const state: RowPressState = { pressed, focused, hovered, disabled }
  return { state, handlers: {
    onPressIn: () => { pressed.value = true }, onPressOut: () => { pressed.value = false },
    onFocus: () => setFocused(true), onBlur: () => setFocused(false),
    onHoverIn: () => setHovered(true), onHoverOut: () => setHovered(false),
  } }
}

export function useSlotPressFeedback() {
  const pressed = useSharedValue(false)
  const [hovered, setHovered] = useState(false)
  const state: RowPressState = { pressed, focused: false, hovered, disabled: false }
  return { state, handlers: {
    onTouchStart: () => { pressed.value = true }, onTouchEnd: () => { pressed.value = false }, onTouchCancel: () => { pressed.value = false },
    onPointerEnter: () => setHovered(true), onPointerLeave: () => setHovered(false),
  } }
}

export function isRowHighlighted(row: RowPressState, down = row.pressed.value) {
  'worklet'
  return !row.disabled && (down || row.focused || row.hovered)
}

export function isSurfaceHighlighted(body: RowPressState, nestedControls: readonly RowPressState[]) {
  'worklet'
  if (nestedControls.some((control) => control.pressed.value || control.hovered)) return false
  return isRowHighlighted(body) || nestedControls.some((control) => control.focused && !control.disabled)
}

export function nestedPressFill(control: RowPressState, fills: Readonly<{ bgHover: string; bgRowAction: string }>, down = control.pressed.value) {
  'worklet'
  if (!isRowHighlighted(control, down)) return 'transparent'
  return down || control.hovered ? fills.bgHover : fills.bgRowAction
}

export function useSurfaceFill(body: RowPressState, nestedControls: readonly RowPressState[], fill: string) {
  return useAnimatedStyle(() => ({ backgroundColor: isSurfaceHighlighted(body, nestedControls) ? fill : 'transparent' }))
}

export function useSurfaceTint(body: RowPressState, nestedControls: readonly RowPressState[], tones: Readonly<{ fg2: string; fg3: string }>) {
  return useAnimatedStyle(() => ({ color: isSurfaceHighlighted(body, nestedControls) ? tones.fg2 : tones.fg3 }))
}

export function useNestedControlFill(control: RowPressState, fills: Readonly<{ bgHover: string; bgRowAction: string }>) {
  return useAnimatedStyle(() => ({ backgroundColor: nestedPressFill(control, fills) }))
}
