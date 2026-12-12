import { describe, expect, it } from 'vitest'
import { appConfigSchema, DEFAULT_CONFIG } from '../types/config'
import { isFeatureEnabled, resolveFlag, resolveGuidedOnboarding } from '../utils/config'
import expectedFlags from './default-config-flags.json'
import { createMockConfigResponse } from './factories'

describe('resolved config', () => {
  it('parses the controller response and preserves normalized client limits', () => {
    const config = appConfigSchema.parse(createMockConfigResponse(undefined, { MaxTagsPerHabit: '12' }))
    expect(config.limits).toEqual({ ...DEFAULT_CONFIG.limits, maxTagsPerHabit: 12 })
    expect(config.settings).toEqual(DEFAULT_CONFIG.settings)
    expect(config.minVersion).toBe('0.0.0')
    expect(appConfigSchema.parse(config)).toEqual(config)
  })

  it('accepts an old API response without features as all flags off', () => {
    const { features: _features, ...response } = createMockConfigResponse()
    const config = appConfigSchema.parse(response)
    expect(config.features).toEqual({})
    expect(resolveFlag(config, 'offline_mode')).toBe(false)
  })

  it('uses the server resolution without applying another plan check', () => {
    const config = appConfigSchema.parse(createMockConfigResponse({
      offline_mode: { enabled: true, planRequirement: 'Pro' },
      ai_chat: { enabled: false, planRequirement: null },
    }))
    expect(resolveFlag(config, 'offline_mode')).toBe(true)
    expect(resolveFlag(config, 'ai_chat')).toBe(false)
    expect(resolveFlag(config, 'sub_habits')).toBe(false)
    expect(resolveFlag(undefined, 'offline_mode')).toBe(false)
  })

  it('keeps absent unknown keys off and preserves unconsumed API keys', () => {
    const config = appConfigSchema.parse(createMockConfigResponse({
      compatibility_only: { enabled: true, planRequirement: null },
    }))
    expect(config.features).toEqual({ compatibility_only: { enabled: true, planRequirement: null } })
    expect(resolveFlag(config, 'offline_mode')).toBe(false)
  })

  it.each([
    { ...createMockConfigResponse(), features: { offline_mode: { enabled: 'true', planRequirement: null } } },
    createMockConfigResponse(undefined, { MaxHabitDepth: 'invalid' }),
    { ...createMockConfigResponse(), settings: { syncIntervalSeconds: '300', syncMaxBatchSize: 100 } },
  ])('rejects malformed config', (response) => {
    expect(appConfigSchema.safeParse(response).success).toBe(false)
  })
})


describe('DEFAULT_CONFIG', () => {
  it('matches the checked feature flag inventory', () => {
    expect(DEFAULT_CONFIG.features).toEqual(expectedFlags)
  })
})

describe('isFeatureEnabled', () => {
  const config = appConfigSchema.parse(createMockConfigResponse({
    sub_habits: { enabled: true, planRequirement: 'Pro' },
    goal_tracking: { enabled: true, planRequirement: null },
  }))

  it.each(['free', 'pro'] as const)('allows enabled free features for %s', (plan) => {
    expect(isFeatureEnabled(config, 'goal_tracking', plan)).toBe(true)
  })

  it.each(['free', 'pro'] as const)('checks the sub-habit plan for %s', (plan) => {
    expect(isFeatureEnabled(config, 'sub_habits', plan)).toBe(plan === 'pro')
  })

  it('keeps missing and disabled features off for Pro', () => {
    expect(isFeatureEnabled(config, 'notion_integration', 'pro')).toBe(false)
    const disabled = { ...config, features: { sub_habits: { enabled: false, planRequirement: 'Pro' } } }
    expect(isFeatureEnabled(disabled, 'sub_habits', 'pro')).toBe(false)
  })
})

it('reads the configured API key cap and defaults when its row is absent', () => {
  const configured = appConfigSchema.parse(createMockConfigResponse(undefined, { MaxActiveApiKeys: '3' }))
  expect(configured.limits).toHaveProperty('maxActiveApiKeys', 3)
  const legacy = appConfigSchema.parse(createMockConfigResponse())
  expect(legacy.limits).toHaveProperty('maxActiveApiKeys', 5)
})

describe('guided onboarding resolution', () => {
  it('is on before any config has loaded, so the first frame never shows the legacy screen', () => {
    expect(resolveGuidedOnboarding(undefined)).toBe(true)
  })

  it('follows the flag once a config has loaded', () => {
    const on = appConfigSchema.parse(createMockConfigResponse({ orbit_guided_flows: { enabled: true, planRequirement: null } }))
    const off = appConfigSchema.parse(createMockConfigResponse({ orbit_guided_flows: { enabled: false, planRequirement: null } }))
    expect(resolveGuidedOnboarding(on)).toBe(true)
    expect(resolveGuidedOnboarding(off)).toBe(false)
    expect(resolveGuidedOnboarding(appConfigSchema.parse(createMockConfigResponse()))).toBe(false)
  })
})
