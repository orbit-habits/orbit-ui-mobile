import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createGoalStatusActions } from '../utils/goal-status-actions'

const mutateAsync = vi.fn<(write: unknown) => Promise<unknown>>()
const refetchDetail = vi.fn()
const showError = vi.fn()
const onStatusSaved = vi.fn()
const goal = { goalId: 'goal-1', goalName: 'Read', goalCount: 12, goalUnit: 'books', refetchDetail, onStatusSaved }
const actions = (isPending = false) => createGoalStatusActions(goal, { updateStatus: { isPending, mutateAsync }, translate: (key) => key, showError })

describe('createGoalStatusActions', () => {
  beforeEach(() => { vi.clearAllMocks(); mutateAsync.mockResolvedValue(undefined) })

  it('saves each status, and only a completed goal carries its count', async () => {
    await actions().markCompleted()
    await actions().markAbandoned()
    await actions().reactivate()
    expect(mutateAsync.mock.calls.map(([write]) => write)).toEqual([
      { goalId: 'goal-1', data: { status: 'Completed' }, goalName: 'Read', goalCount: 12, goalUnit: 'books' },
      { goalId: 'goal-1', data: { status: 'Abandoned' }, goalName: 'Read' },
      { goalId: 'goal-1', data: { status: 'Active' }, goalName: 'Read' },
    ])
    expect(refetchDetail).toHaveBeenCalledTimes(3)
  })

  it('reports an abandoned and a reactivated goal, and leaves a completed goal to its celebration', async () => {
    await actions().markCompleted()
    expect(onStatusSaved).not.toHaveBeenCalled()
    await actions().markAbandoned()
    await actions().reactivate()
    expect(onStatusSaved.mock.calls).toEqual([['Abandoned'], ['Active']])
  })

  it('does nothing while a save runs', async () => {
    await actions(true).markCompleted()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('shows a failure, does not read the goal again and reports no saved status', async () => {
    mutateAsync.mockRejectedValue(new Error('offline'))
    await actions().reactivate()
    expect(showError).toHaveBeenCalledTimes(1)
    expect(refetchDetail).not.toHaveBeenCalled()
    expect(onStatusSaved).not.toHaveBeenCalled()
  })
})
