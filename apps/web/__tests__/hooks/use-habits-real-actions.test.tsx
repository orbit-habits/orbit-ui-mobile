import React from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { gamificationKeys, goalKeys, habitKeys, profileKeys } from '@orbit/shared/query'
import { createMockGamificationProfile, createMockHabitScheduleChild, createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import { ACCOUNT_A_ACCESS_TOKEN, makeAccessToken } from '@/__tests__/helpers/auth-token'
import { throughBffRoute } from '@/__tests__/support/bff-route-fetch'
import {
  useBulkCreateHabits, useBulkMoveHabitParent, useBulkSkipHabits, useCreateHabit, useDeleteHabit, useLogHabit, useRestoreHabit, useSkipHabit, useUpdateChecklist, useUpdateHabit,
} from '@/hooks/use-habits'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

const session = vi.hoisted(() => ({ token: '' }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: session.token } : undefined) }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next-intl', async (original) => {
  const actual = await original<typeof import('next-intl')>()
  return { ...actual, useTranslations: () => actual.createTranslator({ locale: 'en', messages: en }) }
})

const HABIT_ONE = '11111111-1111-4111-8111-111111111111'
const HABIT_TWO = '22222222-2222-4222-8222-222222222222'
const HABIT_THREE = '33333333-3333-4333-8333-333333333333'
const PARENT = '44444444-4444-4444-8444-444444444444'
const fetchMock = vi.fn<typeof fetch>()
let client: QueryClient

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

const urlOf = (input: Parameters<typeof fetch>[0]) => (input instanceof Request ? input.url : input.toString())
const requests = () => fetchMock.mock.calls.map(([input, init]) => ({ url: urlOf(input), method: init?.method, body: typeof init?.body === 'string' ? init.body : '' }))

beforeEach(() => {
  vi.stubGlobal('fetch', throughBffRoute(fetchMock))
  fetchMock.mockReset()
  session.token = ACCOUNT_A_ACCESS_TOKEN
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  useAppToastStore.setState({ currentToast: null, queue: [] })
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [] })
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
})

afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
})

