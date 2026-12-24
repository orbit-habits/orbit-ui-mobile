import { useTranslations } from 'next-intl'
import { AchievementGlyph } from './achievement-glyph'

export function AchievementMark({ achievement, name }: Readonly<{ achievement: { iconKey: string; isEarned: boolean }; name: string }>) {
  const t = useTranslations()
  return <span role="img"
    aria-label={t(achievement.isEarned ? 'progressScreen.achievements.earnedState' : 'progressScreen.achievements.unearnedState', { name })}
    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full"
    data-state={achievement.isEarned ? 'earned' : 'unearned'}
    style={achievement.isEarned ? { background: 'var(--status-done)' } : { boxShadow: 'inset 0 0 0 1.5px var(--hairline-strong)' }}>
    <AchievementGlyph iconKey={achievement.iconKey} size={20} color={achievement.isEarned ? 'var(--bg)' : 'var(--fg-3)'} />
  </span>
}
