import { describe, expect, it } from 'vitest'
import {
  calculateXpProgress,
  deriveGamificationProfileState,
  deriveStreakFreezeState,
  detectCrossedStreakMilestones,
  detectGamificationMilestones,
  getAchievementsByCategory,
  getEarnedAchievements,
  getLockedAchievements,
  getStreakTierLabelKey,
  isShareableAchievement,
  SHAREABLE_ACHIEVEMENT_RARITIES,
} from '../utils/gamification-selectors'
import type { Achievement } from '../types/gamification'
import {
  makeAdeptGamificationProfile as makeProfile,
  makeSampleStreakInfo as makeStreakInfo,
} from '../test-support/gamification-fixtures'
import { createMockProfile } from './factories'

describe('getStreakTierLabelKey', () => {
  it('maps streak length to the tier i18n key at each threshold', () => {
    expect(getStreakTierLabelKey(0)).toBe('streakDisplay.detail.tierNormal')
    expect(getStreakTierLabelKey(6)).toBe('streakDisplay.detail.tierNormal')
    expect(getStreakTierLabelKey(7)).toBe('streakDisplay.detail.tierSteady')
    expect(getStreakTierLabelKey(29)).toBe('streakDisplay.detail.tierSteady')
    expect(getStreakTierLabelKey(30)).toBe('streakDisplay.detail.tierStrong')
    expect(getStreakTierLabelKey(99)).toBe('streakDisplay.detail.tierStrong')
    expect(getStreakTierLabelKey(100)).toBe('streakDisplay.detail.tierLegendary')
    expect(getStreakTierLabelKey(365)).toBe('streakDisplay.detail.tierLegendary')
  })
})

describe('gamification-selectors', () => {
  it('calculates xp progress', () => {
    expect(calculateXpProgress(makeProfile())).toBe(50)
    expect(calculateXpProgress(makeProfile({ xpForCurrentLevel: 1000, xpForNextLevel: 1000 }))).toBe(100)
    expect(calculateXpProgress(null)).toBe(0)
  })

  it('returns earned achievements sorted by most recent', () => {
    const earned = getEarnedAchievements(makeProfile())
    expect(earned).toHaveLength(2)
    expect(earned[0]?.id).toBe('a-2')
    expect(earned[1]?.id).toBe('a-1')
  })

  it('returns locked achievements', () => {
    const locked = getLockedAchievements(makeProfile())
    expect(locked).toHaveLength(1)
    expect(locked[0]?.id).toBe('a-3')
  })

  it('groups achievements by category', () => {
    const groups = getAchievementsByCategory(makeProfile())
    expect(groups.map((group) => group.key)).toEqual(['GettingStarted', 'Consistency', 'Goals'])
  })

  it('orders the appended Social, Sharing, and Together categories after the originals', () => {
    const make = (id: string, category: string): Achievement => ({
      id,
      name: id,
      description: id,
      category,
      rarity: 'Common',
      xpReward: 50,
      iconKey: 'star',
      isEarned: false,
      earnedAtUtc: null,
    })
    const profile = makeProfile({
      achievements: [
        make('together-1', 'Together'),
        make('social-1', 'Social'),
        make('sharing-1', 'Sharing'),
        make('start-1', 'GettingStarted'),
      ],
    })

    const groups = getAchievementsByCategory(profile)

    expect(groups.map((group) => group.key)).toEqual([
      'GettingStarted',
      'Social',
      'Sharing',
      'Together',
    ])
  })

  it('derives the combined gamification profile state', () => {
    const derived = deriveGamificationProfileState(makeProfile())
    expect(derived.xpProgress).toBe(50)
    expect(derived.earnedAchievements.map((achievement) => achievement.id)).toEqual(['a-2', 'a-1'])
    expect(derived.lockedAchievements.map((achievement) => achievement.id)).toEqual(['a-3'])
    expect(derived.achievementsByCategory.map((group) => group.key)).toEqual([
      'GettingStarted',
      'Consistency',
      'Goals',
    ])
  })

  it('detects level-ups and new achievements against prior profile state', () => {
    const next = detectGamificationMilestones(
      makeProfile(),
      4,
      new Set(['a-1']),
      null,
    )

    expect(next.leveledUp).toBe(true)
    expect(next.newLevel).toBe(5)
    expect(next.newAchievements.map((achievement) => achievement.id)).toEqual(['a-2'])
    expect(Array.from(next.currentEarnedAchievementIds)).toEqual(['a-1', 'a-2'])
  })

  it('suppresses a repeated level-up once that level was acknowledged', () => {
    const next = detectGamificationMilestones(
      makeProfile(),
      4,
      new Set(['a-1']),
      5,
    )

    expect(next.leveledUp).toBe(false)
    expect(next.newLevel).toBeNull()
  })

  it('derives streak freeze state from streak info', () => {
    expect(deriveStreakFreezeState(makeStreakInfo(), null, '2025-01-16')).toMatchObject({
      freezesAvailable: 2,
      isFrozenToday: false,
      hasCompletedToday: false,
      currentStreak: 7,
      canFreeze: true,
      streakFreezesAccumulated: 2,
      maxStreakFreezesAccumulated: 3,
      canEarnMore: true,
    })
  })

  it.each([null, undefined, { currentStreak: 4 }])('keeps the bank empty without streak bank data: %s', (streakInfo) => {
    const profile = createMockProfile({ streakFreezesAvailable: 3, currentStreak: 4 })
    expect(
      deriveStreakFreezeState(streakInfo, profile, '2025-01-16'),
    ).toMatchObject({
      freezesAvailable: 0,
      isFrozenToday: false,
      hasCompletedToday: false,
      currentStreak: 4,
      canFreeze: false,
      streakFreezesAccumulated: 0,
    })
  })

  it('disallows freezes when the user already completed today', () => {
    expect(
      deriveStreakFreezeState(makeStreakInfo({ lastActiveDate: '2025-01-16' }), null, '2025-01-16').canFreeze,
    ).toBe(false)
  })

  it('caps freezesAvailable by monthly usage limit', () => {
    const state = deriveStreakFreezeState(
      makeStreakInfo({
        streakFreezesAccumulated: 3,
        freezesUsedThisMonth: 3,
        freezesAvailableToUse: 0,
      }),
      null,
      '2025-01-16',
    )
    expect(state.freezesAvailable).toBe(0)
    expect(state.hasReachedMonthlyLimit).toBe(true)
    expect(state.canFreeze).toBe(false)
  })

  it('reports canEarnMore=false when accumulated equals max', () => {
    const state = deriveStreakFreezeState(
      makeStreakInfo({
        streakFreezesAccumulated: 3,
        maxStreakFreezesAccumulated: 3,
        canEarnMore: false,
      }),
      null,
      '2025-01-16',
    )
    expect(state.canEarnMore).toBe(false)
  })
})

