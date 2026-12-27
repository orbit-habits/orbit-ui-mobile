import type { QueryClient, QueryClientConfig } from '@tanstack/query-core'
import { describe, expect, it } from 'vitest'
import { createMockGoal } from '../__tests__/factories'
import { goalKeys, QUERY_STALE_TIMES } from '../query'
import { goalDetailWithMetricsSchema } from '../types/goal'

export function seedLinkedGoalCacheTestGoals(queryClient: QueryClient): void {
  const goals = ['goal-1', 'goal-2', 'unrelated'].map((id) => createMockGoal({ id }))
  for (const goal of goals) {
    const detail = goalDetailWithMetricsSchema.parse({
      goal: { ...goal, progressHistory: [] },
      metrics: {
        progressPercentage: goal.progressPercentage,
        velocityPerDay: 0,
        projectedCompletionDate: null,
        daysToDeadline: null,
        trackingStatus: 'OnTrack',
        habitAdherence: [],
      },
    })
    queryClient.setQueryData(goalKeys.detail(goal.id), detail)
    queryClient.setQueryData(goalKeys.metrics(goal.id), detail.metrics)
  }
  queryClient.setQueryData(goalKeys.list({}), goals)
}

export function expectLinkedGoalInvalidated(
  queryClient: QueryClient,
  goalId: string,
  invalidated: boolean,
): void {
  expect(queryClient.getQueryState(goalKeys.detail(goalId))?.isInvalidated).toBe(invalidated)
  expect(queryClient.getQueryState(goalKeys.metrics(goalId))?.isInvalidated).toBe(invalidated)
}

export function describeLinkedGoalCacheSuite({
  createQueryClient,
  mountMutation,
  respond,
  reject,
}: {
  createQueryClient: (config?: QueryClientConfig) => QueryClient
  mountMutation: (
    queryClient: QueryClient,
    intent?: 'log' | 'unlog',
  ) => Promise<{ run: () => Promise<unknown>; unmount: () => Promise<unknown> }>
  respond: (response: unknown) => void
  reject: (error: Error) => void
}): void {
  describe('linked goal cache after habit logging', () => {
    it.each([
      { operation: 'log', logId: 'log-1', newProgress: 12, progressPercentage: 100 },
      { operation: 'unlog', logId: 'log-1', newProgress: 2, progressPercentage: 16.7 },
    ] as const)(
      'invalidates affected detail and metrics after $operation while keeping the list patch',
      async ({ operation, logId, newProgress, progressPercentage }) => {
        respond({
          logId,
          isFirstCompletionToday: false,
          currentStreak: 0,
          linkedGoalUpdates: ['goal-1', 'goal-2'].map((goalId) => ({
            goalId,
            title: 'Read books',
            newProgress,
            targetValue: 12,
          })),
        })
        const queryClient = createQueryClient({
          defaultOptions: { queries: { staleTime: QUERY_STALE_TIMES.goals, retry: false }, mutations: { retry: false } },
        })
        seedLinkedGoalCacheTestGoals(queryClient)
        expectLinkedGoalInvalidated(queryClient, 'goal-1', false)
        const mutation = await mountMutation(queryClient, operation)
        try {
          await mutation.run()
          expectLinkedGoalInvalidated(queryClient, 'goal-1', true)
          expectLinkedGoalInvalidated(queryClient, 'goal-2', true)
          expectLinkedGoalInvalidated(queryClient, 'unrelated', false)
          expect(queryClient.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(true)
          expect(queryClient.getQueryData(goalKeys.list({}))).toEqual([
            expect.objectContaining({ id: 'goal-1', currentValue: newProgress, progressPercentage }),
            expect.objectContaining({ id: 'goal-2', currentValue: newProgress, progressPercentage }),
            createMockGoal({ id: 'unrelated' }),
          ])
        } finally {
          await mutation.unmount()
          queryClient.clear()
        }
      },
    )

    it.each([undefined, null, []])('keeps goal caches fresh when linked updates are %s', async (linkedGoalUpdates) => {
      respond({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 0, linkedGoalUpdates })
      const queryClient = createQueryClient()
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

    it('keeps goal caches fresh when logging fails', async () => {
      reject(new Error('Log failed'))
      const queryClient = createQueryClient({ defaultOptions: { mutations: { retry: false } } })
      seedLinkedGoalCacheTestGoals(queryClient)
      const mutation = await mountMutation(queryClient)
      try {
        await expect(mutation.run()).rejects.toThrow('Log failed')
        expectLinkedGoalInvalidated(queryClient, 'goal-1', false)
        expect(queryClient.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(false)
      } finally {
        await mutation.unmount()
        queryClient.clear()
      }
    })
  })
}
