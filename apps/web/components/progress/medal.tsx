import type { CSSProperties } from 'react'
import { useTranslations } from 'next-intl'
import { achievementArt } from '@orbit/shared/utils'
import type { Achievement } from '@orbit/shared/types/gamification'
import { AchievementGlyph } from '@/components/gamification/achievement-glyph'

function inkOf(iconKey: string): CSSProperties {
  const ink = achievementArt(iconKey).ink
  return { '--a': `var(--medal-${ink}-light)`, '--b': `var(--medal-${ink}-deep)` } as CSSProperties
}

/** An earned achievement: a round mark in two flat tones with its name and what it was for below. */
export function Medal({ achievement, name, description }: Readonly<{ achievement: Pick<Achievement, 'iconKey'>; name: string; description: string }>) {
  const t = useTranslations()
  return (
    <fieldset className="min-w-0 k-medal" aria-label={t('progressScreen.achievements.earnedState', { name })} style={inkOf(achievement.iconKey)} data-scene="medal">
      <i aria-hidden="true"><AchievementGlyph iconKey={achievement.iconKey} size={24} color="currentColor" /></i>
      <b>{name}</b>
      <small>{description}</small>
    </fieldset>
  )
}

/** The mark of a medal at the end of a row. One that is not earned yet is an open ring. */
export function MedalMark({ iconKey, earned, name }: Readonly<{ iconKey: string; earned: boolean; name: string }>) {
  const t = useTranslations()
  return (
    <span role="img" className={earned ? 'k-mark' : 'k-mark k-open'} style={earned ? inkOf(iconKey) : undefined} data-state={earned ? 'earned' : 'unearned'}
      aria-label={t(earned ? 'progressScreen.achievements.earnedState' : 'progressScreen.achievements.unearnedState', { name })}>
      <AchievementGlyph iconKey={iconKey} size={20} color="currentColor" />
    </span>
  )
}
