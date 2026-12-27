import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createBulkGatewayStateContainer,
  describeBulkSettlementTimingSuite,
  describeSharedBulkGatewayScenarios,
} from '@orbit/shared/test-support/bulk-gateway-retry-suite'
import { useUIStore } from '@/stores/ui-store'
import { useBulkActions } from '@/hooks/use-bulk-actions'

const mocks = vi.hoisted(() => ({ fetch: vi.fn<typeof fetch>(), toast: vi.fn() }))
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))
vi.mock('@/lib/posthog', () => ({ captureHabitLogged: vi.fn() }))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: { getState: () => ({ isAuthenticated: true, user: { userId: 'account-a' } }) },
  getSessionGeneration: () => ({ epoch: 0, credentialVersion: 0 }),
}))
vi.mock('@/lib/account-scope', () => ({ getAccountId: () => 'account-a' }))
vi.mock('@/lib/secure-store', () => ({ getToken: () => Promise.resolve('access-token') }))
vi.mock('@/lib/app-version', () => ({ buildAppVersionHeaders: () => ({}) }))
vi.mock('@/lib/offline-runtime', () => ({ getCurrentConnectivity: () => Promise.resolve(true) }))
vi.mock('@/lib/query-client', async () => {
  const { QueryClient } = await import('@tanstack/react-query')
  return { queryClient: new QueryClient(), persistQueryCache: vi.fn(async () => {}) }
})
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetData: async () => {} }))
vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showToast: mocks.toast, showQueued: vi.fn(), showError: vi.fn() }),
}))

let tree: ReactTestRenderer
const state = createBulkGatewayStateContainer({
  date: '2026-09-12',
  fetchMock: mocks.fetch,
  toastMock: mocks.toast,
  getDailyStreakMomentDate: () => useUIStore.getState().dailyStreakMomentDate,
  expectedRetryMessage: 'habits.bulkBar.connectionRetry',
})

function Owner() {
  const bulkActions = useBulkActions(state.buildUseBulkActionsInput())
  React.useLayoutEffect(() => { state.actions = bulkActions })
  return null
}

const rerenderOwner = () => act(() => { tree.update(<QueryClientProvider client={state.client}><Owner /></QueryClientProvider>) })

beforeEach(async () => {
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  const client = state.seedFreshClient(() => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }))
  vi.stubGlobal('crypto', undefined)
  await act(() => { tree = create(<QueryClientProvider client={client}><Owner /></QueryClientProvider>) })
})
afterEach(async () => {
  await act(() => tree.unmount())
  state.teardown()
})

const harness = () => state.createHarness(rerenderOwner)

describe('bulk gateway recovery', () => {
  it.each((['log', 'skip'] as const).flatMap(mode => (['toast', 'toolbar', 'remount'] as const).map(recovery => ({ mode, recovery }))))('keeps the $mode replay key after response loss through $recovery', async ({ mode, recovery }) => {
    const replay = new Map<string, object>()
    const requests: { key: string | null; body: string }[] = []
    let committed = 0
    let lost = true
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
      return Promise.resolve(lost ? new Response('{"results":', { status: 200 }) : Response.json(replay.get(identity)))
    })
    await act(async () => { await (mode === 'log' ? state.actions.confirmBulkLog() : state.actions.confirmBulkSkip()) })
    expect(state.selected).toEqual(new Set(state.ids))
    expect(state.settle).not.toHaveBeenCalled()
    const retry = mocks.toast.mock.calls.at(-1)?.[0]?.onAction as () => Promise<void>
    expect(retry).toBeTypeOf('function')
    lost = false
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
