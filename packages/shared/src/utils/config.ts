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

const FLAGS_ON_BEFORE_CONFIG_LOADS: ReadonlySet<FeatureKey> = new Set<FeatureKey>(['orbit_guided_flows'])

/** A flag that is on for every account (`FLAGS_ON_BEFORE_CONFIG_LOADS`) shows from the first frame, before any config has loaded, so a person never sees the other path first. A loaded config decides from then on, and a flag that it omits is off. Every other flag is off until a config loads. */
export function resolveFlag(config: AppConfig | undefined, key: FeatureKey): boolean {
  if (config === undefined) {
    return FLAGS_ON_BEFORE_CONFIG_LOADS.has(key)
  }

  return Object.hasOwn(config.features, key)
    && config.features[key]?.enabled === true
}
