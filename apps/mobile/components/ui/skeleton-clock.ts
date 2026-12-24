import { useEffect } from 'react'
import { cancelAnimation, Easing, makeMutable, useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { skeletonBeat, skeletonPulseIterations } from '@orbit/shared/theme'
import { usePrefersReducedMotion } from '@/lib/motion'

const LINE_LAG = 0.07
const LAST_LINE = 12
const BEATS = skeletonPulseIterations + LAST_LINE * LINE_LAG
const LOWEST = 0.45

const clock = makeMutable(0)
let users = 0
let endsAt = 0

function start() {
  if (users > 1 && Date.now() < endsAt) return
  endsAt = Date.now() + BEATS * skeletonBeat
  cancelAnimation(clock)
  clock.value = 0
  clock.value = withTiming(BEATS, { duration: BEATS * skeletonBeat, easing: Easing.linear })
}

function stop() {
  if (users > 0) return
  cancelAnimation(clock)
  clock.value = 0
}

/** The beat of one skeleton shape. All the shapes of the app share one clock, so two parts of a page never beat apart. */
export function useSkeletonBeat(line = 0) {
  const still = usePrefersReducedMotion()
  const lag = Math.min(line, LAST_LINE) * LINE_LAG
  useEffect(() => {
    if (still) return
    users += 1
    start()
    return () => {
      users -= 1
      stop()
    }
  }, [still])
  return useAnimatedStyle(() => {
    const beat = still ? 0 : Math.max(0, Math.min(skeletonPulseIterations, clock.value - lag))
    return { opacity: 1 - (1 - LOWEST) * (0.5 - 0.5 * Math.cos(beat * 2 * Math.PI)) }
  })
}
