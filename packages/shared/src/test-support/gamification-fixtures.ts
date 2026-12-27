import { createMockAchievement, createMockGamificationProfile } from '../__tests__/factories'
import type { GamificationProfile, StreakInfo } from '../types/gamification'

export function makeAdeptGamificationProfile(
  overrides: Partial<GamificationProfile> = {},
): GamificationProfile {
  return createMockGamificationProfile({
    level: 5,
    levelTitle: 'Adept',
    xpForCurrentLevel: 400,
    xpForNextLevel: 600,
    xpToNextLevel: 100,
    achievementsEarned: 2,
    achievementsTotal: 3,
    achievements: [
      createMockAchievement({
        id: 'a-1',
        name: 'First Steps',
        description: 'Create your first habit',
        category: 'GettingStarted',
        rarity: 'Common',
        xpReward: 50,
        iconKey: 'star',
        isEarned: true,
        earnedAtUtc: '2025-01-01T00:00:00Z',
      }),
      createMockAchievement({
        id: 'a-2',
        name: '7-Day Streak',
        description: 'Complete 7 days in a row',
        category: 'Consistency',
        rarity: 'Uncommon',
        xpReward: 100,
        iconKey: 'flame',
        isEarned: true,
        earnedAtUtc: '2025-01-10T00:00:00Z',
      }),
      createMockAchievement({
        id: 'a-3',
        name: 'Goal Setter',
        description: 'Create your first goal',
        category: 'Goals',
        rarity: 'Common',
        xpReward: 50,
        iconKey: 'target',
        isEarned: false,
        earnedAtUtc: null,
      }),
    ],
    userAchievements: [
      { achievementId: 'a-1', earnedAtUtc: '2025-01-01T00:00:00Z' },
      { achievementId: 'a-2', earnedAtUtc: '2025-01-10T00:00:00Z' },
    ],
    nextReward: {
      nextLevel: 6,
      nextLevelTitle: 'Pilot',
      xpToNextLevel: 100,
      proTeaser: null,
    },
    ...overrides,
  })
}

export function makeSampleStreakInfo(overrides: Partial<StreakInfo> = {}): StreakInfo {
  return {
    currentStreak: 7,
    longestStreak: 14,
    lastActiveDate: '2025-01-15',
    freezesUsedThisMonth: 1,
    freezesAvailable: 2,
    maxFreezesPerMonth: 3,
    isFrozenToday: false,
    recentFreezeDates: ['2025-01-05'],
    streakFreezesAccumulated: 2,
    maxStreakFreezesAccumulated: 3,
    daysUntilNextFreeze: 0,
    freezesAvailableToUse: 2,
    canEarnMore: true,
    isRepairAvailable: false,
    ...overrides,
  }
}
