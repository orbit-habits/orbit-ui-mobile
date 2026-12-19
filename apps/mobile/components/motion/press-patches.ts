import { useState } from 'react'
import type { ViewStyle } from 'react-native'

const REST_DEFAULTS: Readonly<Record<string, unknown>> = { backgroundColor: 'transparent', borderColor: 'transparent', opacity: 1 }

export function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

/**
 * The keys that differ between the resting and the pressed style, as one patch for each state, for an animated style to
 * switch on a shared press value. A key stays in both patches after the two styles match again, because an animated style
 * does not reset a key that it stops sending. `ownedKeys` are keys that another layer paints.
 */
export function usePressPatches(rest: ViewStyle, pressed: ViewStyle, ownedKeys?: ReadonlySet<string>): Readonly<{ rest?: ViewStyle; pressed?: ViewStyle }> {
  const restValues: Record<string, unknown> = { ...rest }
  const pressedValues: Record<string, unknown> = { ...pressed }
  const changed = [...new Set([...Object.keys(restValues), ...Object.keys(pressedValues)])]
    .filter((key) => !ownedKeys?.has(key) && !sameValue(restValues[key], pressedValues[key]))
  const [patchKeys, setPatchKeys] = useState<ReadonlySet<string>>(() => new Set(changed))
  const activeKeys = changed.some((key) => !patchKeys.has(key)) ? new Set([...patchKeys, ...changed]) : patchKeys
  if (activeKeys !== patchKeys) setPatchKeys(activeKeys)
  if (activeKeys.size === 0) return {}
  const restPatch: Record<string, unknown> = {}
  const pressedPatch: Record<string, unknown> = {}
  for (const key of activeKeys) {
    restPatch[key] = restValues[key] ?? REST_DEFAULTS[key]
    pressedPatch[key] = pressedValues[key] ?? REST_DEFAULTS[key]
  }
  return { rest: restPatch, pressed: pressedPatch }
}
