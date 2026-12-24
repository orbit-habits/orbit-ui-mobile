import { describe, expect, it } from 'vitest'
import {
  buildAgentScopeOptions, buildMcpConfigJson, getMcpEndpointUrl, WIDGET_FEATURES, getWidgetCopy,
} from '../utils/advanced-settings'

describe('advanced settings utils', () => {
  const productionApiBase = 'https://api.useorbit.org'

  it.each([
    ['https://api-staging.useorbit.org', 'https://api-staging.useorbit.org/mcp'],
    ['https://api-staging.useorbit.org/', 'https://api-staging.useorbit.org/mcp'],
    [productionApiBase, `${productionApiBase}/mcp`],
  ])('derives the MCP endpoint from %s', (apiBase, endpoint) => {
    expect(getMcpEndpointUrl(apiBase)).toBe(endpoint)
    expect(JSON.parse(buildMcpConfigJson(endpoint)).mcpServers.orbit.url).toBe(endpoint)
  })

  it.each([undefined, 'orbit_test_key'])('builds an HTTP configuration with API key %s', (apiKey) => {
    expect(JSON.parse(buildMcpConfigJson(`${productionApiBase}/mcp`, apiKey))).toEqual({
      mcpServers: {
        orbit: {
          type: 'http',
          url: `${productionApiBase}/mcp`,
          headers: { Authorization: `Bearer ${apiKey ?? 'YOUR_API_KEY'}` },
        },
      },
    })
  })

  it('trims any run of trailing slashes in linear time', () => {
    const slashes = '/'.repeat(100_000)
    expect(getMcpEndpointUrl(`https://api.useorbit.org${slashes}`)).toBe('https://api.useorbit.org/mcp')
    expect(getMcpEndpointUrl(`${slashes}x${slashes}`)).toBe(`${slashes}x/mcp`)
  })

  it('groups capabilities into sorted scope options', () => {
    expect(
      buildAgentScopeOptions([
        { scope: 'habits', displayName: 'List habits' },
        { scope: 'goals', displayName: 'List goals' },
        { scope: 'habits', displayName: 'Log habit' },
      ]),
    ).toEqual([
      { scope: 'goals', label: 'goals', description: 'List goals' },
      { scope: 'habits', label: 'habits', description: 'List habits, Log habit' },
    ])
  })

  it('returns no scope options when capabilities are missing', () => {
    expect(buildAgentScopeOptions(undefined)).toEqual([])
  })

  it('defines the widget steps and features', () => {
    for (const platform of ['android', 'web']) {
      expect(getWidgetCopy(platform)).toEqual({
        titleKey: 'profile.widgetTitle',
        stepKeys: ['profile.widgetHow.step1', 'profile.widgetHow.step2', 'profile.widgetHow.step3'],
        guideTodayKey: 'onboarding.featureGuide.widgetSection.todayDesc',
        guideOpensKey: 'onboarding.featureGuide.widgetSection.opensDesc',
      })
    }
    expect(getWidgetCopy('ios')).toEqual({
      titleKey: 'profile.widgetIos.title',
      stepKeys: ['profile.widgetIos.step1', 'profile.widgetIos.step2', 'profile.widgetIos.step3'],
      guideTodayKey: 'onboarding.featureGuide.widgetSection.todayDescIos',
      guideOpensKey: 'onboarding.featureGuide.widgetSection.opensDescIos',
    })
    expect(WIDGET_FEATURES.map((feature) => feature.iconKey)).toEqual([
      'checkCircle',
      'clock',
      'list',
      'rotateCcw',
    ])
  })
})
