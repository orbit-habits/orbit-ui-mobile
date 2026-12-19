import { useMemo, useSyncExternalStore } from 'react'
import { AccessibilityInfo, Easing, Platform } from 'react-native'
import {
  motionDurations,
  motionEasings,
  motionLayerTiming,
  motionPresets,
  orbitalMotion,
  resolveMotionPreset,
  type MotionBezier,
  type MotionScenario,
} from '@orbit/shared/theme'

let cachedReducedMotionPreference = false
let hasLoadedReducedMotionPreference = false
let reducedMotionRequest: Promise<boolean> | null = null

async function readReducedMotionPreference(): Promise<boolean> {
  if (Platform.OS === 'web') return false

  try {
    return await AccessibilityInfo.isReduceMotionEnabled()
  } catch {
    return false
  }
}

export async function getPrefersReducedMotion(): Promise<boolean> {
  if (hasLoadedReducedMotionPreference) {
    return cachedReducedMotionPreference
  }

  reducedMotionRequest ??= readReducedMotionPreference().then((nextValue) => {
    if (!hasLoadedReducedMotionPreference) cachedReducedMotionPreference = nextValue
    hasLoadedReducedMotionPreference = true
    reducedMotionRequest = null
    return cachedReducedMotionPreference
  })

  return reducedMotionRequest
}

function readReducedMotionSnapshot(): boolean {
  return hasLoadedReducedMotionPreference ? cachedReducedMotionPreference : true
}

function subscribeToReducedMotion(onChange: () => void): () => void {
  void getPrefersReducedMotion().then(onChange)

  const subscription = AccessibilityInfo.addEventListener(
    'reduceMotionChanged',
    (nextValue) => {
      cachedReducedMotionPreference = nextValue
      hasLoadedReducedMotionPreference = true
      onChange()
    },
  )

  return () => subscription.remove()
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeToReducedMotion, readReducedMotionSnapshot)
}

export function useResolvedMotionPreset(scenario: MotionScenario) {
  const prefersReducedMotion = usePrefersReducedMotion()

  return useMemo(
    () => resolveMotionPreset(scenario, prefersReducedMotion),
    [prefersReducedMotion, scenario],
  )
}

/** Converts shared bezier control points into an RN Animated easing function. */
export function toAnimatedEasing(
  controlPoints: readonly [number, number, number, number],
): (value: number) => number {
  return Easing.bezier(
    controlPoints[0],
    controlPoints[1],
    controlPoints[2],
    controlPoints[3],
  )
}

/** Serializes transitioned properties, a duration and a shared bezier into the Reanimated CSS `transition` shorthand. */
export function toCssTransition(
  properties: readonly string[],
  duration: number,
  easing: MotionBezier = motionEasings.standard,
): string {
  return properties
    .map((property) => `${property} ${duration}ms cubic-bezier(${easing.join(',')})`)
    .join(', ')
}

/** Base Animated.timing config (toValue 1, native driver) from a duration + shared bezier. */
export function createAnimatedTimingConfig(
  duration: number,
  easing: readonly [number, number, number, number],
) {
  return {
    toValue: 1,
    duration,
    easing: toAnimatedEasing(easing),
    useNativeDriver: true,
  } as const
}

export const mobileMotion = {
  durations: motionDurations,
  easings: motionEasings,
  layerTiming: motionLayerTiming,
  orbital: orbitalMotion,
  presets: motionPresets,
} as const
