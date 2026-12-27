import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { goalKeys, habitKeys } from '@orbit/shared/query'
import {
  describeGoalSortAndTempBasics,
  makeGoalDetailMutationFixture as makeDetail,
  makeGoalMutationFixture as makeGoal,
} from '@orbit/shared/test-support/goal-mutation-fixtures'
import {
  buildTempGoal,
  invalidateGoalQueries,
  nextGoalPosition,
  restoreGoalLists,
  sortGoalsByPosition,
  updateGoalDetailItem,
  updateGoalProgressDetail,
  updateGoalProgressItem,
  updateGoalStatusDetail,
  updateGoalStatusItem,
} from '@/lib/goal-mutation-helpers'

describe('goal mutation helpers', () => {
  beforeEach(() => {
    vi.useRealTimers()
  })

  describeGoalSortAndTempBasics({ sortGoalsByPosition, buildTempGoal, expectProgressDerived: true })

  it('marks a temporary streak goal as progress-derived', () => {
    expect(buildTempGoal({
      title: 'Daily workout',
      targetValue: 30,
      unit: 'days',
      type: 'Streak',
    }, 'offline-goal-2', 4)).toMatchObject({
      type: 'Streak',
      isProgressDerived: true,
    })
  })

  it('computes the next goal position from current items', () => {
    expect(nextGoalPosition([])).toBe(0)
    expect(nextGoalPosition([
      makeGoal({ position: 1 }),
      makeGoal({ id: 'goal-2', position: 4 }),
    ])).toBe(5)
  })

  it('updates progress on list and detail models', () => {
    const goal = makeGoal({ currentValue: 2, targetValue: 8, progressPercentage: 25 })
    const detail = makeDetail(goal)

    expect(updateGoalProgressItem(goal, 6)).toMatchObject({
      currentValue: 6,
      progressPercentage: 75,
    })
    expect(updateGoalProgressDetail(detail, 6)).toMatchObject({
      goal: { currentValue: 6, progressPercentage: 75 },
      metrics: { progressPercentage: 75 },
    })
  })

  it('updates status on list and detail models', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-04-08T12:00:00.000Z'))
    const goal = makeGoal({ progressPercentage: 40 })
    const detail = makeDetail(goal)

    expect(updateGoalStatusItem(goal, 'Completed')).toMatchObject({
      status: 'Completed',
      progressPercentage: 100,
      completedAtUtc: '2025-04-08T12:00:00.000Z',
    })
    expect(updateGoalStatusDetail(detail, 'Completed')).toMatchObject({
      goal: { status: 'Completed', progressPercentage: 100 },
      metrics: { progressPercentage: 100 },
    })
  })

  it('updates goal detail fields and recalculates progress percentage', () => {
    const detail = makeDetail(makeGoal({ currentValue: 5, targetValue: 10, progressPercentage: 50 }))

    expect(updateGoalDetailItem(detail, {
      title: 'Write',
      targetValue: 20,
      unit: 'pages',
    })).toMatchObject({
      goal: {
        title: 'Write',
        targetValue: 20,
        unit: 'pages',
        progressPercentage: 25,
      },
      metrics: {
        progressPercentage: 25,
      },
    })
  })

  it('restores list snapshots and invalidates dependent queries', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
    const completed = goalKeys.list({ status: 'Completed' })
    const completedGoals = [makeGoal({ id: 'goal-done', status: 'Completed' })]
    const dependentKeys = [
      goalKeys.lists(),
      goalKeys.detail('goal-1'),
      goalKeys.metrics('goal-1'),
      habitKeys.list({}),
      habitKeys.detail('habit-1'),
    ]
    for (const key of [...dependentKeys, goalKeys.detail('goal-2')]) queryClient.setQueryData(key, [])
    queryClient.setQueryData(completed, completedGoals)

    restoreGoalLists(queryClient, [
      [goalKeys.lists(), [makeGoal()]],
      [completed, undefined],
    ])

    expect(queryClient.getQueryData(goalKeys.lists())).toEqual([makeGoal()])
    expect(queryClient.getQueryData(completed)).toEqual(completedGoals)

    await invalidateGoalQueries(queryClient, {
      goalId: 'goal-1',
      includeMetrics: true,
      includeHabits: true,
    })

    for (const key of [...dependentKeys, completed]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
    }
    expect(queryClient.getQueryState(goalKeys.detail('goal-2'))?.isInvalidated).toBe(false)
    queryClient.clear()
  })
})
