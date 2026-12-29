import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
import type { GamificationCard as GamificationCardData } from '@orbit/shared/types/chat'
import { calculateXpProgress } from '@orbit/shared/utils'
import { gamificationCardTitleKey } from '@orbit/shared/chat/gamification-card-core'
import { GamificationStreak } from '@/components/gamification/gamification-streak'
import { LevelSummary } from '@/components/gamification/level-summary'
import { Medal } from '@/components/progress/medal'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { BlockFrame } from './read-block-frame'

type Achievement = NonNullable<GamificationCardData['state']['achievements']>['achievements'][number]

function Achievements({ items }: Readonly<{ items: readonly Achievement[] }>) {
  const { t } = useTranslation()
  const earned = items.filter((item) => item.isEarned)
  const open = items.filter((item) => !item.isEarned)
  return <>
    {earned.length > 0 ? <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{earned.map((item, index) => <Medal index={index} key={item.id} achievement={item} name={t(`gamification.achievements.${item.id}.name`)} description={t(`gamification.achievements.${item.id}.description`)} />)}</View> : null}
    {open.length > 0 ? <SettingsGroup>{open.map((item) => {
      const name = t(`gamification.achievements.${item.id}.name`)
      const description = t(`gamification.achievements.${item.id}.description`)
      const progress = item.progressCurrent != null && item.progressTarget != null ? { name, current: item.progressCurrent, target: item.progressTarget } : null
      return progress
        ? <ListRow key={item.id} placement="column" textMode="label" readOnly title={name} description={description} value={t('progressScreen.achievements.progress', progress)} accessibilityLabel={`${t('progressScreen.achievements.progressLabel', progress)}. ${description}`} />
        : <ListRow key={item.id} placement="column" textMode="label" readOnly title={name} description={description} accessibilityLabel={`${t('progressScreen.achievements.unearnedState', { name })}. ${description}`} />
    })}</SettingsGroup> : null}
  </>
}

export function GamificationCard({ card }: Readonly<{ card: GamificationCardData }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { profile, achievements, streak } = card.state
  return <BlockFrame wrapTitle title={t(gamificationCardTitleKey(card))} state="resting" count={null} items={[]}
    titleContent={<Text accessibilityRole="header" style={{ color: tokens.fg1, fontFamily: 'Geist_500Medium', fontSize: 16 }}>{t(gamificationCardTitleKey(card))}</Text>}
    body={<View style={{ minWidth: 0, gap: 24 }}>
      {profile ? <LevelSummary profile={profile} xpProgress={calculateXpProgress(profile)} tokens={tokens} /> : null}
      {achievements && achievements.achievements.length > 0 ? <Achievements items={achievements.achievements} /> : null}
      {achievements?.achievements.length === 0 ? <Text style={{ color: tokens.fg2, fontSize: 14 }}>{t('progressScreen.achievements.empty')}</Text> : null}
      {streak ? <GamificationStreak streak={streak} read={card.read} showHeading={profile !== null || achievements !== null} /> : null}
    </View>} />
}
