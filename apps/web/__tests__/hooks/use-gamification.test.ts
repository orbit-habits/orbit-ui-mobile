import { useAuthStore } from '@/stores/auth-store'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { API } from '@orbit/shared/api'
import { gamificationKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import {
  useGamificationProfile,
  useRepairStreak,
  useStreakInfo,
  useStreakFreeze,
} from '@/hooks/use-gamification'
import type { GamificationProfile, StreakInfo } from '@orbit/shared/types/gamification'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'

const mockFetch = vi.fn()
const cookieRef = vi.hoisted(() => ({ accountId: 'account-a' }))

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken(cookieRef.accountId) } : undefined) }),
}))

function answerRead(body: unknown, status = 200) {
  mockFetch.mockImplementation(() => Promise.resolve(Response.json(body, { status })))
}

function requestsTo(path: string) {
  return mockFetch.mock.calls.filter(([url]) => new URL(String(url), 'http://localhost').pathname === path)
}

function createWrapper(queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

function makeGamificationProfile(overrides: Partial<GamificationProfile> = {}): GamificationProfile {
  return {
    totalXp: 500,
    level: 5,
    levelTitle: 'Adept',
    xpForCurrentLevel: 400,
    xpForNextLevel: 600,
    xpToNextLevel: 100,
    achievementsEarned: 3,
    achievementsTotal: 20,
    achievements: [
      {
        id: 'a-1',
        name: 'First Steps',
        description: 'Create your first habit',
        category: 'GettingStarted',
        rarity: 'Common',
        xpReward: 50,
        iconKey: 'star',
        isEarned: true,
        earnedAtUtc: '2025-01-01T00:00:00Z',
      },
      {
        id: 'a-2',
        name: '7-Day Streak',
        description: 'Complete 7 days in a row',
        category: 'Consistency',
        rarity: 'Uncommon',
        xpReward: 100,
        iconKey: 'flame',
        isEarned: true,
        earnedAtUtc: '2025-01-10T00:00:00Z',
      },
      {
        id: 'a-3',
        name: 'Goal Setter',
        description: 'Create your first goal',
        category: 'Goals',
        rarity: 'Common',
        xpReward: 50,
        iconKey: 'target',
        isEarned: false,
        earnedAtUtc: null,
      },
    ],
    userAchievements: [
      { achievementId: 'a-1', earnedAtUtc: '2025-01-01T00:00:00Z' },
      { achievementId: 'a-2', earnedAtUtc: '2025-01-10T00:00:00Z' },
    ],
    currentStreak: 7,
    longestStreak: 14,
    lastActiveDate: '2025-01-15',
    isPro: true,
    achievementsLocked: false,
    nextReward: {
      nextLevel: 6,
      nextLevelTitle: 'Pilot',
      xpToNextLevel: 100,
      proTeaser: null,
    },
    ...overrides,
  }
}

function makeStreakInfo(overrides: Partial<StreakInfo> = {}): StreakInfo {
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
    ...overrides,
  }
}

afterEach(() => vi.unstubAllGlobals())

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetch)
  cookieRef.accountId = 'account-a'
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})

