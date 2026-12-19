import { View, type ViewProps, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'

const AnimatedFill = Animated.createAnimatedComponent(View)

/** A layer that takes `pressedStyle` in place of `restStyle` while the shared press value is set, with no React render. Both styles name the same keys. */
export function PressFill({ press, restStyle, pressedStyle, style, ...props }: Readonly<ViewProps & { press: SharedValue<boolean>; restStyle: ViewStyle; pressedStyle: ViewStyle }>) {
  const paint = useAnimatedStyle(() => ({ ...(press.value ? pressedStyle : restStyle) }))
  return <AnimatedFill {...props} style={[style, paint]} />
}
