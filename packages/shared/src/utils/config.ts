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

export function resolveFlag(config: AppConfig | undefined, key: FeatureKey): boolean {
  return config !== undefined
    && Object.hasOwn(config.features, key)
    && config.features[key]?.enabled === true
}

/** The guided onboarding shows from the first frame: before any config has loaded it is on, and a loaded config turns it off only with the flag `orbit_guided_flows` off. */
export function resolveGuidedOnboarding(config: AppConfig | undefined): boolean {
  return config === undefined || resolveFlag(config, 'orbit_guided_flows')
}