describe('useGamificationProfile', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('fetches and returns gamification profile', async () => {
    const profile = makeGamificationProfile()
    answerRead(profile)

    const { result } = renderHook(() => useGamificationProfile(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.profile).toBeDefined()
    expect(result.current.profile!.level).toBe(5)
  })

  it('computes xpProgress percentage', async () => {
    const profile = makeGamificationProfile({
      totalXp: 500,
      xpForCurrentLevel: 400,
      xpForNextLevel: 600,
    })
    answerRead(profile)

    const { result } = renderHook(() => useGamificationProfile(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.xpProgress).toBe(50)
  })

  it('returns 0 xpProgress when no profile', async () => {
    answerRead({ error: 'Fail' }, 500)

    const { result } = renderHook(() => useGamificationProfile(), {
      wrapper: createWrapper(),
    })

    expect(result.current.xpProgress).toBe(0)
  })

  it('does not fetch the gamification profile when disabled', () => {
    const { result } = renderHook(() => useGamificationProfile(false), {
      wrapper: createWrapper(),
    })

    expect(mockFetch).not.toHaveBeenCalled()
    expect(result.current.profile).toBeNull()
  })

  it('keeps PAY_GATE non-redirecting when two observers share the profile query', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeGamificationProfile()),
    })

    const { result } = renderHook(() => {
      const layoutObserver = useGamificationProfile()
      const progressObserver = useGamificationProfile()
      return { layoutObserver, progressObserver }
    }, { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.progressObserver.isSuccess).toBe(true))
    expect(result.current.layoutObserver.profile).toBeDefined()
    expect(requestsTo(API.gamification.profile)).toHaveLength(1)

    vi.stubGlobal('location', { pathname: '/', href: 'http://localhost/' })
    answerRead({ errorCode: 'PAY_GATE' }, 403)
    await act(async () => { await result.current.progressObserver.refetch() })

    await waitFor(() => expect(result.current.layoutObserver.isError).toBe(true))
    expect(globalThis.location.href).toBe('http://localhost/')
  })

  it('returns 100 xpProgress when range is zero', async () => {
    const profile = makeGamificationProfile({
      totalXp: 1000,
      xpForCurrentLevel: 1000,
      xpForNextLevel: 1000,
    })
    answerRead(profile)

    const { result } = renderHook(() => useGamificationProfile(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.xpProgress).toBe(100)
  })

  it('computes earned achievements sorted by most recent', async () => {
    const profile = makeGamificationProfile()
    answerRead(profile)

    const { result } = renderHook(() => useGamificationProfile(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.earnedAchievements).toHaveLength(2)
    expect(result.current.earnedAchievements[0]!.id).toBe('a-2')
    expect(result.current.earnedAchievements[1]!.id).toBe('a-1')
  })

  it('computes locked achievements', async () => {
    const profile = makeGamificationProfile()
    answerRead(profile)

    const { result } = renderHook(() => useGamificationProfile(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.lockedAchievements).toHaveLength(1)
    expect(result.current.lockedAchievements[0]!.id).toBe('a-3')
  })

  it('computes achievements by category', async () => {
    const profile = makeGamificationProfile()
    answerRead(profile)

    const { result } = renderHook(() => useGamificationProfile(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    const categories = result.current.achievementsByCategory.map((c) => c.key)
    expect(categories).toContain('GettingStarted')
    expect(categories).toContain('Consistency')
    expect(categories).toContain('Goals')
    expect(categories).not.toContain('Volume')
  })
})

describe('useStreakInfo', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('fetches streak info', async () => {
    const streakInfo = makeStreakInfo()
    answerRead(streakInfo)

    const { result } = renderHook(() => useStreakInfo('America/Sao_Paulo'), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data!.currentStreak).toBe(7)
    expect(result.current.data!.freezesAvailable).toBe(2)
    expect(result.current.data!.isFrozenToday).toBe(false)
  })

  it('loads UTC-fallback streak info when the persisted timezone is null', async () => {
    const streakInfo = makeStreakInfo()
    answerRead(streakInfo)

    const { result } = renderHook(() => useStreakInfo(null), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.currentStreak).toBe(7)
  })

  it('does not fetch streak info when disabled', () => {
    const { result } = renderHook(() => useStreakInfo('America/Sao_Paulo', false), {
      wrapper: createWrapper(),
    })

    expect(mockFetch).not.toHaveBeenCalled()
    expect(result.current.data).toBeUndefined()
  })
})

describe('useStreakFreeze', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('derives freeze state from streak info when available', async () => {
    answerRead(makeStreakInfo({ lastActiveDate: '2025-01-14' }))

    const { result } = renderHook(() => useStreakFreeze(undefined, 'America/Sao_Paulo'), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.streakQuery.isSuccess).toBe(true))
    expect(result.current.freezesAvailable).toBe(2)
    expect(result.current.currentStreak).toBe(7)
    expect(result.current.canFreeze).toBe(true)
  })

  it.each([0, 2])('keeps the bank empty until the streak response supplies %i freezes', async (bank) => {
    let resolveStreak!: (streakInfo: StreakInfo) => void
    const pendingStreak = new Promise<StreakInfo>((resolve) => { resolveStreak = resolve })
    mockFetch.mockReturnValue(pendingStreak.then((streakInfo) => Response.json(streakInfo)))
    const profile = createMockProfile({ streakFreezesAvailable: 3, currentStreak: 4 })

    const { result } = renderHook(
      () => useStreakFreeze(
        profile,
        'America/Sao_Paulo',
      ),
      { wrapper: createWrapper() },
    )

    expect(result.current.streakInfo).toBeNull()
    expect(result.current.streakFreezesAccumulated).toBe(0)
    expect(result.current.freezesAvailable).toBe(0)
    expect(result.current.currentStreak).toBe(4)
    expect(result.current.canFreeze).toBe(false)

    resolveStreak(makeStreakInfo({ streakFreezesAccumulated: bank, freezesAvailableToUse: bank }))
    await waitFor(() => expect(result.current.streakQuery.isSuccess).toBe(true))
    expect(result.current.streakFreezesAccumulated).toBe(bank)
    expect(result.current.freezesAvailable).toBe(bank)
    expect(result.current.currentStreak).toBe(7)
    expect(result.current.canFreeze).toBe(bank > 0)
  })

  it('keeps freezes unavailable when the streak query is disabled', () => {
    const profile = createMockProfile({ streakFreezesAvailable: 3, currentStreak: 4 })
    const { result } = renderHook(() => useStreakFreeze(profile, 'America/Sao_Paulo', false), {
      wrapper: createWrapper(),
    })
    expect(result.current.streakFreezesAccumulated).toBe(0)
    expect(result.current.freezesAvailable).toBe(0)
    expect(result.current.canFreeze).toBe(false)
  })

  it('keeps freezes unavailable when the streak query fails', async () => {
    mockFetch.mockRejectedValue(new Error('Streak request failed'))
    const profile = createMockProfile({ streakFreezesAvailable: 3, currentStreak: 4 })
    const { result } = renderHook(() => useStreakFreeze(profile, 'America/Sao_Paulo'), {
      wrapper: createWrapper(),
    })
    await waitFor(() => expect(result.current.streakQuery.isError).toBe(true))
    expect(result.current.streakFreezesAccumulated).toBe(0)
    expect(result.current.freezesAvailable).toBe(0)
    expect(result.current.canFreeze).toBe(false)
  })
})

