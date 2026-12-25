import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
import type { StreakCard as StreakCardData } from '@orbit/shared/types/chat'
import { buildProtectedDayLabels, getStreakTierLabelKey, buildStreakWeekDays, getGamificationLevelTitleKey, xpRequiredForLevel } from '@orbit/shared/utils'
import { DayStrip } from '@/components/dates/day-strip'
import { AchievementMark } from '@/components/gamification/achievement-mark'
import { useProfile } from '@/hooks/use-profile'
import { BlockFrame } from './read-block-frame'
import { CompactFigure } from './compact-figure'
import { FreezeBank } from '@/components/ui/freeze-bank'
import { useStreakFreeze } from '@/hooks/use-gamification'
import { formatReadWindow, readBlockWindow } from '@orbit/shared/chat/read-block-core'
import { liveBlockState } from '@orbit/shared/chat/live-block-state'
import { ProgressBar } from '@/components/ui/progress-bar'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export function StreakCard({ streakCard }: Readonly<{ streakCard: StreakCardData }>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { profile } = useProfile()
  const freeze = useStreakFreeze(null, profile?.timeZone ?? null)
  const liveStreak = streakCard
  const frameState = liveBlockState(freeze.streakQuery, { staleMessage: t('chat.liveBlock.stale'), onRefresh: () => { void freeze.streakQuery.refetch() } })
  const window = streakCard.read ? readBlockWindow(streakCard.read.scope) : null
  const asOf = window ? new Date(`${window.to}T12:00:00Z`) : new Date()
  const days = buildStreakWeekDays(liveStreak, liveStreak.currentStreak, liveStreak.isFrozenToday, asOf, 14, window ? 'UTC' : profile?.timeZone, liveStreak.firstEligibleDate)
  const words = {
    notScheduled: t('calendar.dayCell.notScheduled'),
    active: t('progressScreen.streak.active'), frozen: t('progressScreen.streak.frozen'),
    missed: t('progressScreen.streak.missed'), today: window ? formatReadWindow({ from: window.to, to: window.to }, i18n.language) : t('progressScreen.streak.today'),
  }
  const discs = (streakCard.achievementDiscs ?? streakCard.recentAchievements).slice(0, 6)
  const number = new Intl.NumberFormat(i18n.language)
  const currentLevelXp = xpRequiredForLevel(streakCard.level)
  return <View style={{ width: '100%' }}>
    <BlockFrame {...frameState} title={t('chat.streakCard.title')} count={null}
      body={<View style={{ gap: 8 }}><CompactFigure value={number.format(liveStreak.currentStreak)} unit={t('chat.readBlock.unit.days', { count: liveStreak.currentStreak })} /><DayStrip scope="account" days={days.map((day) => day.status)} labels={days.map((day) => new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(day.date))} words={words} label={t('chat.streakCard.days')} /><FreezeBank inSheet loadingLabel={!freeze.streakInfo ? t('progressScreen.loading') : undefined}
          banked={freeze.streakFreezesAccumulated} ceiling={freeze.maxStreakFreezesAccumulated} usedThisMonth={freeze.freezesUsedThisMonth}
          longestValue={streakCard.longestStreak} longestLabel={t('progressScreen.streak.longest')}
          tierValue={t(getStreakTierLabelKey(streakCard.currentStreak))} tierLabel={t('streakDisplay.detail.tierTileLabel')}
          daysTowardNext={Math.max(0, 7 - freeze.daysUntilNextFreeze)} earnRateDays={7}
          protectedDays={buildProtectedDayLabels(streakCard.recentFreezeDates, i18n.language, streakCard.isFrozenToday, profile?.timeZone ?? undefined)}
          words={{ ...words, legendLabel: t('progressScreen.streak.legend'), bankedLabel: t('progressScreen.streak.banked'), usedLabel: t('progressScreen.streak.used'),
            nextLabel: t('progressScreen.streak.next'), nextProgressLabel: t('progressScreen.streak.nextProgress'),
            nextFreezeProgress: t('progressScreen.streak.nextOf', { current: Math.max(0, 7 - freeze.daysUntilNextFreeze), total: 7 }),
            protectedLabel: t('progressScreen.streak.protectedDays'), protectedEmpty: t('progressScreen.streak.protectedEmpty'),
            protectedDay: t('progressScreen.streak.protected'), protectedToday: t('progressScreen.streak.protectedToday') }} /></View>}
      items={[
        { id: 'level', label: <View style={{ gap: 8 }}><Text style={{ color: tokens.fg1, fontSize: 14 }}>{t('progressScreen.achievements.level', { level: streakCard.level, title: t(getGamificationLevelTitleKey(streakCard.level)) })}</Text><ProgressBar value={streakCard.totalXp - currentLevelXp} max={streakCard.xpForNextLevel - currentLevelXp} label={t('progressScreen.achievements.xpProgress')} /></View>, control: <Text style={{ color: tokens.fg2, fontSize: 12 }}>{t('chat.streakCard.xp', { current: number.format(streakCard.totalXp), next: number.format(streakCard.xpForNextLevel) })}</Text> },
        ...discs.map((disc) => ({ id: disc.id, label: t(`gamification.achievements.${disc.id}.name`), control: <AchievementMark achievement={{ iconKey: disc.iconKey, isEarned: disc.earnedAt != null }} name={t(`gamification.achievements.${disc.id}.name`)} tokens={tokens} /> })),
      ]}
      actions={(
        <>
        {freeze.streakQuery.isError ? <Text accessibilityRole="alert" style={{ color: tokens.statusBadText, fontSize: 14 }}>{t('chat.liveBlock.error')}</Text> : null}
        </>
      )} />
  </View>
}
