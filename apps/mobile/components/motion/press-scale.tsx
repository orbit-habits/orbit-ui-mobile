import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { Easing, useAnimatedStyle, withTiming, type SharedValue } from 'react-native-reanimated'
import { motionDurations, motionEasings, orbitalMotion } from '@orbit/shared/theme'
import { usePrefersReducedMotion } from '@/lib/motion'

const AnimatedLayer = Animated.createAnimatedComponent(View)

/** `DESIGN.md` Press feedback: the scale eases over the press duration on the enter curve, the mobile `--ease-out`. */
export const PRESS_SCALE_TRANSITION = `transform ${motionDurations.press}ms cubic-bezier(${motionEasings.enter.join(',')})`

const PRESS_SCALE = orbitalMotion.press.scale
const PRESS_TIMING = { duration: motionDurations.press, easing: Easing.bezier(...motionEasings.enter) }

/**
 * Scales the painted content of a press target on press. It sits inside the target, so the target keeps its laid-out
 * box, its hit area and its focus ring whole; reduced motion keeps it at rest.
 *
 * `pressed` is a boolean, or a shared value that the press handlers write: the scale and the patches then run on the
 * UI thread with no React render. `restStyle` and `pressedStyle` hold the face keys that differ between the two states.
 * `scaleEnabled` false keeps the scale at 1 and still shows the patches.
 */
export function PressScale({ pressed, disabled, style, restStyle, pressedStyle, scaleEnabled = true, slot = 'press-scale', children }: Readonly<{
  pressed: boolean | SharedValue<boolean>
  disabled: boolean
  style?: StyleProp<ViewStyle>
  restStyle?: ViewStyle
  pressedStyle?: ViewStyle
  scaleEnabled?: boolean
  slot?: string
  children: ReactNode
}>) {
  const reducedMotion = usePrefersReducedMotion()
  const animatedStyle = useAnimatedStyle(() => {
    const down = (typeof pressed === 'boolean' ? pressed : pressed.value) && !disabled
    const scale = down && scaleEnabled && !reducedMotion ? PRESS_SCALE : 1
    return { ...(down ? pressedStyle : restStyle), transform: [{ scale: reducedMotion ? scale : withTiming(scale, PRESS_TIMING) }] }
  })
  return <AnimatedLayer data-slot={slot} style={[style, animatedStyle]}>{children}</AnimatedLayer>
}
