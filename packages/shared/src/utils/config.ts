import type { AppConfig, FeatureFlag, FeatureKey } from '../types/config'
import type { PlanType } from '../types/profile'

export function isFeatureEnabled(
  config: AppConfig,
  key: FeatureKey,
  userPlan: PlanType,
): boolean {
  const flag: FeatureFlag | undefined = config.features[key]
  if (!flag?.enabled) {
    return false
  }

  if (flag.planRequirement === null) {
    return true
  }

  return userPlan === 'pro'
}

/** The last `enabled` answer that a loaded config gave for each flag, kept on the device. */
export type LastKnownFlags = Readonly<Record<string, boolean>>

const FLAGS_ON_BEFORE_CONFIG_LOADS: ReadonlySet<FeatureKey> = new Set<FeatureKey>(['orbit_guided_flows'])

/** Before any config has loaded, a flag answers with its last loaded value on this device (`lastKnown`), so the first frame is the screen that the person saw last time. With no stored value, a flag in `FLAGS_ON_BEFORE_CONFIG_LOADS` is on and every other flag is off. A loaded config decides from then on, and a flag that it omits is off. */
export function resolveFlag(
  config: AppConfig | undefined,
  key: FeatureKey,
  lastKnown?: LastKnownFlags,
): boolean {
  if (config === undefined) {
    return lastKnown?.[key] ?? FLAGS_ON_BEFORE_CONFIG_LOADS.has(key)
  }

  return Object.hasOwn(config.features, key)
    && config.features[key]?.enabled === true
}

/** The `enabled` answer of each flag that a loaded config gives, for the device to keep as the first-frame answer of the next launch. It lists each flag of the config and each flag of `FLAGS_ON_BEFORE_CONFIG_LOADS`, so a flag that the config omits is stored as off. */
export function lastKnownFlagsOf(config: AppConfig): LastKnownFlags {
  const stored = Object.entries(config.features).map(([key, flag]): [string, boolean] => [key, flag.enabled === true])
  const defaults = [...FLAGS_ON_BEFORE_CONFIG_LOADS].map((key): [string, boolean] => [key, resolveFlag(config, key)])
  return Object.fromEntries([...defaults, ...stored])
}
