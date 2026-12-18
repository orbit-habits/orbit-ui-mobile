import React from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import { ACCOUNT_A_ACCESS_TOKEN, makeAccessToken } from '@/__tests__/helpers/auth-token'
import {
  useBulkMoveHabitParent, useBulkSkipHabits, useDeleteHabit, useRestoreHabit, useSkipHabit, useUpdateChecklist, useUpdateHabit,
} from '@/hooks/use-habits'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'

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
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  session.token = ACCOUNT_A_ACCESS_TOKEN
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  useAppToastStore.setState({ currentToast: null, queue: [] })
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
})

afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
})

describe('returning profile after other completion writes', () => {
  it.each([
    ['skip', () => useSkipHabit(), { habitId: 'h-1' }],
    ['edit bad-habit flag', () => useUpdateHabit(), { habitId: 'h-1', data: { title: 'Exercise', isBadHabit: true } }],
    ['delete', () => useDeleteHabit(), 'h-1'],
    ['restore', () => useRestoreHabit(), 'h-1'],
    ['checklist', () => useUpdateChecklist(), { habitId: 'h-1', items: [] }],
    ['bulk skip', () => useBulkSkipHabits(), [{ habitId: 'h-1' }]],
  ] as const)('marks the cached profile stale after %s', async (_name, useWrite, variables) => {
    fetchMock.mockImplementation(async () => Response.json({ results: [{ index: 0, status: 'Success', habitId: 'h-1', error: null }] }))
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
