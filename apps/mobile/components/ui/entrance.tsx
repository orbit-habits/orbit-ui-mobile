import { useEffect, useState, type ComponentProps } from 'react'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'

export interface EntranceMotion {
  duration: number
  easing: readonly [number, number, number, number]
  delay?: number
  shiftX?: number
  shiftY?: number
  scaleFrom?: number
}

/**
 * The style of a part that moves in when it mounts. The part can be read from its first frame.
 * WHY: The `entering` prop of Reanimated mounts a view with opacity 0 and shows it on the first frame of its animation. On Android that frame can get lost, and the view stays hidden. https://github.com/software-mansion/react-native-reanimated/issues/5971
 */
export function useEntrance(motion: EntranceMotion | undefined) {
  const [entrance] = useState(motion)
  const progress = useSharedValue(entrance ? 0 : 1)
  const { shiftX = 0, shiftY = 0, scaleFrom = 1 } = entrance ?? {}
  useEffect(() => {
    if (!entrance) return
    progress.value = withDelay(entrance.delay ?? 0, withTiming(1, { duration: entrance.duration, easing: Easing.bezier(...entrance.easing) }))
    return () => cancelAnimation(progress)
  }, [entrance, progress])
  return useAnimatedStyle(() => ({
    opacity: 0.6 + 0.4 * progress.value,
    transform: [
      { translateX: (1 - progress.value) * shiftX },
      { translateY: (1 - progress.value) * shiftY },
      { scale: scaleFrom + (1 - scaleFrom) * progress.value },
    ],
  }))
}

export function EntranceView({ motion, style, ...props }: Readonly<ComponentProps<typeof Animated.View> & { motion: EntranceMotion | undefined }>) {
  const entrance = useEntrance(motion)
  return <Animated.View {...props} style={[style, entrance]} />
}

export function EntranceText({ motion, style, ...props }: Readonly<ComponentProps<typeof Animated.Text> & { motion: EntranceMotion | undefined }>) {
  const entrance = useEntrance(motion)
  return <Animated.Text {...props} style={[style, entrance]} />
}
