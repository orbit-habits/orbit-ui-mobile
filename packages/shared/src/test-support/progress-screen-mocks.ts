import { vi } from 'vitest'

export function createProgressScreenDataMocks() {
  return {
    create: { mutateAsync: vi.fn().mockResolvedValue({ id: 'goal-created' }), isPending: false },
    retrospectiveHook: vi.fn(),
    gamificationEnabled: vi.fn(),
    useRealRepair: false,
    repairRequest: vi.fn(),
    repair: { mutate: vi.fn(), isPending: false, isError: false, error: null as { status?: number } | Error | null },
    reorder: { mutate: vi.fn(), isPending: false, isError: false },
    updateStatus: { mutate: vi.fn(), isPending: false },
    account: {
      profile: {
        timeZone: 'America/Sao_Paulo',
        canViewGamification: true,
        hasProAccess: true,
        currentStreak: 4,
        longestStreak: 9,
        totalXp: 150,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    },
    goals: {
      data: { allGoals: [] as Record<string, unknown>[] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    },
    gamification: {
      profile: {
        totalXp: 150,
        level: 2,
        levelTitle: 'Explorer',
        xpForCurrentLevel: 100,
        xpForNextLevel: 200,
        xpToNextLevel: 50,
        achievementsEarned: 0,
        achievementsTotal: 0,
        achievements: [] as Record<string, unknown>[],
        userAchievements: [],
        currentStreak: 4,
        longestStreak: 9,
        lastActiveDate: null as string | null,
        isPro: true,
        achievementsLocked: false,
        nextReward: {
          nextLevel: 3,
          nextLevelTitle: 'Navigator',
          xpToNextLevel: 50,
          proTeaser: null as string | null,
        },
      },
      xpProgress: 50,
      isLoading: false,
      isError: false,
      error: { status: 500, data: { error: 'Server error', errorCode: 'INTERNAL_SERVER_ERROR' } },
      refetch: vi.fn(),
    },
    retrospective: {
      data: {
        period: 'month',
        metrics: {
          completionRate: 75,
          totalCompletions: 18,
          totalScheduled: 24,
          activeDays: 12,
          periodDays: 30,
          currentStreak: 4,
          bestStreak: 9,
          badHabitSlips: 0,
          weeklyConsistency: [10, 20, 30, 80, 50, 60, 70],
          topHabits: [{
            name: 'Read',
            emoji: null as string | null,
            completionRate: 90,
            completedCount: 9,
            scheduledCount: 10,
            isOneTime: false,
            habitId: undefined as string | null | undefined,
          }],
          needsAttention: [],
        },
        narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
        fromCache: false,
      },
      isLoading: false,
      isError: false,
      error: null as { status?: number; data: { errorCode: string } } | null,
      refetch: vi.fn(),
    },
    freeze: {
      streakInfo: {
        currentStreak: 4,
        longestStreak: 9,
        lastActiveDate: null as string | null,
        firstEligibleDate: undefined as string | null | undefined,
        freezesUsedThisMonth: 1,
        freezesAvailable: 2,
        maxFreezesPerMonth: 3,
        isFrozenToday: false,
        recentFreezeDates: [] as string[],
        streakFreezesAccumulated: 2,
        maxStreakFreezesAccumulated: 3,
        daysUntilNextFreeze: 3,
        freezesAvailableToUse: 2,
        canEarnMore: true,
        isRepairAvailable: false,
        repairDate: null as string | null,
        repairableGapDates: undefined as string[] | undefined,
        lastFreezeCoveredDate: null as string | null,
        freezeBankRemaining: null as number | null,
      },
      streakQuery: { isError: false, data: null as object | null, refetch: vi.fn() },
      isFrozenToday: false,
      freezesAvailable: 2,
      streakFreezesAccumulated: 2,
      maxStreakFreezesAccumulated: 3,
      freezesUsedThisMonth: 1,
      maxFreezesPerMonth: 3,
      daysUntilNextFreeze: 3,
    },
    streakSnapshotZones: null as Set<string> | null,
    usePortugueseCatalog: false,
  }
}

export type ProgressScreenDataMocks = ReturnType<typeof createProgressScreenDataMocks>

export function resetProgressScreenDataMocks(mocks: ProgressScreenDataMocks) {
  mocks.useRealRepair = false
  mocks.usePortugueseCatalog = false
  mocks.account.profile.timeZone = 'America/Sao_Paulo'
  vi.clearAllMocks()
  for (const query of [mocks.account, mocks.goals, mocks.gamification]) {
    query.isLoading = false
    query.isError = false
  }
  mocks.gamification.error = {
    status: 500,
    data: { error: 'Server error', errorCode: 'INTERNAL_SERVER_ERROR' },
  }
  Object.assign(mocks.account.profile, { currentStreak: 4, longestStreak: 9, totalXp: 150 })
  Object.assign(mocks.gamification.profile, { currentStreak: 4, longestStreak: 9, totalXp: 150, achievementsEarned: 0 })
  mocks.account.profile.canViewGamification = true
  mocks.account.profile.hasProAccess = true
  mocks.goals.data.allGoals = []
  mocks.gamification.profile.achievements = []
  mocks.freeze.isFrozenToday = false
  Object.assign(mocks.freeze.streakInfo, {
    currentStreak: 4,
    recentFreezeDates: [],
    firstEligibleDate: undefined,
    lastActiveDate: null,
    isRepairAvailable: false,
    repairDate: null,
    repairableGapDates: undefined,
    lastFreezeCoveredDate: null,
    freezeBankRemaining: null,
    streakFreezesAccumulated: 2,
    maxStreakFreezesAccumulated: 3,
    daysUntilNextFreeze: 3,
  })
  delete (mocks.freeze.streakInfo as typeof mocks.freeze.streakInfo & { lastFreezeCoveredOrigin?: string | null }).lastFreezeCoveredOrigin
  mocks.freeze.streakQuery.isError = false
  mocks.freeze.streakQuery.data = null
  mocks.freeze.freezesAvailable = 2
  mocks.freeze.streakFreezesAccumulated = 2
  mocks.freeze.maxStreakFreezesAccumulated = 3
  mocks.freeze.daysUntilNextFreeze = 3
  mocks.repair.isError = false
  mocks.repair.error = null
  mocks.reorder.isPending = false
  mocks.reorder.isError = false
  mocks.streakSnapshotZones = null
  mocks.retrospective.isLoading = false
  mocks.retrospective.isError = false
  mocks.retrospective.error = null
  mocks.retrospective.data.metrics.activeDays = 12
  mocks.retrospective.data.metrics.totalCompletions = 18
  mocks.retrospective.data.metrics.weeklyConsistency = [10, 20, 30, 80, 50, 60, 70]
  mocks.retrospective.data.metrics.topHabits = [{
    name: 'Read',
    emoji: null as string | null,
    completionRate: 90,
    completedCount: 9,
    scheduledCount: 10,
    isOneTime: false,
    habitId: undefined,
  }]
}
