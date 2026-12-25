import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { achievementArt, type AchievementInk } from '@orbit/shared/utils'
import type { Achievement } from '@orbit/shared/types/gamification'
import { AchievementGlyph } from '@/components/gamification/achievement-glyph'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { kitType } from '@/lib/theme'

const INKS: Record<AchievementInk, readonly [string, string]> = {
  blue: ['#4F7FE0', '#3F69C2'],
  orange: ['#D9642A', '#B84E1B'],
  yellow: ['#B98306', '#9A6C04'],
  green: ['#3F8F61', '#32774F'],
  purple: ['#8164D8', '#6A4FBE'],
}

const THREE_COLUMNS = 472

/** An earned achievement: a round mark in two flat tones with its name and what it was for below. */
export function Medal({ achievement, name, description, index }: Readonly<{ index: number; achievement: Pick<Achievement, 'iconKey'>; name: string; description: string }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('medal', index)
  const { width, fontScale } = useWindowDimensions()
  const [light, deep] = INKS[achievementArt(achievement.iconKey).ink]
  return (
    <View accessible accessibilityLabel={`${t('progressScreen.achievements.earnedState', { name })}. ${description}`} style={[styles.medal, { width: width / fontScale < THREE_COLUMNS ? '50%' : '33.33%' }]}>
      <View ref={anchor} collapsable={false} style={[styles.mark, { backgroundColor: deep }]}><View style={[styles.half, { backgroundColor: light }]} /><AchievementGlyph iconKey={achievement.iconKey} size={24} color="#fff" /></View>
      <Text style={[kitType.note, styles.name, { color: tokens.fg2 }]}>{name}</Text>
      <Text style={[kitType.note, styles.why, { color: tokens.fg3 }]}>{description}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  medal: { alignItems: 'center', gap: 12, paddingBottom: 32 },
  mark: { width: 52, height: 52, borderRadius: 26, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  half: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '50%' },
  name: { textAlign: 'center' },
  why: { textAlign: 'center', fontSize: 12, lineHeight: 16, marginTop: -8, paddingHorizontal: 4 },
})
