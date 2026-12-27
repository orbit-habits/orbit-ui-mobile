import { expect, it, vi } from 'vitest'
import { createMockGoal } from '../__tests__/factories'
import type { Goal, GoalDetailWithMetrics } from '../types/goal'
import type { buildTempGoal as BuildTempGoalFn, sortGoalsByPosition as SortGoalsFn } from '../utils/goal-mutations'

export function makeGoalMutationFixture(overrides: Partial<Goal> = {}): Goal {
  return createMockGoal({
    title: 'Read',
    targetValue: 10,
    currentValue: 2,
    createdAtUtc: '2025-01-01T00:00:00.000Z',
    progressPercentage: 20,
    ...overrides,
  })
}

export function makeGoalDetailMutationFixture(goal: Goal): GoalDetailWithMetrics {
  return {
    goal: { ...goal, progressHistory: [] },
    metrics: {
      progressPercentage: goal.progressPercentage,
      velocityPerDay: 0,
      projectedCompletionDate: null,
      daysToDeadline: null,
      trackingStatus: 'on_track',
      habitAdherence: [],
    },
  }
}

export function describeGoalSortAndTempBasics({
  sortGoalsByPosition,
  buildTempGoal,
  expectProgressDerived,
}: {
  sortGoalsByPosition: typeof SortGoalsFn
  buildTempGoal: typeof BuildTempGoalFn
  expectProgressDerived?: boolean
}): void {
  it('sorts goals by position then creation time', () => {
    const goals = [
      makeGoalMutationFixture({ id: 'b', position: 1, createdAtUtc: '2025-01-03T00:00:00.000Z' }),
      makeGoalMutationFixture({ id: 'a', position: 0, createdAtUtc: '2025-01-02T00:00:00.000Z' }),
      makeGoalMutationFixture({ id: 'c', position: 1, createdAtUtc: '2025-01-01T00:00:00.000Z' }),
    ]

    expect(goals.sort(sortGoalsByPosition).map((goal) => goal.id)).toEqual(['a', 'c', 'b'])
  })

  it('builds a temporary goal with normalized defaults', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-04-08T12:00:00.000Z'))

    expect(
      buildTempGoal(
        {
          title: 'Workout',
          targetValue: 4,
          unit: 'sessions',
        },
        'offline-goal-1',
        3,
      ),
    ).toMatchObject({
      id: 'offline-goal-1',
      title: 'Workout',
      targetValue: 4,
      currentValue: 0,
      unit: 'sessions',
      status: 'Active',
      position: 3,
      progressPercentage: 0,
      ...(expectProgressDerived ? { isProgressDerived: false } : {}),
    })
  })
}
