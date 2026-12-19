import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'

const AnimatedFill = Animated.createAnimatedComponent(View)

export function PressFill({ pressed, color }: Readonly<{ pressed: boolean | SharedValue<boolean>; color: string }>) {
  const paint = useAnimatedStyle(() => ({ opacity: (typeof pressed === 'boolean' ? pressed : pressed.value) ? 1 : 0 }))
  return <AnimatedFill pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { backgroundColor: color }, paint]} />
}
