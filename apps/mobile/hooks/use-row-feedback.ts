import { useState } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated'

export function useRowFeedback(disabled = false) {
  const [pressed, setPressed] = useState(false)
  const [focused, setFocused] = useState(false)
  const [hovered, setHovered] = useState(false)
  return {
    pressed, focused, hovered, highlighted: !disabled && (pressed || focused || hovered),
    handlers: {
      onPressIn: () => setPressed(true), onPressOut: () => setPressed(false),
      onFocus: () => setFocused(true), onBlur: () => setFocused(false),
      onHoverIn: () => setHovered(true), onHoverOut: () => setHovered(false),
    },
  }
}

type ControlFeedback = Readonly<{ pressed: boolean; focused: boolean; hovered: boolean; highlighted: boolean }>

export function useNestedSlotFeedback() {
  const [pressed, setPressed] = useState(false)
  const [hovered, setHovered] = useState(false)
  return {
    pressed, focused: false, hovered, highlighted: pressed || hovered,
    handlers: {
      onTouchStart: () => setPressed(true), onTouchEnd: () => setPressed(false), onTouchCancel: () => setPressed(false),
      onPointerEnter: () => setHovered(true), onPointerLeave: () => setHovered(false),
    },
  }
}

export function surfaceHighlighted(bodyHighlighted: boolean, nestedControls: readonly ControlFeedback[]) {
  const nestedUnderPointer = nestedControls.some((control) => control.pressed || control.hovered)
  const nestedFocused = nestedControls.some((control) => control.highlighted && control.focused)
  return !nestedUnderPointer && (bodyHighlighted || nestedFocused)
}

export function nestedControlFill(control: ControlFeedback, fills: Readonly<{ bgHover: string; bgRowAction: string }>) {
  if (!control.highlighted) return 'transparent'
  return control.pressed || control.hovered ? fills.bgHover : fills.bgRowAction
}

export type RowPressState = Readonly<{ pressed: SharedValue<boolean>; focused: boolean; hovered: boolean; disabled: boolean }>

type NestedFills = Readonly<{ bgHover: string; bgRowAction: string }>

/** A view that takes one of the animated row feedback styles. */
export const FeedbackView = Animated.createAnimatedComponent(View)

/** `useRowFeedback` with the press in a shared value: a press lights the row on the UI thread with no React render. */
export function useRowPressFeedback(disabled = false) {
  const pressed = useSharedValue(false)
  const [focused, setFocused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const state: RowPressState = { pressed, focused, hovered, disabled }
  return {
    state,
    handlers: {
      onPressIn: () => { pressed.value = true }, onPressOut: () => { pressed.value = false },
      onFocus: () => setFocused(true), onBlur: () => setFocused(false),
      onHoverIn: () => setHovered(true), onHoverOut: () => setHovered(false),
    },
  }
}

export function useSlotPressFeedback() {
  const pressed = useSharedValue(false)
  const [hovered, setHovered] = useState(false)
  const state: RowPressState = { pressed, focused: false, hovered, disabled: false }
  return {
    state,
    handlers: {
      onTouchStart: () => { pressed.value = true }, onTouchEnd: () => { pressed.value = false }, onTouchCancel: () => { pressed.value = false },
      onPointerEnter: () => setHovered(true), onPointerLeave: () => setHovered(false),
    },
  }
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

export function nestedPressFill(control: RowPressState, fills: NestedFills, down = control.pressed.value) {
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

export function useNestedControlFill(control: RowPressState, fills: NestedFills) {
  return useAnimatedStyle(() => ({ backgroundColor: nestedPressFill(control, fills) }))
}
