import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { habitKeys } from '@orbit/shared/query'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import {
  createBulkGatewayStateContainer,
  describeBulkSettlementTimingSuite,
  describeSharedBulkGatewayScenarios,
  makeBulkGatewayIds,
} from '@orbit/shared/test-support/bulk-gateway-retry-suite'
import en from '@orbit/shared/i18n/en.json'
import { useUIStore } from '@/stores/ui-store'
import { useBulkActions } from '@/hooks/use-bulk-actions'

const mocks = vi.hoisted(() => ({ fetch: vi.fn<typeof fetch>(), toast: vi.fn(), loseActionResponse: false }))
vi.mock('@/lib/posthog', () => ({ captureHabitLogged: vi.fn(), identifyPostHogUser: vi.fn(), resetPostHogUser: vi.fn() }))
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useAuthStore } from '@/stores/auth-store'
vi.mock('@/lib/actions/habits', async original => {
  const actual = await original<typeof import('@/lib/actions/habits')>()
  return {
    ...actual,
    bulkLogHabits: async (...arguments_: Parameters<typeof actual.bulkLogHabits>) => {
      const response = await actual.bulkLogHabits(...arguments_)
      if (mocks.loseActionResponse) throw new Error('An unexpected response was received from the server.')
      return response
    },
    bulkSkipHabits: async (...arguments_: Parameters<typeof actual.bulkSkipHabits>) => {
      const response = await actual.bulkSkipHabits(...arguments_)
      if (mocks.loseActionResponse) throw new Error('An unexpected response was received from the server.')
      return response
    },
  }
})
vi.mock('@/lib/auth-api', async original => ({
  ...(await original<typeof import('@/lib/auth-api')>()),
  resolveServerSession: async () => ({ token: ACCOUNT_A_ACCESS_TOKEN, refreshFailed: false }),
}))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: vi.fn() }) }))
vi.mock('next-intl', async original => {
  const actual = await original<typeof import('next-intl')>()
  return { ...actual, useTranslations: () => actual.createTranslator({ locale: 'en', messages: en }) }
})
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en' }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({
  showToast: mocks.toast,
  showQueued: (message: string, label: string, onAction: () => void) => mocks.toast({ message, label, onAction }),
  dismissToast: vi.fn(),
  showError: vi.fn(),
}) }))

let tree: ReactTestRenderer
const state = createBulkGatewayStateContainer({
  date: '2026-09-12',
  fetchMock: mocks.fetch,
  toastMock: mocks.toast,
  getDailyStreakMomentDate: () => useUIStore.getState().dailyStreakMomentDate,
  expectedRetryMessage: 'The connection was interrupted. Try again to finish updating your selection.',
})

function Owner() {
  const bulkActions = useBulkActions(state.buildUseBulkActionsInput())
  React.useLayoutEffect(() => { state.actions = bulkActions })
  return null
}

const rerenderOwner = () => act(() => { tree.update(<QueryClientProvider client={state.client}><Owner /></QueryClientProvider>) })

beforeEach(async () => {
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  mocks.loseActionResponse = false
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Test', email: 'test@example.com' })
  const client = state.seedFreshClient(() => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }))
  await act(() => { tree = create(<QueryClientProvider client={client}><Owner /></QueryClientProvider>) })
})
afterEach(async () => {
  await act(() => tree.unmount())
  state.teardown()
})

const harness = () => state.createHarness(rerenderOwner)

