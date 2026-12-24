import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { motionSprings, resolveMotionPreset } from '@orbit/shared/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useListBulk } from '@/components/motion/list-scope'

export function HabitListMotionRow({ id, phase, shift, turn, measure, children, positionMotion = true }: Readonly<{
  id: string
  phase: 'present' | 'enter' | 'exit'
  shift: number
  turn: number
  measure: (id: string, height: number) => void
  children: ReactNode
  positionMotion?: boolean
}>) {
  const reduced = usePrefersReducedMotion()
  const bulk = useListBulk()
  const [seenPhase, setSeenPhase] = useState(phase)
  const [exitAtOnce, setExitAtOnce] = useState(false)
  if (phase !== seenPhase) {
    setSeenPhase(phase)
    setExitAtOnce(phase === 'exit' && bulk)
  }
  const opacity = useSharedValue(1)
  const translation = useSharedValue(0)
  const movedTurn = useRef(turn)
  const enter = resolveMotionPreset('list-enter', reduced)
  const exit = resolveMotionPreset('list-exit', reduced)
  useLayoutEffect(() => {
    if (turn === 0 || turn === movedTurn.current) return
    movedTurn.current = turn
    if (reduced || bulk || !positionMotion) { translation.value = 0; return }
    translation.value += shift
    translation.value = withSpring(0, { ...motionSprings.soft, overshootClamping: true })
  }, [bulk, positionMotion, reduced, shift, translation, turn])
  useEffect(() => {
    if (exitAtOnce) {
      opacity.value = 0
      translation.value = 0
      return
    }
    if (phase === 'enter') {
      opacity.value = 0
      translation.value = reduced || !positionMotion ? 0 : enter.shift
    }
    if (phase !== 'exit') translation.value = reduced || !positionMotion ? 0 : withTiming(0,
      { duration: enter.enterDuration, easing: Easing.bezier(...enter.enterEasing) })
    opacity.value = withTiming(phase === 'exit' ? 0 : 1, {
      duration: phase === 'exit' ? exit.exitDuration : enter.enterDuration,
      easing: Easing.bezier(...(phase === 'exit' ? exit.exitEasing : enter.enterEasing)),
    })
    if (phase === 'exit') {
      translation.value = reduced || !positionMotion ? 0 : withTiming(exit.shift,
        { duration: exit.exitDuration, easing: Easing.bezier(...exit.exitEasing) })
    }
    return () => { cancelAnimation(opacity); cancelAnimation(translation) }
  }, [enter.enterDuration, enter.enterEasing, enter.shift, exit.exitDuration, exit.exitEasing, exit.shift, exitAtOnce, opacity, phase, positionMotion, reduced, translation])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value,
    transform: reduced || !positionMotion ? [] : [{ translateY: translation.value }] }))
  return <Animated.View testID={`habit-motion-${id}`} data-phase={phase}
    pointerEvents={phase === 'exit' ? 'none' : 'auto'}
    importantForAccessibility={phase === 'exit' ? 'no-hide-descendants' : 'auto'}
    onLayout={(event) => measure(id, event.nativeEvent.layout.height)} style={style}>{children}</Animated.View>
}
