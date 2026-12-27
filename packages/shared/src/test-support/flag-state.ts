import type { FeatureKey } from '../types/config'

/** The test double of `useFlag`: every flag is off. A test of the answer before the config loads uses the real `useFlag` and a mocked `useConfig`. */
export function readTestFlag(_key: FeatureKey): boolean {
  return false
}
