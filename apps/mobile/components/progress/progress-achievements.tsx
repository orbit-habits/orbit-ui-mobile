import { StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { getGamificationLevelTitleKey, visibleProgressAchievements } from '@orbit/shared/utils'
import type { Achievement } from '@orbit/shared/types/gamification'
import { BigTitle } from '@/components/kit/big-title'
import { usePaperTokens } from '@/components/kit/paper'
import { Space } from '@/components/kit/space'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, SectionHeading } from '@/components/kit/words'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import { LaneFlag } from '@/components/goals/goal-lane'
import { kitType } from '@/lib/theme'
import { Medal } from './medal'
import type { GamificationAccess } from './progress-gamification-content'

function OpenRows({ items, near }: Readonly<{ items: readonly Achievement[]; near: boolean }>) {
  const { t } = useTranslation()
  if (items.length === 0) return null
  return (
    <>
      <SectionHeading>{t(near ? 'progressSun.almost' : 'progressSun.notYet')}</SectionHeading>
      <SettingsGroup>
        {items.map((item) => {
          const name = t(`gamification.achievements.${item.id}.name`)
          const description = t(`gamification.achievements.${item.id}.description`)
          return near
            ? <ListRow key={item.id} placement="column" textMode="label" readOnly title={name} description={description} value={t('progressScreen.achievements.progress', { current: item.progressCurrent ?? 0, target: item.progressTarget ?? 0 })} accessibilityLabel={`${t('progressScreen.achievements.progressLabel', { name, current: item.progressCurrent ?? 0, target: item.progressTarget ?? 0 })}. ${description}`} />
            : <ListRow key={item.id} placement="column" textMode="label" readOnly title={name} description={description} accessibilityLabel={`${t('progressScreen.achievements.unearnedState', { name })}. ${description}`} />
        })}
      </SettingsGroup>
    </>
  )
}

function Lane({ progress }: Readonly<{ progress: number }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('lane')
  return (
    <View ref={anchor} collapsable={false} style={[styles.lane, { backgroundColor: tokens.bgElev2 }]}>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: tokens.fg1, width: `${Math.max(0, Math.min(100, progress))}%` }} />
      <LaneFlag />
    </View>
  )
}

/** The achievements: the level as a line to its flag, the earned medals and what is almost there. */
export function AchievementsPage({ access }: Readonly<{ access: GamificationAccess }>) {
  const { t } = useTranslation()
  const router = useRouter()
  const tokens = usePaperTokens()
  const { gamification, available } = access
  const back = <TopBar onBack={() => router.back()} backLabel={t('progressScreen.back')} />
  if (!available) {
    return <MomentScreen bar={false} top={back} scene={{ act: 'cup', options: { target: 'sky', party: false } }} title={t('progressSun.awardsTitle')} line={t('progressScreen.achievements.lockedBody')} ways={<PillButton onClick={() => router.push('/upgrade')}>{t('progressScreen.achievements.lockedAction')}</PillButton>} />
  }
  const profile = gamification.profile
  if (!profile) return null
  const visible = visibleProgressAchievements(profile.achievements)
  const earned = visible.filter((item) => item.isEarned)
  const open = visible.filter((item) => !item.isEarned)
  const near = open.filter((item) => item.progressCurrent != null && item.progressTarget != null)
  const rest = open.filter((item) => !near.includes(item))
  return (
    <PageScreen top={back} talk scene={{ act: 'perch', options: { target: 'lane', x: Math.max(0.06, Math.min(1, gamification.xpProgress / 100)), size: 0.5, looks: [['lane', 0.5, 0.5], ['medal', 0.5, 0.5, 0], ['medal', 0.5, 0.5, 2]] } }}>
      <BigTitle level={2}>{`${t('progressSun.levelWord', { level: profile.level })}|${t(getGamificationLevelTitleKey(profile.level))}`}</BigTitle>
      <Space size="large" />
      <Space size="small" />
      <View accessible accessibilityRole="progressbar" accessibilityLabel={t('progressScreen.achievements.xpProgress')} accessibilityValue={{ min: 0, max: 100, now: Math.round(gamification.xpProgress) }}>
        <Lane progress={gamification.xpProgress} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
          <Text style={[kitType.note, { color: tokens.fg3 }]}>{t('progressScreen.achievements.xp', { current: profile.totalXp, next: profile.xpForNextLevel })}</Text>
          <Text style={[kitType.note, { color: tokens.fg3 }]}>{t('progressSun.levelWord', { level: profile.level + 1 })}</Text>
        </View>
      </View>
      {earned.length === 0
        ? <><Space size="large" /><Caption>{t('progressScreen.achievements.empty')}</Caption><Space size="small" /><PillButton onClick={() => router.navigate('/(tabs)')}>{t('progressScreen.achievements.emptyAction')}</PillButton></>
        : <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 48 }}>{earned.map((item, index) => <Medal index={index} key={item.id} achievement={item} name={t(`gamification.achievements.${item.id}.name`)} description={t(`gamification.achievements.${item.id}.description`)} />)}</View>}
      <OpenRows items={near} near />
      <OpenRows items={rest} near={false} />
      <Space size="small" />
      <Caption>{`${earned.length} / ${visible.length}`}</Caption>
    </PageScreen>
  )
}

const styles = StyleSheet.create({
  lane: { height: 4, borderRadius: 2, marginRight: 16 },
})
