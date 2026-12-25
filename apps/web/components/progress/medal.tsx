import type { CSSProperties } from 'react'
import { useTranslations } from 'next-intl'
import { achievementArt, type AchievementInk } from '@orbit/shared/utils'
import type { Achievement } from '@orbit/shared/types/gamification'
import { AchievementGlyph } from '@/components/gamification/achievement-glyph'

const INKS: Record<AchievementInk, CSSProperties> = {
  blue: { '--a': '#4F7FE0', '--b': '#3F69C2' } as CSSProperties,
  orange: { '--a': '#D9642A', '--b': '#B84E1B' } as CSSProperties,
  yellow: { '--a': '#B98306', '--b': '#9A6C04' } as CSSProperties,
  green: { '--a': '#3F8F61', '--b': '#32774F' } as CSSProperties,
  purple: { '--a': '#8164D8', '--b': '#6A4FBE' } as CSSProperties,
}

/** An earned achievement: a round mark in two flat tones with its name and what it was for below. */
export function Medal({ achievement, name, description }: Readonly<{ achievement: Pick<Achievement, 'iconKey'>; name: string; description: string }>) {
  const t = useTranslations()
  return (
    <fieldset className="min-w-0 k-medal" aria-label={t('progressScreen.achievements.earnedState', { name })} style={INKS[achievementArt(achievement.iconKey).ink]} data-scene="medal">
      <i aria-hidden="true"><AchievementGlyph iconKey={achievement.iconKey} size={24} color="currentColor" /></i>
      <b>{name}</b>
      <small>{description}</small>
    </fieldset>
  )
}
