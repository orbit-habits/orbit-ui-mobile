import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockGamificationProfile, createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { gamificationKeys } from '@orbit/shared/query'
import type { StreakInfo } from '@orbit/shared/types/gamification'
import { streakInfoSchema } from '@orbit/shared/types/gamification'
import { QueryClient } from '@tanstack/query-core'

import {
  useGamificationProfile,
  useRepairStreak,
  useStreakFreeze,
  useStreakInfo,
} from '@/hooks/use-gamification'
const TestRenderer = require('react-test-renderer')

const mocks = vi.hoisted(() => {
  const state = {
    gamificationProfile: null as ReturnType<typeof createMockGamificationProfile> | null,
    streakInfo: {
      currentStreak: 7,
      longestStreak: 14,
      lastActiveDate: '2025-01-15',
      freezesUsedThisMonth: 1,
      freezesAvailable: 2,
      maxFreezesPerMonth: 3,
      isFrozenToday: false,
      recentFreezeDates: ['2025-01-05'],
    } as StreakInfo,
  }

  const queryClient = {
    cancelQueries: vi.fn(async () => {}),
    invalidateQueries: vi.fn(async () => {}),
    fetchQuery: vi.fn(() => Promise.resolve(state.streakInfo)),
  }
  const useQueryClient = vi.fn<() => QueryClient | typeof queryClient>(() => queryClient)

  return {
    state,
    queryClient,
    useQuery: vi.fn(({ queryKey, enabled = true }: {
      queryKey: readonly unknown[]
      enabled?: boolean
    }) => {
      if (!enabled) {
        return {
          data: undefined,
          isLoading: false,
          isError: false,
          error: null,
        }
      }
      const keyText = JSON.stringify(queryKey)
      if (keyText.includes('streak')) {
        return {
          data: state.streakInfo,
          isLoading: false,
          isError: false,
          error: null,
        }
      }

      return {
        data: state.gamificationProfile,
        isLoading: false,
        isError: false,
        error: null,
      }
    }),
    useQueryClient,
    useMutation: vi.fn((options: unknown) => options),
  }
})

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useMutation: mocks.useMutation,
  useQuery: mocks.useQuery,
  useQueryClient: mocks.useQueryClient,
}))

function stubStreakApi(respond: () => Response | Promise<Response>) {
  const requests: { method: string; path: string; body: RequestInit['body'] }[] = []
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    requests.push({ method: init?.method ?? 'GET', path: new URL(input).pathname, body: init?.body })
    return Promise.resolve(respond())
  })
  return requests
}

async function renderHookValue<T>(hook: () => T): Promise<{
  readonly value: T
  rerender: () => Promise<void>
}> {
  const latestValueHolder: { current: T | null } = { current: null }

  function Harness() {
    latestValueHolder.current = hook()
    return null
  }

  let root: { update: (node: React.ReactElement) => void } | null = null
  await TestRenderer.act(async () => {
    root = TestRenderer.create(<Harness />)
    await Promise.resolve()
  })

  if (!latestValueHolder.current) {
    throw new Error('hook did not render')
  }

  return {
    get value() {
      if (!latestValueHolder.current) {
        throw new Error('hook did not render')
      }
      return latestValueHolder.current
    },
    rerender: async () => {
      if (!root) {
        throw new Error('hook did not render')
      }
      const renderer = root
      await TestRenderer.act(async () => {
        renderer.update(<Harness />)
        await Promise.resolve()
      })
      if (!latestValueHolder.current) {
        throw new Error('hook did not render')
      }
    },
  }
}

describe('mobile useGamificationProfile', () => {
  beforeEach(() => {
    mocks.state.gamificationProfile = createMockGamificationProfile()
    mocks.queryClient.invalidateQueries.mockClear()
    mocks.useQuery.mockClear()
    mocks.useQueryClient.mockClear()
    mocks.useMutation.mockClear()
  })

  it('returns gamification summary data and detects level-up changes', async () => {
    const profile = createMockGamificationProfile()
    mocks.state.gamificationProfile = profile

    const hook = await renderHookValue(() => useGamificationProfile())

    expect(hook.value.profile?.level).toBe(3)
    expect(hook.value.xpProgress).toBeGreaterThan(0)
    expect(hook.value.earnedAchievements).toHaveLength(2)
    expect(hook.value.lockedAchievements).toHaveLength(0)
    expect(hook.value.leveledUp).toBe(false)

    mocks.state.gamificationProfile = createMockGamificationProfile({
      level: 4,
      achievementsEarned: 3,
      achievements: [
        ...profile.achievements,
        {
          id: 'a-3',
          name: 'Goal Setter',
          description: 'Create your first goal',
          category: 'Goals',
          rarity: 'Common',
          xpReward: 50,
          iconKey: 'target',
          isEarned: true,
          earnedAtUtc: '2025-01-20T00:00:00Z',
        },
      ],
      userAchievements: [
        ...profile.userAchievements,
        { achievementId: 'a-3', earnedAtUtc: '2025-01-20T00:00:00Z' },
      ],
    })

    await hook.rerender()

    expect(hook.value.leveledUp).toBe(true)
    expect(hook.value.newLevel).toBe(4)
    expect(hook.value.newAchievements.map((achievement) => achievement.id)).toContain('a-3')
  })

  it('passes enabled false to the query when disabled', async () => {
    await renderHookValue(() => useGamificationProfile(false))

    expect(mocks.useQuery).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    )
  })
})

