import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { getModalError } from '@orbit/shared/stores'
import { createMockHabitScheduleChild, createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeEnrichedHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { normalizeHabits } from '@orbit/shared/utils'
import en from '@orbit/shared/i18n/en.json'
import type { HabitDetail, HabitScheduleItem } from '@orbit/shared/types/habit'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useHabits, useLogHabit, useSkipHabit, useUpdateChecklist, useUpdateHabit } from '@/hooks/use-habits'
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

const child = (id: string) => createMockHabitScheduleChild({ id, title: `Habit ${id}`, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today,
  scheduledDates: [today], instances: [{ date: today, status: 'Pending', logId: null }] })

function seedFamily() {
  const before = [createMockHabitScheduleItem({ id: 'parent', dueDate: today, scheduledDates: [today], hasSubHabits: true, children: [child('a'), child('b')] })]
  client.setQueryData(key, before)
  return before
}

function holdWriteOfA() {
  const held: { fail?: () => void } = {}
  fetchMock.mockImplementation((input) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith(API.habits.log('b'))) return Promise.resolve(Response.json({ logId: 'log-b', isFirstCompletionToday: false, currentStreak: 1 }))
    if ([API.habits.skip('a'), API.habits.update('a'), API.habits.checklist('a')].some((path) => url.endsWith(path))) {
      return new Promise((resolve) => { held.fail = () => resolve(Response.json({ error: 'A failed' }, { status: 400 })) })
    }
    return Promise.reject(new TypeError('List refetch failed'))
  })
  return held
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

describe('failed habit write rollback', () => {
  it.each(['skip', 'edit', 'checklist'] as const)('keeps a saved log of the other sub-habit when the %s of a sub-habit fails later', async (operation) => {
    const before = seedFamily()
    const held = holdWriteOfA()
    const { result } = renderHook(() => ({ habits: useHabits(filters), log: useLogHabit(), skip: useSkipHabit(), update: useUpdateHabit(), checklist: useUpdateChecklist() }), { wrapper })
    const sendA = {
      skip: () => result.current.skip.mutateAsync({ habitId: 'a' }),
      edit: () => result.current.update.mutateAsync({ habitId: 'a', data: { title: 'Edited a', isBadHabit: false } }),
      checklist: () => result.current.checklist.mutateAsync({ habitId: 'a', items: [{ text: 'Step', isChecked: false }] }),
    }[operation]

    let pendingA!: Promise<string>
    act(() => { pendingA = sendA().then(() => 'settled', () => 'rejected') })
    await waitFor(() => expect(held.fail).toBeTypeOf('function'))
    await act(async () => { await result.current.log.mutateAsync({ habitId: 'b', intent: 'log' }) })
    await act(async () => { held.fail?.(); expect(await pendingA).toBe('rejected') })

    const list = client.getQueryData<HabitScheduleItem[]>(key)!
    expect(list[0]?.children[0]).toEqual(before[0]?.children[0])
    expect(list[0]?.children[1]).toMatchObject({ isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
    expect(normalizeHabits(list).get('b')?.isCompleted).toBe(true)
    await waitFor(() => expect(result.current.habits.getChildren('parent').map((row) => [row.id, row.isCompleted])).toEqual([['a', false], ['b', true]]))
    if (operation === 'skip') expect(getModalError(useAppToastStore.getState())).toBeDefined()
  })

  it('returns the lists to their state before the tap when one edit fails alone', async () => {
    const before = seedFamily()
    fetchMock.mockResolvedValue(Response.json({ error: 'Edit failed' }, { status: 400 }))
    const { result } = renderHook(() => useUpdateHabit(), { wrapper })
    await act(async () => { await expect(result.current.mutateAsync({ habitId: 'a', data: { title: 'Edited a', isBadHabit: false } })).rejects.toThrow('Edit failed') })
    expect(client.getQueryData(key)).toEqual(before)
  })

  it('restores the whole list and reads the lists again when a failed edit changed the parent', async () => {
    const before = seedFamily()
    const urlOf = (input: RequestInfo | URL) => input instanceof Request ? input.url : input.toString()
    fetchMock.mockImplementation((input) => urlOf(input).endsWith(API.habits.update('a'))
      ? Promise.resolve(Response.json({ error: 'Move failed' }, { status: 400 }))
      : Promise.reject(new TypeError('List refetch failed')))
    const { result } = renderHook(() => ({ habits: useHabits(filters), update: useUpdateHabit() }), { wrapper })
    const listReads = () => fetchMock.mock.calls.filter(([input]) => !urlOf(input).endsWith(API.habits.update('a'))).length
    await waitFor(() => expect(result.current.habits.isFetching).toBe(false))
    const readsBefore = listReads()
    await act(async () => { await expect(result.current.update.mutateAsync({ habitId: 'a', data: { title: 'Habit a', isBadHabit: false, parentId: '00000000-0000-4000-8000-000000000001' } })).rejects.toThrow('Move failed') })
    expect(client.getQueryData(key)).toEqual(before)
    await waitFor(() => expect(listReads()).toBeGreaterThan(readsBefore))
  })

  it('keeps a newer checklist of the detail cache when the checklist write of the same habit fails', async () => {
    seedFamily()
    const detail = { ...makeEnrichedHabitDetail(), id: 'a', checklistItems: [{ text: 'Old', isChecked: false }] }
    client.setQueryData(habitKeys.detail('a'), detail)
    const held = holdWriteOfA()
    const { result } = renderHook(() => useUpdateChecklist(), { wrapper })

    let pendingA!: Promise<string>
    act(() => { pendingA = result.current.mutateAsync({ habitId: 'a', items: [{ text: 'Failed', isChecked: true }] }).then(() => 'settled', () => 'rejected') })
    await waitFor(() => expect(held.fail).toBeTypeOf('function'))
    const newer = [{ text: 'Newer', isChecked: false }]
    act(() => { client.setQueryData<HabitDetail>(habitKeys.detail('a'), (old) => old && { ...old, checklistItems: newer }) })
    await act(async () => { held.fail?.(); expect(await pendingA).toBe('rejected') })

    expect(client.getQueryData<HabitDetail>(habitKeys.detail('a'))?.checklistItems).toEqual(newer)
  })
})