describe('useRepairStreak', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('reconciles a conflict with a distinct read while an older streak read is pending', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false }, mutations: { retry: false } } })
    const queryKey = gamificationKeys.streak('America/Sao_Paulo')
    const staleStreak = makeStreakInfo({ repairableGapDates: ['2026-09-04'] })
    const refreshedStreak = makeStreakInfo({ repairableGapDates: [] })
    let resolveOlderRead!: (streakInfo: StreakInfo) => void
    const olderTransport = vi.fn(() => new Promise<StreakInfo>((resolve) => {
      resolveOlderRead = resolve
    }))
    queryClient.setQueryData(queryKey, staleStreak)
    const olderRead = queryClient.fetchQuery({
      queryKey,
      queryFn: olderTransport,
      staleTime: 0,
    })
    await waitFor(() => expect(olderTransport).toHaveBeenCalledOnce())
    let resolveRecovery!: (response: Response) => void
    const recovery = new Promise<Response>((resolve) => { resolveRecovery = resolve })
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => init?.method === 'POST'
      ? Promise.resolve(Response.json({ error: 'Conflict' }, { status: 409 }))
      : recovery)
    const { result } = renderHook(() => useRepairStreak('America/Sao_Paulo'), {
      wrapper: createWrapper(queryClient),
    })

    const repair = result.current.mutateAsync(['2026-09-04', '2026-09-05'])
    await waitFor(() => expect(requestsTo(API.gamification.streak)).toHaveLength(1))
    resolveOlderRead(staleStreak)
    resolveRecovery(Response.json(refreshedStreak))

    await expect(repair).rejects.toMatchObject({
      status: 409,
    })
    await expect(olderRead).resolves.toEqual(staleStreak)

    expect(requestsTo(API.gamification.repairStreakGap)).toHaveLength(1)
    expect(queryClient.getQueryData(queryKey)).toEqual(refreshedStreak)
  })

  it('reconciles a serialized conflict action result', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { staleTime: 5 * 60 * 1000, retry: false },
        mutations: { retry: false },
      },
    })
    const queryKey = gamificationKeys.streak('America/Sao_Paulo')
    const staleStreak = makeStreakInfo({ repairableGapDates: ['2026-09-04'] })
    const refreshedStreak = makeStreakInfo({ repairableGapDates: [] })
    queryClient.setQueryData(queryKey, staleStreak)
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => Promise.resolve(init?.method === 'POST'
      ? Response.json({ error: 'Conflict' }, { status: 409 })
      : Response.json(refreshedStreak)))
    const { result } = renderHook(() => useRepairStreak('America/Sao_Paulo'), {
      wrapper: createWrapper(queryClient),
    })

    await expect(result.current.mutateAsync(['2026-09-04'])).rejects.toMatchObject({
      status: 409,
    })

    expect(requestsTo(API.gamification.streak)).toHaveLength(1)
    expect(queryClient.getQueryData(queryKey)).toEqual(refreshedStreak)
  })

  it('sends no repair when the cookie names another account than the held one', async () => {
    cookieRef.accountId = 'account-b'
    const { result } = renderHook(() => useRepairStreak('America/Sao_Paulo'), { wrapper: createWrapper() })

    await expect(result.current.mutateAsync(['2026-09-04'])).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' })

    expect(mockFetch).not.toHaveBeenCalled()
  })
})
