import type { ComponentType } from 'react'
import { achievementArt, type AchievementGlyphKey } from '@orbit/shared/utils'
import { ArrowBackUp, Award, CalendarCheck, CalendarMonth, CalendarWeek, Comet, Crown, Diamond, Flag, Flame, Heart, Infinity, ListChecks, Medal, Moon, MoonStars, Mountain, PlaneDeparture, Planet, Rocket, ShieldCheck, Checks, Star, Stars, Sun, Sunrise, Target, Telescope, TrendingUp, Trophy, Zap } from '@/components/ui/icons'

const GLYPHS: Record<AchievementGlyphKey, ComponentType<{ size?: number; strokeWidth?: number; color?: string }>> = {
  arrowBackUp: ArrowBackUp, award: Award, calendarCheck: CalendarCheck, calendarMonth: CalendarMonth, calendarWeek: CalendarWeek,
  comet: Comet, crown: Crown, diamond: Diamond, flag: Flag, flame: Flame,
  heart: Heart, infinity: Infinity, listChecks: ListChecks, medal: Medal, moon: Moon,
  moonStars: MoonStars, mountain: Mountain, planeDeparture: PlaneDeparture, planet: Planet, rocket: Rocket,
  shieldCheck: ShieldCheck, checks: Checks, star: Star, stars: Stars, sun: Sun,
  sunrise: Sunrise, target: Target, telescope: Telescope, trendingUp: TrendingUp, trophy: Trophy,
  zap: Zap,
}

/** The icon of an achievement. Each achievement has its own. */
export function AchievementGlyph({ iconKey, size, color }: Readonly<{ iconKey: string; size: number; color: string }>) {
  const Glyph = GLYPHS[achievementArt(iconKey).glyph]
  return <Glyph size={size} strokeWidth={2} color={color} />
}
