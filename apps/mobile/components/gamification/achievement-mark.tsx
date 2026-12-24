import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import type { AppTokensV2 } from '@/lib/theme'
import { AchievementGlyph } from './achievement-glyph'

export function AchievementMark({ achievement, name, tokens }: Readonly<{ achievement: { iconKey: string; isEarned: boolean }; name: string; tokens: AppTokensV2 }>) {
  const { t } = useTranslation()
  return <View accessibilityRole="image"
    accessibilityLabel={t(achievement.isEarned ? 'progressScreen.achievements.earnedState' : 'progressScreen.achievements.unearnedState', { name })}
    style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', ...(achievement.isEarned ? { backgroundColor: tokens.statusDone } : { borderColor: tokens.hairlineStrong, borderWidth: 1.5 }) }}
    testID={`achievement-mark-${achievement.isEarned ? 'earned' : 'unearned'}`}>
    <AchievementGlyph iconKey={achievement.iconKey} size={20} color={achievement.isEarned ? tokens.bg : tokens.fg3} />
  </View>
}