describe('isShareableAchievement', () => {
  it('treats Rare, Epic, and Legendary as shareable', () => {
    for (const rarity of SHAREABLE_ACHIEVEMENT_RARITIES) {
      expect(isShareableAchievement({ rarity })).toBe(true)
    }
  })

  it('treats the common tiers and unknown values as not shareable', () => {
    expect(isShareableAchievement({ rarity: 'Common' })).toBe(false)
    expect(isShareableAchievement({ rarity: 'Uncommon' })).toBe(false)
    expect(isShareableAchievement({ rarity: '' })).toBe(false)
  })
})

describe('detectCrossedStreakMilestones', () => {
  const thresholds = [7, 30, 100]

  it('returns each threshold crossed between previous and current', () => {
    expect(detectCrossedStreakMilestones(6, 7, thresholds)).toEqual([7])
    expect(detectCrossedStreakMilestones(5, 31, thresholds)).toEqual([7, 30])
  })

  it('is exclusive of previous and inclusive of current', () => {
    expect(detectCrossedStreakMilestones(7, 7, thresholds)).toEqual([])
    expect(detectCrossedStreakMilestones(29, 30, thresholds)).toEqual([30])
  })

  it('returns an empty list when nothing was crossed', () => {
    expect(detectCrossedStreakMilestones(8, 29, thresholds)).toEqual([])
  })

  it('returns an empty list when either value is null (first-load guard)', () => {
    expect(detectCrossedStreakMilestones(null, 30, thresholds)).toEqual([])
    expect(detectCrossedStreakMilestones(10, null, thresholds)).toEqual([])
    expect(detectCrossedStreakMilestones(null, null, thresholds)).toEqual([])
  })
})
