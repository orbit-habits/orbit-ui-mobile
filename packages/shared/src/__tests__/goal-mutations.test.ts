import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  describeGoalSortAndTempBasics,
  makeGoalDetailMutationFixture as makeDetail,
  makeGoalMutationFixture as makeGoal,
} from '../test-support/goal-mutation-fixtures'
import {
  buildTempGoal,
  getGoalProgressCelebration,
  getGoalStatusCelebration,
  nextGoalPosition,
  sortGoalsByPosition,
  updateGoalDetailItem,
  updateGoalListItem,
  updateGoalProgressDetail,
  updateGoalProgressItem,
  updateGoalStatusDetail,
  updateGoalStatusItem,
} from '../utils/goal-mutations'

describe('goal mutation utils', () => {
  beforeEach(() => {
    vi.useRealTimers()
  })

  describeGoalSortAndTempBasics({ sortGoalsByPosition, buildTempGoal })

  it('computes next position and updates goal detail, progress, and status', () => {
    const goal = makeGoal({ currentValue: 2, targetValue: 8, progressPercentage: 25 })
    const detail = makeDetail(goal)

    expect(nextGoalPosition([goal, makeGoal({ id: 'goal-2', position: 4 })])).toBe(5)
    expect(updateGoalProgressItem(goal, 6)).toMatchObject({
      currentValue: 6,
      progressPercentage: 75,
    })
    expect(updateGoalProgressDetail(detail, 6)).toMatchObject({
      goal: { currentValue: 6, progressPercentage: 75 },
      metrics: { progressPercentage: 75 },
    })
    expect(updateGoalDetailItem(detail, {
      title: 'Write',
      targetValue: 20,
      unit: 'pages',
    })).toMatchObject({
      goal: {
        title: 'Write',
        targetValue: 20,
        unit: 'pages',
        progressPercentage: 10,
      },
      metrics: {
        progressPercentage: 10,
      },
    })
  })

  it.each([
    { description: '', deadline: null, expected: { description: '', deadline: null } },
    { description: undefined, deadline: undefined, expected: { description: 'Read daily', deadline: '2026-06-30' } },
    { description: 'Read more books', deadline: '2026-12-31', expected: { description: 'Read more books', deadline: '2026-12-31' } },
  ])('applies description $description and deadline $deadline to list and detail caches', ({ description, deadline, expected }) => {
    const goal = makeGoal({ description: 'Read daily', deadline: '2026-06-30' })
    const detail = makeDetail(goal)
    const request = { title: goal.title, targetValue: goal.targetValue, unit: goal.unit, description, deadline }
    expect.soft(updateGoalListItem(goal, request)).toMatchObject(expected)
    expect.soft(updateGoalDetailItem(detail, request)?.goal).toMatchObject(expected)
    expect(goal).toMatchObject({ description: 'Read daily', deadline: '2026-06-30' })
  })

  it('marks completed goals with a completion timestamp and 100 percent progress', () => {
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
})

describe('goal completion notifications', () => {
  const names = { goalId: 'goal-reading', goalName: 'Read', goalCount: 12, goalUnit: 'books' }
  it('celebrates reaching the progress target and explicitly completing a goal', () => {
    expect(getGoalProgressCelebration({ ...names, data: { currentValue: 12 } })).toEqual({ name: 'Read', count: 12, unit: 'books' })
    expect(getGoalStatusCelebration({ ...names, data: { status: 'Completed' } })).toEqual({ name: 'Read', count: 12, unit: 'books' })
    expect(getGoalProgressCelebration({ ...names, data: { currentValue: 11 } })).toBeNull()
    expect(getGoalStatusCelebration({ ...names, data: { status: 'Active' } })).toBeNull()
  })
  it.each(['goalName', 'goalCount', 'goalUnit'] as const)('requires %s before celebrating', (field) => {
    const input = { ...names, [field]: undefined }
    expect(getGoalProgressCelebration({ ...input, data: { currentValue: 12 } })).toBeNull()
    expect(getGoalStatusCelebration({ ...input, data: { status: 'Completed' } })).toBeNull()
  })
})
