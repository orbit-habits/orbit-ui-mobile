import { DEFAULT_CONFIG, type AppConfig } from '@orbit/shared/types/config'

/** The config of the hermetic API is the config that production serves: the guided flows are on for every account. */
export const configFixture: AppConfig = {
  ...DEFAULT_CONFIG,
  features: { ...DEFAULT_CONFIG.features, orbit_guided_flows: { enabled: true, planRequirement: null } },
}