describe('bulk gateway recovery', () => {
  it('sends only the new selection from an unattempted suffix after a definitive first-chunk rejection', async () => {
    state.ids = makeBulkGatewayIds(205)
    state.selected = new Set(state.ids)
    state.client.setQueryData(habitKeys.list({}), state.ids.map(id => createMockHabitScheduleItem({ id })))
    await rerenderOwner()
    const requests: { key: string | null; items: { habitId: string; date: string }[] }[] = []
    mocks.fetch.mockImplementation((_url, init) => {
      if (typeof init?.body !== 'string') throw new Error('Missing bulk body')
      const { items } = JSON.parse(init.body) as { items: { habitId: string; date: string }[] }
      requests.push({ key: new Headers(init.headers).get('Idempotency-Key'), items })
      return Promise.resolve(requests.length === 1 ? new Response(null, { status: 400 }) : Response.json({
        results: items.map(({ habitId }, index) => ({ index, status: 'Success', habitId, logId: habitId, error: null, errorCode: null })),
      }))
    })
    await act(async () => { await state.actions.confirmBulkLog() })
    expect(requests).toHaveLength(1)
    expect(requests[0]?.items).toHaveLength(100)
    expect(state.selected).toEqual(new Set(state.ids))

    state.selected = new Set([state.ids[100]!])
    await rerenderOwner()
    await act(async () => { await state.actions.confirmBulkLog() })
    expect(requests).toHaveLength(2)
    expect(requests[1]?.items).toHaveLength(1)
    expect(requests[1]?.items).toEqual([{ habitId: state.ids[100], date: state.date }])
    expect(requests[1]?.key).toBeTruthy()
    expect(requests[1]?.key).not.toBe(requests[0]?.key)
    expect(state.selected.size).toBe(0)
    expect(state.settle).toHaveBeenCalledExactlyOnceWith([{ habitId: state.ids[100], mode: 'log' }], state.date)
  })

  it.each((['log', 'skip'] as const).flatMap(mode => (['toast', 'toolbar', 'remount'] as const).map(recovery => ({ mode, recovery }))))('keeps the $mode replay key after response loss through $recovery', async ({ mode, recovery }) => {
    const replay = new Map<string, object>()
    const requests: { key: string | null; body: string }[] = []
    let committed = 0
    mocks.loseActionResponse = true
    mocks.fetch.mockImplementation((_url, init) => {
      const key = new Headers(init?.headers).get('Idempotency-Key')
      if (typeof init?.body !== 'string') throw new Error('Missing bulk body')
      requests.push({ key, body: init.body })
      const identity = key ?? `unkeyed-${requests.length}`
      const { items } = JSON.parse(init.body) as { items: { habitId: string }[] }
      if (!replay.has(identity)) {
        committed += items.length
        replay.set(identity, { results: items.map(({ habitId }, index) => ({
          index, status: 'Success', habitId, error: null, errorCode: null,
          ...(mode === 'log' ? { logId: habitId } : {}),
        })), ...(mode === 'log' ? { previousStreak: 0, currentStreak: 1 } : {}) })
      }
      return Promise.resolve(Response.json(replay.get(identity)))
    })
    await act(async () => { await (mode === 'log' ? state.actions.confirmBulkLog() : state.actions.confirmBulkSkip()) })
    expect(state.selected).toEqual(new Set(state.ids))
    expect(state.settle).not.toHaveBeenCalled()
    const retry = mocks.toast.mock.calls.at(-1)?.[0]?.onAction as () => Promise<void>
    expect(retry).toBeTypeOf('function')
    mocks.loseActionResponse = false
    if (recovery !== 'toast') {
      mocks.toast.mockClear()
      state.selected = new Set(state.ids.slice(0, 3).reverse())
      if (recovery === 'remount') await act(() => tree.update(<QueryClientProvider client={state.client}>{null}</QueryClientProvider>))
      await rerenderOwner()
    }
    await act(async () => {
      if (recovery === 'toast') await retry()
      else await (mode === 'log' ? state.actions.confirmBulkLog() : state.actions.confirmBulkSkip())
    })
    expect(committed).toBe(10)
    expect(requests[0]?.key).toBeTruthy()
    expect(requests.at(-1)).toEqual(requests[0])
    expect(state.selected.size).toBe(0)
    expect(state.settle).toHaveBeenCalledOnce()
    if (recovery !== 'toast') {
      await act(async () => { await retry() })
      expect(committed).toBe(10)
      expect(requests.at(-1)).toEqual(requests[0])
    }
  })

  describeSharedBulkGatewayScenarios(harness, act)
})

describeBulkSettlementTimingSuite(harness, act)