describe('mobile useStreakInfo and streak freeze', () => {
  beforeEach(() => {
    mocks.state.streakInfo = {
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
    }
    mocks.queryClient.invalidateQueries.mockClear()
    mocks.useQuery.mockClear()
    mocks.useQueryClient.mockClear()
  })

  it('returns streak data from the cache', async () => {
    const hook = await renderHookValue(() => useStreakInfo('America/Sao_Paulo'))

    expect(hook.value.data?.currentStreak).toBe(7)
    expect(hook.value.data?.freezesAvailable).toBe(2)
  })

  it('loads UTC-fallback streak info when the persisted timezone is null', async () => {
    const hook = await renderHookValue(() => useStreakInfo(null))

    expect(mocks.useQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        queryKey: gamificationKeys.streak(null),
        enabled: true,
      }),
    )
    expect(hook.value.data?.currentStreak).toBe(7)
  })

  it('passes enabled false to the streak query when disabled', async () => {
    await renderHookValue(() => useStreakInfo('America/Sao_Paulo', false))

    expect(mocks.useQuery).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    )
  })

  it.each([0, 2])('keeps the bank empty until the streak response supplies %i freezes', async (bank) => {
    mocks.useQuery.mockReturnValueOnce({ data: undefined, isLoading: true, isError: false, error: null })
    const profile = createMockProfile({ streakFreezesAvailable: 3, currentStreak: 4 })
    const hook = await renderHookValue(() =>
      useStreakFreeze(
        profile,
        'America/Sao_Paulo',
      ),
    )

    expect(hook.value.streakInfo).toBeNull()
    expect(hook.value.streakFreezesAccumulated).toBe(0)
    expect(hook.value.freezesAvailable).toBe(0)
    expect(hook.value.currentStreak).toBe(4)
    expect(hook.value.canFreeze).toBe(false)

    mocks.state.streakInfo = { ...mocks.state.streakInfo, streakFreezesAccumulated: bank, freezesAvailableToUse: bank }
    await hook.rerender()
    expect(hook.value.streakFreezesAccumulated).toBe(bank)
    expect(hook.value.freezesAvailable).toBe(bank)
    expect(hook.value.currentStreak).toBe(7)
    expect(hook.value.canFreeze).toBe(bank > 0)
  })

  it('keeps freezes unavailable when the streak query is disabled', async () => {
    const profile = createMockProfile({ streakFreezesAvailable: 3, currentStreak: 4 })
    const hook = await renderHookValue(() => useStreakFreeze(profile, 'America/Sao_Paulo', false))
    expect(hook.value.streakFreezesAccumulated).toBe(0)
    expect(hook.value.freezesAvailable).toBe(0)
    expect(hook.value.canFreeze).toBe(false)
  })
})

describe('mobile useRepairStreak', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    mocks.useMutation.mockClear()
    mocks.queryClient.invalidateQueries.mockClear()
    mocks.queryClient.cancelQueries.mockClear()
    mocks.queryClient.fetchQuery.mockClear()
  })

  it('posts exactly the selected dates and validates the streak response', async () => {
    const responses = [Response.json(mocks.state.streakInfo), Response.json({ currentStreak: 'seven' })]
    const requests = stubStreakApi(() => responses.shift()!)
    await renderHookValue(() => useRepairStreak('America/Sao_Paulo'))
    const options = mocks.useMutation.mock.calls[0]![0] as {
      mutationFn: (dates: string[]) => Promise<StreakInfo>
    }

    await expect(options.mutationFn(['2026-09-04', '2026-09-05'])).resolves.toMatchObject(mocks.state.streakInfo)

    expect(requests).toEqual([{
      method: 'POST',
      path: API.gamification.repairStreakGap,
      body: JSON.stringify({ dates: ['2026-09-04', '2026-09-05'] }),
    }])
    await expect(options.mutationFn(['2026-09-04'])).rejects.toThrow(
      `Unexpected API response shape for ${API.gamification.repairStreakGap}`,
    )
  })

  it('reconciles a conflict with a distinct read while an older streak read is pending', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false } } })
    const queryKey = gamificationKeys.streak('America/Sao_Paulo')
    const completeStreak = streakInfoSchema.parse(mocks.state.streakInfo)
    const staleStreak = { ...completeStreak, repairableGapDates: ['2026-09-04'] }
    const refreshedStreak = { ...completeStreak, repairableGapDates: [] }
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
    await Promise.resolve()
    expect(olderTransport).toHaveBeenCalledOnce()
    let resolveRecovery: ((response: Response) => void) | undefined
    const recovery = new Promise<Response>((resolve) => {
      resolveRecovery = resolve
    })
    const requests = stubStreakApi(() => recovery)
    mocks.useQueryClient.mockReturnValueOnce(queryClient)
    await renderHookValue(() => useRepairStreak('America/Sao_Paulo'))
    const options = mocks.useMutation.mock.calls[0]![0] as {
      onError: (error: unknown) => Promise<void>
    }

    const reconciliation = options.onError({ status: 409 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    resolveOlderRead(staleStreak)
    resolveRecovery?.(Response.json({ ...refreshedStreak, fieldOutsideContract: true }))
    await reconciliation
    await expect(olderRead).resolves.toEqual(staleStreak)

    expect(requests).toEqual([{ method: 'GET', path: API.gamification.streak, body: undefined }])
    expect(queryClient.getQueryData(queryKey)).toEqual(refreshedStreak)
  })
})
