import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { getModalError } from '@orbit/shared/stores'
import { createMockHabitScheduleChild, createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { normalizeHabits } from '@orbit/shared/utils'
import en from '@orbit/shared/i18n/en.json'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useBulkLogHabits, useBulkSkipHabits, useHabits, useLogHabit } from '@/hooks/use-habits'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: ACCOUNT_A_ACCESS_TOKEN } : undefined) }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next-intl', async (original) => {
  const actual = await original<typeof import('next-intl')>()
  return { ...actual, useTranslations: () => actual.createTranslator({ locale: 'en', messages: en }) }
})

const today = '2026-09-12'
const filters = { dateFrom: today, dateTo: today }
const key = habitKeys.list(filters)
const fetchMock = vi.fn<typeof fetch>()
let client: QueryClient

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  vi.setSystemTime(new Date(`${today}T12:00:00Z`))
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  useAppToastStore.setState({ currentToast: null, queue: [] })
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
})

afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('failed habit log rollback', () => {
  it.each(['log', 'unlog', 'bulk log', 'bulk skip'] as const)('keeps a saved sibling log when the undated %s of the other sub-habit fails later', async (operation) => {
    const child = (id: string, done: boolean) => createMockHabitScheduleChild({ id, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today,
      scheduledDates: [today], isCompleted: done, isLoggedInRange: done, instances: [{ date: today, status: done ? 'Completed' : 'Pending', logId: done ? 'log-a' : null }] })
    const before = [createMockHabitScheduleItem({ id: 'parent', dueDate: today, scheduledDates: [today], hasSubHabits: true,
      children: [child('a', operation === 'unlog'), child('b', false)] })]
    client.setQueryData(key, before)
    let failA: (() => void) | undefined
    fetchMock.mockImplementation((input) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (url.endsWith(API.habits.log('b'))) return Promise.resolve(Response.json({ logId: 'log-b', isFirstCompletionToday: false, currentStreak: 1 }))
      if (url.endsWith(API.habits.log('a')) || url.endsWith(API.habits.bulkLog) || url.endsWith(API.habits.bulkSkip)) {
        return new Promise((resolve) => { failA = () => resolve(Response.json({ error: 'A failed' }, { status: 400 })) })
      }
      return Promise.reject(new TypeError('List refetch failed'))
    })
    const { result } = renderHook(() => ({ habits: useHabits(filters), log: useLogHabit(), bulkLog: useBulkLogHabits(), bulkSkip: useBulkSkipHabits() }), { wrapper })
    const sendA = {
      log: () => result.current.log.mutateAsync({ habitId: 'a', intent: 'log' }),
      unlog: () => result.current.log.mutateAsync({ habitId: 'a', intent: 'unlog' }),
      'bulk log': () => result.current.bulkLog.mutateAsync([{ habitId: 'a' }]),
      'bulk skip': () => result.current.bulkSkip.mutateAsync([{ habitId: 'a' }]),
    }[operation]

    let pendingA!: Promise<string>
    act(() => { pendingA = sendA().then(() => 'settled', () => 'rejected') })
    await waitFor(() => expect(failA).toBeTypeOf('function'))
    await act(async () => { await result.current.log.mutateAsync({ habitId: 'b', intent: 'log' }) })
    await act(async () => { failA?.(); expect(await pendingA).toBe(operation.startsWith('bulk') ? 'settled' : 'rejected') })

    const list = client.getQueryData<HabitScheduleItem[]>(key)!
    expect(list[0]?.children[0]).toEqual(before[0]?.children[0])
    expect(list[0]?.children[1]).toMatchObject({ isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
    expect(normalizeHabits(list).get('b')?.isCompleted).toBe(true)
    await waitFor(() => expect(result.current.habits.getChildren('parent').map((row) => [row.id, row.isCompleted])).toEqual([['a', operation === 'unlog'], ['b', true]]))
    expect(getModalError(useAppToastStore.getState()) !== undefined).toBe(!operation.startsWith('bulk'))
  })

  it('returns the list to its state before the tap when one log fails alone', async () => {
    const before = [createMockHabitScheduleItem({ id: 'h-1', dueDate: today, scheduledDates: [today], instances: [{ date: today, status: 'Pending', logId: null }] })]
    client.setQueryData(key, before)
    fetchMock.mockResolvedValue(Response.json({ error: 'Log failed' }, { status: 400 }))
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    await act(async () => { await expect(result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })).rejects.toThrow('Log failed') })
    expect(client.getQueryData(key)).toEqual(before)
  })
})
