import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { MARK_WHITE, MEDAL_INKS } from '@orbit/shared/theme'
import { achievementArt } from '@orbit/shared/utils'
import type { Achievement } from '@orbit/shared/types/gamification'
import { AchievementGlyph } from '@/components/gamification/achievement-glyph'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { kitType } from '@/lib/theme'

const THREE_COLUMNS = 472

/** An earned achievement: a round mark in two flat tones with its name and what it was for below. */
export function Medal({ achievement, name, description, index }: Readonly<{ index: number; achievement: Pick<Achievement, 'iconKey'>; name: string; description: string }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('medal', index)
  const { width, fontScale } = useWindowDimensions()
  const { light, deep } = MEDAL_INKS[achievementArt(achievement.iconKey).ink]
  return (
    <View accessible testID="achievement-medal" accessibilityLabel={`${t('progressScreen.achievements.earnedState', { name })}. ${description}`} style={[styles.medal, { width: width / fontScale < THREE_COLUMNS ? '50%' : '33.33%' }]}>
      <View ref={anchor} collapsable={false} style={[styles.mark, { backgroundColor: deep }]}><View style={[styles.half, { backgroundColor: light }]} /><AchievementGlyph iconKey={achievement.iconKey} size={24} color={MARK_WHITE} /></View>
      <Text style={[kitType.note, styles.name, { color: tokens.fg2 }]}>{name}</Text>
      <Text style={[kitType.note, styles.why, { color: tokens.fg3 }]}>{description}</Text>
    </View>
  )
}

/** The mark of a medal at the end of a row. One that is not earned yet is an open ring. */
export function MedalMark({ iconKey, earned, name }: Readonly<{ iconKey: string; earned: boolean; name: string }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const { light, deep } = MEDAL_INKS[achievementArt(iconKey).ink]
  return (
    <View accessible accessibilityRole="image" testID={`medal-mark-${earned ? 'earned' : 'unearned'}`}
      accessibilityLabel={t(earned ? 'progressScreen.achievements.earnedState' : 'progressScreen.achievements.unearnedState', { name })}
      style={[styles.small, earned ? { backgroundColor: deep } : { borderWidth: 1.5, borderColor: tokens.trackEmpty }]}>
      {earned ? <View style={[styles.half, { backgroundColor: light }]} /> : null}
      <AchievementGlyph iconKey={iconKey} size={20} color={earned ? MARK_WHITE : tokens.fg3} />
    </View>
  )
}

const styles = StyleSheet.create({
  small: { width: 32, height: 32, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  medal: { alignItems: 'center', gap: 12, paddingBottom: 32 },
  mark: { width: 52, height: 52, borderRadius: 26, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  half: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '50%' },
  name: { textAlign: 'center' },
  why: { textAlign: 'center', fontSize: 12, lineHeight: 16, marginTop: -8, paddingHorizontal: 4 },
})
