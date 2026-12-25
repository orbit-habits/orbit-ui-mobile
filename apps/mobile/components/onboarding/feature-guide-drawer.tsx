import { useState } from 'react'
import { Platform, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, SectionHeading } from '@/components/kit/words'
import { useOverlayBack } from '@/hooks/use-overlay-back'
import { LeadRow } from '@/components/progress/lead-row'
import { getWidgetCopy, type WidgetCopy } from '@orbit/shared/utils/advanced-settings'

type SectionKey =
  | 'habits'
  | 'astra'
  | 'connect'
  | 'progress'
  | 'calendar'
  | 'rewards'
  | 'reminders'
  | 'widget'

const tabs: { key: SectionKey; labelKey: string }[] = [
  { key: 'habits', labelKey: 'onboarding.featureGuide.habits' },
  { key: 'calendar', labelKey: 'onboarding.featureGuide.calendar' },
  { key: 'astra', labelKey: 'onboarding.featureGuide.astra' },
  { key: 'connect', labelKey: 'onboarding.featureGuide.connect' },
  { key: 'rewards', labelKey: 'onboarding.featureGuide.rewards' },
  { key: 'progress', labelKey: 'onboarding.featureGuide.progress' },
  { key: 'reminders', labelKey: 'onboarding.featureGuide.reminders' },
  { key: 'widget', labelKey: 'onboarding.featureGuide.widget' },
]

interface SectionItem {
  titleKey: string
  descKey: string
}

function buildWidgetItems({ guideTodayKey, guideOpensKey }: WidgetCopy): SectionItem[] {
  return [
    { titleKey: 'onboarding.featureGuide.widgetSection.todayTitle', descKey: guideTodayKey },
    { titleKey: 'onboarding.featureGuide.widgetSection.opensTitle', descKey: guideOpensKey },
  ]
}

const sectionItems: Record<Exclude<SectionKey, 'widget'>, SectionItem[]> = {
  astra: [
    { titleKey: 'onboarding.featureGuide.astraSection.canDoTitle', descKey: 'onboarding.featureGuide.astraSection.canDoDesc' },
    { titleKey: 'onboarding.featureGuide.astraSection.toolsBreadthTitle', descKey: 'onboarding.featureGuide.astraSection.toolsBreadthDesc' },
    { titleKey: 'onboarding.featureGuide.astraSection.manageTitle', descKey: 'onboarding.featureGuide.astraSection.manageDesc' },
    { titleKey: 'onboarding.featureGuide.astraSection.insightsTitle', descKey: 'onboarding.featureGuide.astraSection.insightsDesc' },
    { titleKey: 'onboarding.featureGuide.astraSection.reschedulingTitle', descKey: 'onboarding.featureGuide.astraSection.reschedulingDesc' },
    { titleKey: 'onboarding.featureGuide.astraSection.imageTitle', descKey: 'onboarding.featureGuide.astraSection.imageDesc' },
    { titleKey: 'onboarding.featureGuide.astraSection.voiceTitle', descKey: 'onboarding.featureGuide.astraSection.voiceDesc' },
    { titleKey: 'onboarding.featureGuide.astraSection.cannotDoTitle', descKey: 'onboarding.featureGuide.astraSection.cannotDoDesc' },
    { titleKey: 'onboarding.featureGuide.astraSection.tipsTitle', descKey: 'onboarding.featureGuide.astraSection.tipsDesc' },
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

interface FeatureGuideDrawerProps {
  open: boolean
  onClose: () => void
}

export function FeatureGuideDrawer({ open, onClose }: Readonly<FeatureGuideDrawerProps>) {
  const { t } = useTranslation()
  const [active, setActive] = useState<SectionKey | null>(null)
  useOverlayBack(open && active !== null, () => setActive(null))
  if (!open) return null
  const close = () => { setActive(null); onClose() }
  const back = active ? () => setActive(null) : close
  const tab = tabs.find((entry) => entry.key === active)
  const items = active === null ? [] : active === 'widget' ? buildWidgetItems(getWidgetCopy(Platform.OS)) : sectionItems[active]
  return (
    <PageScreen
      top={<TopBar onBack={back} backLabel={t('common.back')} />}
      title={tab ? `${t('about.featureGuide')}|${t(tab.labelKey)}` : t('onboarding.featureGuide.question')}
      scene={PROFILE_SCENES.page}
      scrollKey={active ?? 'list'}
    >
      {tab ? (
        <View style={{ gap: 24 }}>
          {items.map((item) => (
            <View key={item.titleKey} style={{ gap: 4 }}>
              <SectionHeading>{t(item.titleKey)}</SectionHeading>
              <Caption>{t(item.descKey)}</Caption>
            </View>
          ))}
        </View>
      ) : (
        <View>
          {tabs.map((entry, index) => <LeadRow key={entry.key} index={index} title={t(entry.labelKey)} onPress={() => setActive(entry.key)} />)}
        </View>
      )}
    </PageScreen>
  )
}
