import type { ReactNode } from 'react'
import { StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewProps, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { PressScale } from '@/components/motion/press-scale'

const AnimatedView = Animated.createAnimatedComponent(View)
const AnimatedText = Animated.createAnimatedComponent(Text)

/** The text colour switched on the shared press value. It stays attached when the two colours match, so no stale colour stays on the text. */
export function usePressTint(press: SharedValue<boolean> | undefined, rest: string, down: string) {
  return useAnimatedStyle(() => ({ color: press?.value ? down : rest }))
}

/** A text that takes `downColor` in place of the colour of its `style` while the shared press value is set, with no React render. */
export function PressTonedText({ press, downColor, style, ...props }: Readonly<TextProps & { press: SharedValue<boolean> | undefined; downColor?: string; style: StyleProp<TextStyle> }>) {
  const rest = String(StyleSheet.flatten(style).color)
  const tint = usePressTint(press, rest, downColor ?? rest)
  return <AnimatedText {...props} style={[style, tint]} />
}

/** A view that takes `pressedStyle` in place of `restStyle` while the shared press value is set, with no React render. Both styles name the same keys. */
export function PressTonedView({ press, restStyle, pressedStyle, style, ...props }: Readonly<ViewProps & { press: SharedValue<boolean> | undefined; restStyle: ViewStyle; pressedStyle: ViewStyle }>) {
  const paint = useAnimatedStyle(() => ({ ...(press?.value ? pressedStyle : restStyle) }))
  return <AnimatedView {...props} style={[style, paint]} />
}

/** Two stacked layers that the shared press value switches, for a colour that is a prop and not a style. */
export function PressSwap({ press, rest, down }: Readonly<{ press: SharedValue<boolean>; rest: ReactNode; down: ReactNode }>) {
  const layer = { pressed: press, disabled: false, scaleEnabled: false }
  return <View>
    <PressScale {...layer} slot="press-rest" restStyle={{ opacity: 1 }} pressedStyle={{ opacity: 0 }}>{rest}</PressScale>
    <PressScale {...layer} slot="press-down" restStyle={{ opacity: 0 }} pressedStyle={{ opacity: 1 }} style={StyleSheet.absoluteFill}>{down}</PressScale>
  </View>
}