describe('returning profile after other completion writes', () => {
  it.each([
    ['create', () => useCreateHabit(), { title: 'Exercise' }, { id: 'h-1' }],
    ['bulk create', () => useBulkCreateHabits(), { habits: [{ title: 'Exercise' }] }, { results: [{ index: 0, status: 'Success', habitId: 'h-1', title: 'Exercise', error: null, field: null }] }],
    ['skip', () => useSkipHabit(), { habitId: 'h-1' }, null],
    ['edit bad-habit flag', () => useUpdateHabit(), { habitId: 'h-1', data: { title: 'Exercise', isBadHabit: true } }, null],
    ['delete', () => useDeleteHabit(), 'h-1', null],
    ['restore', () => useRestoreHabit(), 'h-1', null],
    ['checklist', () => useUpdateChecklist(), { habitId: 'h-1', items: [] }, null],
    ['bulk skip', () => useBulkSkipHabits(), [{ habitId: 'h-1' }], { results: [{ index: 0, status: 'Success', habitId: 'h-1', error: null }] }],
  ] as const)('marks the cached profile stale after %s', async (_name, useWrite, variables, body) => {
    fetchMock.mockImplementation(async () => body ? Response.json(body) : new Response(null, { status: 204 }))
    client.setQueryData(profileKeys.detail(), createMockProfile({ lastCompletionDate: '2026-08-20' }))
    const { result } = renderHook(
      () => useWrite() as unknown as { mutateAsync: (input: never) => Promise<unknown> },
      { wrapper },
    )

    await act(async () => { await result.current.mutateAsync(variables as never) })

    expect(requests().length).toBeGreaterThan(0)
    expect(client.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
    expect(client.getQueryData(profileKeys.detail())).toMatchObject({ lastCompletionDate: '2026-08-20' })
  })
})

describe('useBulkMoveHabitParent', () => {
  it('sends the selected set in one request and marks every habit view stale', async () => {
    const request = { habitIds: [HABIT_ONE, HABIT_TWO, HABIT_THREE], parentId: PARENT }
    fetchMock.mockImplementation(async () => Response.json({ results: request.habitIds.map((habitId, index) => ({ index, habitId, status: 'Success' })) }))
    const views = [habitKeys.list({}), habitKeys.detail(HABIT_ONE), habitKeys.search({ search: 'walk', page: 1 })]
    for (const view of views) client.setQueryData(view, [])
    const { result } = renderHook(() => useBulkMoveHabitParent(), { wrapper })

    await act(() => result.current.mutateAsync(request))

    const moves = requests().filter((sent) => sent.url.endsWith(API.habits.bulkParent))
    expect(moves).toHaveLength(1)
    expect(JSON.parse(moves[0]?.body ?? '{}')).toMatchObject(request)
    for (const view of views) expect(client.getQueryState(view)?.isInvalidated).toBe(true)
  })

  it('sends no move when the cookie holds another account', async () => {
    session.token = makeAccessToken('account-b')
    const { result } = renderHook(() => useBulkMoveHabitParent(), { wrapper })
    await act(async () => {
      await expect(result.current.mutateAsync({ habitIds: [HABIT_ONE], parentId: PARENT })).rejects.toMatchObject({ status: 409 })
    })
    expect(requests().filter((sent) => sent.url.endsWith(API.habits.bulkParent))).toHaveLength(0)
  })
})

const streakCelebrations = () => [useUIStore.getState().activeCelebration, ...useUIStore.getState().queuedCelebrations].filter((item) => item?.kind === 'streak')

describe('useLogHabit onSuccess', () => {
  function seedCaches(habits: ReturnType<typeof createMockHabitScheduleItem>[]) {
    client.setQueryData(habitKeys.list({}), habits)
    client.setQueryData(profileKeys.detail(), createMockProfile({ currentStreak: 1 }))
    client.setQueryData(gamificationKeys.profile(), createMockGamificationProfile({ totalXp: 100 }))
  }

  async function logWith(habitId: string, response: Record<string, unknown>) {
    fetchMock.mockImplementation(async () => Response.json({ logId: 'log-1', ...response }))
    const { result } = renderHook(() => useLogHabit(), { wrapper })
    await act(() => result.current.mutateAsync({ habitId, intent: 'log' }))
  }

  const isStale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated
  const totalXp = () => client.getQueryData<{ totalXp: number }>(gamificationKeys.profile())?.totalXp
  const streak = () => client.getQueryData<{ currentStreak: number }>(profileKeys.detail())?.currentStreak

  it('does not celebrate a bad sub-habit completion, and the server sends it no XP', async () => {
    seedCaches([createMockHabitScheduleItem({ id: 'parent-1', children: [createMockHabitScheduleChild({ id: 'bad-child', isBadHabit: true })] })])

    await logWith('bad-child', { isFirstCompletionToday: true, currentStreak: 3, xpEarned: 0 })

    expect(streakCelebrations()).toEqual([])
    expect(streak()).toBe(1)
    expect(totalXp()).toBe(100)
    expect(isStale(profileKeys.detail())).toBe(true)
  })

  it('banks server XP and refreshes the profile when the cached habit type is stale', async () => {
    seedCaches([createMockHabitScheduleItem({ id: 'edited-habit', isBadHabit: true })])

    await logWith('edited-habit', { isFirstCompletionToday: true, currentStreak: 3, xpEarned: 25 })

    expect(totalXp()).toBe(125)
    expect(isStale(profileKeys.detail())).toBe(true)
    expect(streakCelebrations()).toEqual([])
  })

  it('banks XP and refreshes achievements for a habit that is not in the list cache', async () => {
    seedCaches([])
    client.setQueryData(gamificationKeys.achievements(), [])

    await logWith('never-listed', { isFirstCompletionToday: true, currentStreak: 3, xpEarned: 25, newAchievementIds: ['first-week'] })

    expect(totalXp()).toBe(125)
    expect(isStale(gamificationKeys.achievements())).toBe(true)
    expect(streakCelebrations()).toEqual([])
  })

  it('refreshes linked-goal, gamification, and profile caches after a completion awards XP', async () => {
    seedCaches([createMockHabitScheduleItem({ id: 'h-1' })])
    client.setQueryData(goalKeys.lists(), [])
    client.setQueryData(goalKeys.detail('g-1'), {})

    await logWith('h-1', {
      isFirstCompletionToday: false,
      currentStreak: 1,
      linkedGoalUpdates: [{ goalId: 'g-1', title: 'Goal 1', newProgress: 55, targetValue: 100 }],
      xpEarned: 25,
      newAchievementIds: ['ach-1'],
    })

    for (const key of [goalKeys.lists(), goalKeys.detail('g-1'), gamificationKeys.profile(), profileKeys.detail()]) expect(isStale(key)).toBe(true)
  })
})

describe('useRestoreHabit', () => {
  const restoredViews = () => [habitKeys.list({}), habitKeys.calendar('2026-12-01', '2026-12-31'), habitKeys.count(), habitKeys.summaryPrefix(), goalKeys.lists()]

  it('sends the restore request, marks the delete-affected views stale, and confirms', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }))
    const views = restoredViews()
    for (const view of views) client.setQueryData(view, [])
    const { result } = renderHook(() => useRestoreHabit(), { wrapper })

    await act(() => result.current.mutateAsync('h-1'))

    expect(requests().map((sent) => [sent.method, new URL(sent.url).pathname])).toEqual([['POST', API.habits.restore('h-1')]])
    for (const view of views) expect(client.getQueryState(view)?.isInvalidated).toBe(true)
    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: en.undo.restored })
  })

  it('surfaces an error toast when restore fails', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: 'nope' }), { status: 400 }))
    const { result } = renderHook(() => useRestoreHabit(), { wrapper })

    await act(async () => { await expect(result.current.mutateAsync('h-1')).rejects.toBeDefined() })

    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: en.undo.restoreFailed })
  })
})
