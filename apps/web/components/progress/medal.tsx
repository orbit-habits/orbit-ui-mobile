import type { CSSProperties } from 'react'
import { useTranslations } from 'next-intl'
import { achievementArt } from '@orbit/shared/utils'
import type { Achievement } from '@orbit/shared/types/gamification'
import type { MedalInk } from '@orbit/shared/theme'
import { AchievementGlyph } from '@/components/gamification/achievement-glyph'

const INK_TONES: Record<MedalInk, CSSProperties> = {
  blue: { '--a': 'var(--medal-blue-light)', '--b': 'var(--medal-blue-deep)' } as CSSProperties,
  orange: { '--a': 'var(--medal-orange-light)', '--b': 'var(--medal-orange-deep)' } as CSSProperties,
  yellow: { '--a': 'var(--medal-yellow-light)', '--b': 'var(--medal-yellow-deep)' } as CSSProperties,
  green: { '--a': 'var(--medal-green-light)', '--b': 'var(--medal-green-deep)' } as CSSProperties,
  purple: { '--a': 'var(--medal-purple-light)', '--b': 'var(--medal-purple-deep)' } as CSSProperties,
}

function inkOf(iconKey: string): CSSProperties {
  return INK_TONES[achievementArt(iconKey).ink]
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
