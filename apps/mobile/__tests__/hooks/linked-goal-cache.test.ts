import { expect, it, vi } from 'vitest'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { goalKeys } from '@orbit/shared/query'
import {
  describeLinkedGoalCacheSuite,
  expectLinkedGoalInvalidated,
  seedLinkedGoalCacheTestGoals,
} from '@orbit/shared/test-support/linked-goal-cache-suite'
import { logHabitResponseSchema } from '@orbit/shared/types/habit'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'

const TestRenderer = require('react-test-renderer')

vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: vi.fn() }))
vi.mock('@/lib/offline-mutations', () => ({
  isQueuedResult: (response: unknown) => typeof response === 'object' && response !== null && 'queued' in response,
}))
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetData: vi.fn(async () => {}) }))
vi.mock('@/lib/sentry', () => ({ captureError: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) => selector({ isAuthenticated: true }),
}))
vi.mock('@/lib/posthog', () => ({ captureHabitLogged: vi.fn() }))
vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showError: vi.fn(), showInfo: vi.fn() }),
}))

async function mountMutation(queryClient: QueryClient, intent: 'log' | 'unlog' = 'log') {
  let mutation: ReturnType<typeof useLogHabit>
  function Consumer() {
    mutation = useLogHabit()
    return null
  }
  let renderer: { unmount: () => void }
  await TestRenderer.act(() => {
    renderer = TestRenderer.create(
      React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(Consumer)),
    )
  })
  return {
    run: () => TestRenderer.act(async () => { await mutation.mutateAsync({ habitId: 'habit-1', intent }) }),
    unmount: async () => { await TestRenderer.act(() => renderer.unmount()) },
  }
}

describeLinkedGoalCacheSuite({
  createQueryClient: (config) => new QueryClient(config),
  mountMutation: (queryClient, intent) => mountMutation(queryClient, intent),
  respond: (response) => {
    vi.mocked(performQueuedApiMutation).mockResolvedValue(logHabitResponseSchema.parse(response))
  },
  reject: (error) => {
    vi.mocked(performQueuedApiMutation).mockRejectedValue(error)
  },
})

it('keeps goal caches fresh while a habit log is queued offline', async () => {
  vi.mocked(performQueuedApiMutation).mockResolvedValue({ queued: true, queuedMutationId: 'mutation-1' })
  const queryClient = new QueryClient()
  seedLinkedGoalCacheTestGoals(queryClient)
  const mutation = await mountMutation(queryClient)
  try {
    await mutation.run()
    expectLinkedGoalInvalidated(queryClient, 'goal-1', false)
    expect(queryClient.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(false)
  } finally {
    await mutation.unmount()
    queryClient.clear()
  }
})
