import { describe, expect, it } from 'vitest'
import type { Achievement } from '../types/gamification'
import type { Goal } from '../types/goal'
import en from '../i18n/en.json'
import {
  ACHIEVEMENT_ART,
  achievementArt,
  buildGoalMovePositions,
  deriveStreakRepairState,
  filterProgressGoals,
  getGamificationLevelTitleKey,
  getStreakRepairErrorMessageKey,
  splitProgressAchievements,
  getProgressGoalLabelKey,
  formatStreakDate,
  formatStreakRepairDates,
} from '../utils/progress'

function goal(id: string, status: Goal['status'], position: number): Goal {
  return {
    id,
    title: id,
    description: null,
    targetValue: 10,
    currentValue: 2,
    unit: 'days',
    status,
    deadline: null,
    position,
    createdAtUtc: '2026-08-01T00:00:00Z',
    completedAtUtc: null,
    progressPercentage: 20,
    linkedHabits: [],
  }
}

function achievement(id: string, category: string): Achievement {
  return {
    id,
    name: id,
    description: id,
    category,
    rarity: 'Common',
    xpReward: 10,
    iconKey: 'target',
    isEarned: false,
    earnedAtUtc: null,
  }
}

describe('progress surface models', () => {
  const goals = [goal('a', 'Active', 0), goal('b', 'Completed', 1), goal('c', 'Abandoned', 2)]

  it('names completed and abandoned goals and formats repair dates for the locale', () => {
    expect(getProgressGoalLabelKey(goals[1]!)).toBe('goals.status.completed')
    expect(getProgressGoalLabelKey(goals[2]!)).toBe('goals.status.abandoned')
    expect(getProgressGoalLabelKey({ ...goals[0]!, progressPercentage: 100 })).toBe('progressScreen.goals.targetReached')
    const first = formatStreakDate('2026-08-27', 'en-US')
    const second = formatStreakDate('2026-08-28', 'en-US')
    expect(formatStreakRepairDates(['2026-08-27', '2026-08-28'], 'en-US')).toBe(`${first} and ${second}`)
  })

  it('filters one list into the four decided views', () => {
    expect(filterProgressGoals(goals, 'all')).toHaveLength(3)
    expect(filterProgressGoals(goals, 'active').map((item) => item.id)).toEqual(['a'])
    expect(filterProgressGoals(goals, 'completed').map((item) => item.id)).toEqual(['b'])
    expect(filterProgressGoals(goals, 'abandoned').map((item) => item.id)).toEqual(['c'])
  })

  it('writes positions for the entire unfiltered list', () => {
    expect(buildGoalMovePositions(goals, 'c', 0)).toEqual([
      { id: 'c', position: 0 },
      { id: 'a', position: 1 },
      { id: 'b', position: 2 },
    ])
  })

  it('keeps only a confirmed single-day repair offer with a valid API date', () => {
    const now = new Date('2026-08-28T15:00:00Z')
    expect(deriveStreakRepairState({
      streak: {
        currentStreak: 0,
        longestStreak: 4,
        lastActiveDate: null,
        isRepairAvailable: true,
        repairDate: '2026-08-27',
      },
      freezesAvailable: 2,
      banked: 2,
      ceiling: 3,
      now,
      accountTimeZone: 'America/Sao_Paulo',
    })).toMatchObject({ dates: ['2026-08-27'], count: 1, canRepair: true, gapUnavailable: false })
    expect(deriveStreakRepairState({
      streak: {
        currentStreak: 0,
        longestStreak: 4,
        lastActiveDate: null,
        isRepairAvailable: true,
        repairDate: 'not-a-date',
      },
      freezesAvailable: 2,
      banked: 2,
      ceiling: 3,
      now,
      accountTimeZone: 'America/Sao_Paulo',
    })).toMatchObject({ dates: [], count: 0, canRepair: false })
  })

  it('leaves a restarted multi-day gap read-only', () => {
    const now = new Date('2026-08-28T15:00:00Z')
    expect(deriveStreakRepairState({
      streak: {
        currentStreak: 1,
        longestStreak: 4,
        lastActiveDate: '2026-08-28',
        isRepairAvailable: false,
        repairDate: null,
      },
      freezesAvailable: 2,
      banked: 2,
      ceiling: 3,
      now,
      accountTimeZone: 'America/Sao_Paulo',
    })).toMatchObject({ dates: [], count: 0, canRepair: false, showGap: true, gapUnavailable: true })
  })

  it('does not report a gap without the restart signal', () => {
    const now = new Date('2026-08-28T15:00:00Z')
    expect(deriveStreakRepairState({
      streak: {
        currentStreak: 4,
        longestStreak: 9,
        lastActiveDate: null,
        isRepairAvailable: false,
        repairDate: null,
      },
      freezesAvailable: 2,
      banked: 2,
      ceiling: 3,
      now,
      accountTimeZone: 'America/Sao_Paulo',
    })).toMatchObject({ dates: [], showGap: false, gapUnavailable: false })
  })

  it('maps streak repair rate limiting separately from other failures', () => {
    expect(getStreakRepairErrorMessageKey(429)).toBe('progressScreen.streak.repairRateLimited')
    expect(getStreakRepairErrorMessageKey(500)).toBe('progressScreen.streak.repairError')
  })

  it('hides the retired social achievement categories', () => {
    const { earned, near, rest, total } = splitProgressAchievements([
      achievement('start', 'GettingStarted'),
      achievement('friends', 'Social'),
      achievement('share', 'Sharing'),
      achievement('together', 'Together'),
    ])
    expect([...earned, ...near, ...rest].map((item) => item.id)).toEqual(['start'])
    expect(total).toBe(1)
  })

  it('splits the achievements in earned, counted and open, in their own order', () => {
    const base = achievement('base', 'GettingStarted')
    const { earned, near, rest, total } = splitProgressAchievements([
      { ...base, id: 'open', isEarned: false, progressCurrent: null, progressTarget: null },
      { ...base, id: 'counted', isEarned: false, progressCurrent: 0, progressTarget: 5 },
      { ...base, id: 'earned', isEarned: true, progressCurrent: 5, progressTarget: 5 },
      { ...base, id: 'no-target', isEarned: false, progressCurrent: 2, progressTarget: null },
    ])
    expect([earned, near, rest].map((group) => group.map((item) => item.id))).toEqual([['earned'], ['counted'], ['open', 'no-target']])
    expect(total).toBe(4)
  })

  it('gives each achievement its own icon, as the drawing has it', () => {
    expect(achievementArt('first_orbit')).toEqual({ glyph: 'rocket', ink: 'blue' })
    expect(achievementArt('week_warrior')).toEqual({ glyph: 'calendarWeek', ink: 'yellow' })
    expect(achievementArt('early_bird').glyph).toBe('sunrise')
    expect(achievementArt('night_owl').glyph).toBe('moon')
    const glyphs = Object.values(ACHIEVEMENT_ART).map(({ glyph }) => glyph)
    expect(new Set(glyphs).size).toBe(glyphs.length)
  })

  it('knows every achievement that the page can show', () => {
    const hidden = ['first_cheer', 'first_friend', 'squad_goals', 'cheerleader', 'show_off', 'year_in_review', 'team_player', 'mission_accomplished', 'battle_buddy']
    const named = Object.keys(en.gamification.achievements).filter((id) => !hidden.includes(id))
    expect(new Set(Object.keys(ACHIEVEMENT_ART))).toEqual(new Set(named))
  })

  it('shows a star for an achievement of a newer API', () => {
    expect(achievementArt('unknown_future_key').glyph).toBe('star')
    expect(achievementArt('constructor').glyph).toBe('star')
  })

  it('keeps the level 10 title while numeric levels continue', () => {
    expect(getGamificationLevelTitleKey(1)).toBe('progressScreen.achievements.levelTitles.starter')
    expect(getGamificationLevelTitleKey(10)).toBe('progressScreen.achievements.levelTitles.legend')
    expect(getGamificationLevelTitleKey(14)).toBe('progressScreen.achievements.levelTitles.legend')
  })
})

it.each(['en', 'pt-BR'])('formats streak repair dates without ListFormat in %s', (locale) => {
  const dates = ['2026-08-27', '2026-08-28', '2026-08-29']
  const [first, second, third] = dates.map((date) => formatStreakDate(date, locale))
  const expected = locale === 'pt-BR' ? `${first}, ${second} e ${third}` : `${first}, ${second}, and ${third}`
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'ListFormat')!
  Reflect.deleteProperty(Intl, 'ListFormat')
  try {
    expect(formatStreakRepairDates([], locale)).toBe('')
    expect(formatStreakRepairDates(dates.slice(0, 1), locale)).toBe(first)
    expect(formatStreakRepairDates(dates.slice(0, 2), locale)).toBe(`${first} ${locale === 'pt-BR' ? 'e' : 'and'} ${second}`)
    expect(formatStreakRepairDates(dates, locale)).toBe(expected)
  } finally {
    Object.defineProperty(Intl, 'ListFormat', descriptor)
  }
})
