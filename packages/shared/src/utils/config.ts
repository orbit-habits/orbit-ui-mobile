import type { AppConfig, FeatureKey } from '../types/config'

/** The last `enabled` answer that a loaded config gave for each flag, kept on the device. */
export type LastKnownFlags = Readonly<Record<string, boolean>>

/** Before any config has loaded, a flag answers with its last loaded value on this device (`lastKnown`), so the first frame is the screen that the person saw last time. With no stored value, the flag is off. A loaded config decides from then on, and a flag that it omits is off. */
export function resolveFlag(
  config: AppConfig | undefined,
  key: FeatureKey,
  lastKnown?: LastKnownFlags,
): boolean {
  if (config === undefined) {
    return lastKnown?.[key] ?? false
  }

  return Object.hasOwn(config.features, key)
    && config.features[key]?.enabled === true
}

/** The `enabled` answer of each flag that a loaded config gives, for the device to keep as the first-frame answer of the next launch. A flag that the config omits is not stored, and `resolveFlag` answers off for it. */
export function lastKnownFlagsOf(config: AppConfig): LastKnownFlags {
  return Object.fromEntries(Object.entries(config.features).map(([key, flag]): [string, boolean] => [key, flag.enabled === true]))
}
