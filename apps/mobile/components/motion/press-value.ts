import { useAnimatedStyle, useSharedValue, type AnimatedStyle, type SharedValue } from 'react-native-reanimated'
import type { TextStyle } from 'react-native'

/**
 * The press state of a control as a shared value. `onPressIn` and `onPressOut` write it, so a press renders nothing:
 * `PressScale` and `usePressColor` read it on the UI thread.
 */
export function usePressValue(): Readonly<{ pressed: SharedValue<boolean>; onPressIn: () => void; onPressOut: () => void }> {
  const pressed = useSharedValue(false)
  return { pressed, onPressIn: () => { pressed.value = true }, onPressOut: () => { pressed.value = false } }
}

/** The text colour of a pressed control, switched on the shared press value. It is `undefined` when the two colours match, so a text that does not change stays a plain text. */
export function usePressColor(pressed: SharedValue<boolean>, rest: string, down: string): AnimatedStyle<TextStyle> | undefined {
  const tint = useAnimatedStyle(() => ({ color: pressed.value ? down : rest }))
  return rest === down ? undefined : tint
}
