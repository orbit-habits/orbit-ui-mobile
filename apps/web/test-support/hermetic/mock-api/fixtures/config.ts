import { DEFAULT_CONFIG, type AppConfig } from '@orbit/shared/types/config'

/** The hermetic API serves the shared default app config with the guided flows on, as production serves it. */
export const configFixture: AppConfig = { ...DEFAULT_CONFIG, features: { ...DEFAULT_CONFIG.features, orbit_guided_flows: { enabled: true, planRequirement: null } } }
