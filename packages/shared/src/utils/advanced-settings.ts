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

export type FeatureGuideSectionKey =
  | 'habits'
  | 'ai'
  | 'connect'
  | 'progress'
  | 'calendar'
  | 'rewards'
  | 'reminders'
  | 'widget'

export interface FeatureGuideSectionItem {
  titleKey: string
  descKey: string
}

export const FEATURE_GUIDE_TABS: readonly { key: FeatureGuideSectionKey; labelKey: string }[] = [
  { key: 'habits', labelKey: 'onboarding.featureGuide.habits' },
  { key: 'calendar', labelKey: 'onboarding.featureGuide.calendar' },
  { key: 'ai', labelKey: 'onboarding.featureGuide.ai' },
  { key: 'connect', labelKey: 'onboarding.featureGuide.connect' },
  { key: 'rewards', labelKey: 'onboarding.featureGuide.rewards' },
  { key: 'progress', labelKey: 'onboarding.featureGuide.progress' },
  { key: 'reminders', labelKey: 'onboarding.featureGuide.reminders' },
  { key: 'widget', labelKey: 'onboarding.featureGuide.widget' },
]

const FEATURE_GUIDE_SECTION_ITEMS: Record<Exclude<FeatureGuideSectionKey, 'widget'>, readonly FeatureGuideSectionItem[]> = {
  ai: [
    { titleKey: 'onboarding.featureGuide.aiSection.canDoTitle', descKey: 'onboarding.featureGuide.aiSection.canDoDesc' },
    { titleKey: 'onboarding.featureGuide.aiSection.toolsBreadthTitle', descKey: 'onboarding.featureGuide.aiSection.toolsBreadthDesc' },
    { titleKey: 'onboarding.featureGuide.aiSection.manageTitle', descKey: 'onboarding.featureGuide.aiSection.manageDesc' },
    { titleKey: 'onboarding.featureGuide.aiSection.insightsTitle', descKey: 'onboarding.featureGuide.aiSection.insightsDesc' },
    { titleKey: 'onboarding.featureGuide.aiSection.reschedulingTitle', descKey: 'onboarding.featureGuide.aiSection.reschedulingDesc' },
    { titleKey: 'onboarding.featureGuide.aiSection.imageTitle', descKey: 'onboarding.featureGuide.aiSection.imageDesc' },
    { titleKey: 'onboarding.featureGuide.aiSection.voiceTitle', descKey: 'onboarding.featureGuide.aiSection.voiceDesc' },
    { titleKey: 'onboarding.featureGuide.aiSection.cannotDoTitle', descKey: 'onboarding.featureGuide.aiSection.cannotDoDesc' },
    { titleKey: 'onboarding.featureGuide.aiSection.tipsTitle', descKey: 'onboarding.featureGuide.aiSection.tipsDesc' },
  ],
  connect: [
    { titleKey: 'onboarding.featureGuide.connectSection.mcpTitle', descKey: 'onboarding.featureGuide.connectSection.mcpDesc' },
    { titleKey: 'onboarding.featureGuide.connectSection.assistantCanDoTitle', descKey: 'onboarding.featureGuide.connectSection.assistantCanDoDesc' },
    { titleKey: 'onboarding.featureGuide.connectSection.apiKeysTitle', descKey: 'onboarding.featureGuide.connectSection.apiKeysDesc' },
    { titleKey: 'onboarding.featureGuide.connectSection.setupTitle', descKey: 'onboarding.featureGuide.connectSection.setupDesc' },
  ],
  habits: [
    { titleKey: 'onboarding.featureGuide.habitsSection.creatingTitle', descKey: 'onboarding.featureGuide.habitsSection.creatingDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.frequenciesTitle', descKey: 'onboarding.featureGuide.habitsSection.frequenciesDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.subHabitsTitle', descKey: 'onboarding.featureGuide.habitsSection.subHabitsDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.checklistsTitle', descKey: 'onboarding.featureGuide.habitsSection.checklistsDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.loggingTitle', descKey: 'onboarding.featureGuide.habitsSection.loggingDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.badHabitsTitle', descKey: 'onboarding.featureGuide.habitsSection.badHabitsDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.slipAlertsTitle', descKey: 'onboarding.featureGuide.habitsSection.slipAlertsDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.metricsTitle', descKey: 'onboarding.featureGuide.habitsSection.metricsDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.dragDropTitle', descKey: 'onboarding.featureGuide.habitsSection.dragDropDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.endDatesTitle', descKey: 'onboarding.featureGuide.habitsSection.endDatesDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.goalLinkingTitle', descKey: 'onboarding.featureGuide.habitsSection.goalLinkingDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.tagDisplayTitle', descKey: 'onboarding.featureGuide.habitsSection.tagDisplayDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.bulkSelectTitle', descKey: 'onboarding.featureGuide.habitsSection.bulkSelectDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.filteringTitle', descKey: 'onboarding.featureGuide.habitsSection.filteringDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.summaryTitle', descKey: 'onboarding.featureGuide.habitsSection.summaryDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.remindersTitle', descKey: 'onboarding.featureGuide.habitsSection.remindersDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.duplicateTitle', descKey: 'onboarding.featureGuide.habitsSection.duplicateDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.dateNavTitle', descKey: 'onboarding.featureGuide.habitsSection.dateNavDesc' },
    { titleKey: 'onboarding.featureGuide.habitsSection.skipTitle', descKey: 'onboarding.featureGuide.habitsSection.skipDesc' },
  ],
  progress: [
    { titleKey: 'onboarding.featureGuide.progressSection.goalsTitle', descKey: 'onboarding.featureGuide.progressSection.goalsDesc' },
    { titleKey: 'onboarding.featureGuide.progressSection.trackingTitle', descKey: 'onboarding.featureGuide.progressSection.trackingDesc' },
    { titleKey: 'onboarding.featureGuide.progressSection.linkingTitle', descKey: 'onboarding.featureGuide.progressSection.linkingDesc' },
    { titleKey: 'onboarding.featureGuide.progressSection.aiReviewTitle', descKey: 'onboarding.featureGuide.progressSection.aiReviewDesc' },
    { titleKey: 'onboarding.featureGuide.progressSection.statusTitle', descKey: 'onboarding.featureGuide.progressSection.statusDesc' },
  ],
  calendar: [
    { titleKey: 'onboarding.featureGuide.calendarSection.dayDetailsTitle', descKey: 'onboarding.featureGuide.calendarSection.dayDetailsDesc' },
    { titleKey: 'onboarding.featureGuide.calendarSection.navigationTitle', descKey: 'onboarding.featureGuide.calendarSection.navigationDesc' },
    { titleKey: 'onboarding.featureGuide.calendarSection.streaksTitle', descKey: 'onboarding.featureGuide.calendarSection.streaksDesc' },
    { titleKey: 'onboarding.featureGuide.calendarSection.googleCalendarTitle', descKey: 'onboarding.featureGuide.calendarSection.googleCalendarDesc' },
  ],
  rewards: [
    { titleKey: 'onboarding.featureGuide.rewardsSection.xpLevelsTitle', descKey: 'onboarding.featureGuide.rewardsSection.xpLevelsDesc' },
    { titleKey: 'onboarding.featureGuide.rewardsSection.achievementsTitle', descKey: 'onboarding.featureGuide.rewardsSection.achievementsDesc' },
    { titleKey: 'onboarding.featureGuide.rewardsSection.streaksTitle', descKey: 'onboarding.featureGuide.rewardsSection.streaksDesc' },
    { titleKey: 'onboarding.featureGuide.rewardsSection.streakFreezeTitle', descKey: 'onboarding.featureGuide.rewardsSection.streakFreezeDesc' },
    { titleKey: 'onboarding.featureGuide.rewardsSection.wrappedTitle', descKey: 'onboarding.featureGuide.rewardsSection.wrappedDesc' },
    { titleKey: 'onboarding.featureGuide.rewardsSection.milestoneShareTitle', descKey: 'onboarding.featureGuide.rewardsSection.milestoneShareDesc' },
    { titleKey: 'onboarding.featureGuide.rewardsSection.referralsTitle', descKey: 'onboarding.featureGuide.rewardsSection.referralsDesc' },
  ],
  reminders: [
    { titleKey: 'onboarding.featureGuide.remindersSection.bellTitle', descKey: 'onboarding.featureGuide.remindersSection.bellDesc' },
    { titleKey: 'onboarding.featureGuide.remindersSection.managingTitle', descKey: 'onboarding.featureGuide.remindersSection.managingDesc' },
    { titleKey: 'onboarding.featureGuide.remindersSection.configuringRemindersTitle', descKey: 'onboarding.featureGuide.remindersSection.configuringRemindersDesc' },
  ],
}

export function getFeatureGuideSectionItems(active: FeatureGuideSectionKey | null, platform: string): readonly FeatureGuideSectionItem[] {
  if (active === null) return []
  if (active === 'widget') {
    const { guideTodayKey, guideOpensKey } = getWidgetCopy(platform)
    return [
      { titleKey: 'onboarding.featureGuide.widgetSection.todayTitle', descKey: guideTodayKey },
      { titleKey: 'onboarding.featureGuide.widgetSection.opensTitle', descKey: guideOpensKey },
    ]
  }
  return FEATURE_GUIDE_SECTION_ITEMS[active]
}
