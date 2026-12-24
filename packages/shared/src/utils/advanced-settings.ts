export function getMcpEndpointUrl(apiBase: string): string {
  let end = apiBase.length
  while (end > 0 && apiBase.charCodeAt(end - 1) === SLASH_CHAR_CODE) end -= 1
  return `${apiBase.slice(0, end)}/mcp`
}

const SLASH_CHAR_CODE = 47

export type McpConfigTab = 'web' | 'code'

export function buildMcpConfigJson(endpointUrl: string, apiKeyPlaceholder = 'YOUR_API_KEY'): string {
  return `{
  "mcpServers": {
    "orbit": {
      "type": "http",
      "url": "${endpointUrl}",
      "headers": {
        "Authorization": "Bearer ${apiKeyPlaceholder}"
      }
    }
  }
}`
}

export interface WidgetCopy {
  titleKey: string
  stepKeys: readonly string[]
  guideTodayKey: string
  guideOpensKey: string
}

const ANDROID_WIDGET_COPY: WidgetCopy = {
  titleKey: 'profile.widgetTitle',
  stepKeys: ['profile.widgetHow.step1', 'profile.widgetHow.step2', 'profile.widgetHow.step3'],
  guideTodayKey: 'onboarding.featureGuide.widgetSection.todayDesc',
  guideOpensKey: 'onboarding.featureGuide.widgetSection.opensDesc',
}

const IOS_WIDGET_COPY: WidgetCopy = {
  titleKey: 'profile.widgetIos.title',
  stepKeys: ['profile.widgetIos.step1', 'profile.widgetIos.step2', 'profile.widgetIos.step3'],
  guideTodayKey: 'onboarding.featureGuide.widgetSection.todayDescIos',
  guideOpensKey: 'onboarding.featureGuide.widgetSection.opensDescIos',
}

export function getWidgetCopy(platform: string): WidgetCopy {
  return platform === 'ios' ? IOS_WIDGET_COPY : ANDROID_WIDGET_COPY
}

export type WidgetFeatureIconKey =
  | 'checkCircle'
  | 'clock'
  | 'list'
  | 'rotateCcw'

export interface WidgetFeatureDefinition {
  iconKey: WidgetFeatureIconKey
  textKey: string
}

export const WIDGET_FEATURES: WidgetFeatureDefinition[] = [
  { iconKey: 'checkCircle', textKey: 'profile.widgetHow.feature1' },
  { iconKey: 'clock', textKey: 'profile.widgetHow.feature2' },
  { iconKey: 'list', textKey: 'profile.widgetHow.feature3' },
  { iconKey: 'rotateCcw', textKey: 'profile.widgetHow.feature4' },
]
