import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { habitKeys } from '@orbit/shared/query'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitListQueryFilters } from '@orbit/shared/utils'
import {
  habitScheduleItemSchema,
  type HabitScheduleItem,
} from '@orbit/shared/types/habit'
import { getQueryClient } from '@/lib/query-client'
import { useTodayHabitsData } from '@/app/(app)/use-today-habits-data'
import { useHeldAccountSeed } from '@/hooks/use-router-seed'
import { buildTodayFilters } from '@/app/(app)/today-model'
import { RenderedAccountSeed } from '@/app/(app)/rendered-account-seed'
import { holdAccount, recoverSameAccount, replaceAccountWith, respondWithAccount, retireHeldAccount } from '@/__tests__/support/account-change'
import { useAuthStore } from '@/stores/auth-store'

const mocks = vi.hoisted(() => ({ fetchJson: vi.fn() }))

vi.mock('@/lib/api-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-fetch')>()),
  fetchJson: (...args: unknown[]) => mocks.fetchJson(...args),
}))

function wrapper({ children }: Readonly<{ children: ReactNode }>) {
  return <QueryClientProvider client={getQueryClient()}>
    <RenderedAccountSeed accountId="user-1">{children}</RenderedAccountSeed>
  </QueryClientProvider>
}

const DATE = '2025-01-01'

function scheduleItem(id: string, title: string): HabitScheduleItem {
  return habitScheduleItemSchema.parse({
    ...createMockHabit({ id, title, dueDate: DATE, scheduledDates: [DATE] }),
    children: [],
    linkedGoals: [],
  })
}

function initialHabitsFor(item: HabitScheduleItem) {
  const filters = buildTodayFilters({
    dateStr: DATE,
    isTodayDate: true,
    searchQuery: '',
    selectedFrequency: null,
    selectedTagIds: [],
    showGeneralOnToday: false,
  })
  return { queryKey: habitKeys.list(habitListQueryFilters(filters, true)), items: [item], totalCount: 1 }
}

function renderToday() {
  return renderHook(
    () => useTodayHabitsData({
      activeView: 'today',
      today: DATE,
      dateStr: DATE,
      isTodayDate: true,
      initialHabits: initialHabitsFor(scheduleItem('habit-a', 'Take lithium at 9pm')),
    }),
    { wrapper },
  )
}

function titlesOf(habitsById: Map<string, { title: string }>): string[] {
  return [...habitsById.values()].map((habit) => habit.title)
}

function expectNeighbourAndSeedReads() {
  expect(new Set(mocks.fetchJson.mock.calls.map(([url]) => url))).toEqual(new Set([
    '/api/habits?dateFrom=2024-12-31&dateTo=2024-12-31&pageSize=200',
    '/api/habits?dateFrom=2025-01-01&dateTo=2025-01-01&includeOverdue=true&pageSize=200',
    '/api/habits?dateFrom=2025-01-02&dateTo=2025-01-02&pageSize=200',
  ]))
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
  getQueryClient().clear()
  globalThis.localStorage.clear()
  holdAccount('user-1')
})

