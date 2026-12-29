import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
import type { GamificationCard } from '@orbit/shared/types/chat'
import { gamificationStreakPresentation } from '@orbit/shared/chat/gamification-card-core'
import { DayStrip } from '@/components/progress/streak-strip'
import { StreakFacts } from '@/components/progress/streak-facts'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import { StreakFigure } from './streak-figure'

export function GamificationStreak({ streak, read, showHeading }: Readonly<{ streak: NonNullable<GamificationCard['state']['streak']>; read: GamificationCard['read']; showHeading: boolean }>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const presentation = gamificationStreakPresentation(streak, read, i18n.language, t)
  return <View style={{ minWidth: 0, gap: 16 }}>
    {showHeading ? <Text accessibilityRole="header" style={{ fontSize: 16, fontFamily: 'Geist_500Medium', color: tokens.fg1 }}>{t('progressScreen.sections.streak')}</Text> : null}
    <StreakFigure currentStreak={streak.currentStreak} tokens={tokens} />
    <DayStrip days={presentation.days} words={{ ...presentation.dayWords, 'not-scheduled': presentation.dayWords.notScheduled }} label={presentation.stripLabel} />
    <StreakFacts {...presentation.freeze} />
  </View>
}