afterEach(() => {
  cleanup()
  getQueryClient().clear()
  mocks.fetchJson.mockReset()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('never shows the next account the habits the server rendered for the previous one', async () => {
  const rendered = renderToday()
  expect(titlesOf(rendered.result.current.habitsById)).toEqual(['Take lithium at 9pm'])
  expectNeighbourAndSeedReads()

  mocks.fetchJson.mockResolvedValue({
    items: [scheduleItem('habit-b', 'Walk the dog')],
    page: 1,
    pageSize: 200,
    totalCount: 1,
    totalPages: 1,
  })
  await replaceAccountWith('user-2')

  await waitFor(() =>
    expect(titlesOf(rendered.result.current.habitsById)).toEqual(['Walk the dog']))
})

it('discards server habits when the first client session check finds another account', async () => {
  await retireHeldAccount()
  const rendered = renderToday()
  expect(titlesOf(rendered.result.current.habitsById)).toEqual(['Take lithium at 9pm'])
  mocks.fetchJson.mockResolvedValue({
    items: [scheduleItem('habit-b', 'Walk the dog')],
    page: 1,
    pageSize: 200,
    totalCount: 1,
    totalPages: 1,
  })

  respondWithAccount('user-2')
  await act(async () => { await useAuthStore.getState().checkSession() })

  await waitFor(() => expect(titlesOf(rendered.result.current.habitsById)).toEqual(['Walk the dog']))
})

it('keeps preloaded Today data through the first check for the rendered account', async () => {
  await retireHeldAccount()
  const rendered = renderToday()
  expect(titlesOf(rendered.result.current.habitsById)).toEqual(['Take lithium at 9pm'])

  respondWithAccount('user-1')
  await act(async () => { await useAuthStore.getState().checkSession() })

  expect(titlesOf(rendered.result.current.habitsById)).toEqual(['Take lithium at 9pm'])
  expectNeighbourAndSeedReads()
})

it('keeps the rendered habits when the same account recovers from a rejected refresh', async () => {
  const rendered = renderToday()
  expect(titlesOf(rendered.result.current.habitsById)).toEqual(['Take lithium at 9pm'])

  await recoverSameAccount('user-1')

  expect(titlesOf(rendered.result.current.habitsById)).toEqual(['Take lithium at 9pm'])
  expectNeighbourAndSeedReads()
})

function mountHojeFromCachedPayload() {
  mocks.fetchJson.mockImplementation(() => new Promise(() => undefined))
  const payload = { initialHabits: initialHabitsFor(scheduleItem('habit-a', 'Take lithium at 9pm')), initialProfile: createMockProfile({ name: 'Ada' }) }
  return renderHook(() => {
    const seed = useHeldAccountSeed(payload, 'user-1')
    return { seed, habits: useTodayHabitsData({ activeView: 'today', today: DATE, dateStr: DATE, isTodayDate: true, initialHabits: seed?.initialHabits ?? null }) }
  }, { wrapper: ({ children }) => <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider> })
}

it('shows none of the previous account habits on a fresh Hoje mount from a cached payload', async () => {
  await replaceAccountWith('user-2')
  getQueryClient().clear()

  const rendered = mountHojeFromCachedPayload()

  expect(rendered.result.current.seed).toBeNull()
  expect(titlesOf(rendered.result.current.habits.habitsById)).toEqual([])
})

it('shows the cached habits at once on a fresh Hoje mount for the same account', () => {
  const rendered = mountHojeFromCachedPayload()

  expect(rendered.result.current.seed?.initialProfile.name).toBe('Ada')
  expect(titlesOf(rendered.result.current.habits.habitsById)).toEqual(['Take lithium at 9pm'])
})

it('drops the cached payload when the account changes after the mount', async () => {
  const rendered = mountHojeFromCachedPayload()

  await replaceAccountWith('user-2')

  expect(rendered.result.current.seed).toBeNull()
})

it('replaces the total count of a cached payload with the count of the new read', async () => {
  mocks.fetchJson.mockResolvedValue({ items: [scheduleItem('habit-a', 'Walk the dog')], page: 1, pageSize: 200, totalCount: 2, totalPages: 1 })
  const rendered = renderToday()
  const countKey = habitKeys.listTotalCount(rendered.result.current.filters)
  expect(getQueryClient().getQueryData(countKey)).toBe(1)

  await waitFor(() => expect(getQueryClient().getQueryData(countKey)).toBe(2))
})

it('writes no cached total count next to a list that did not take the cached payload', () => {
  const { queryKey } = initialHabitsFor(scheduleItem('habit-a', 'Take lithium at 9pm'))
  getQueryClient().setQueryData(queryKey, [scheduleItem('habit-b', 'Walk the dog')])

  const rendered = renderToday()

  expect(getQueryClient().getQueryData(habitKeys.listTotalCount(rendered.result.current.filters))).toBeUndefined()
})
