import allowanceRefusals from '../test-support/astra-allowance-refusals.fixture.json'
import { describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/query-core'
import { ApiClientError } from '../utils/error-utils'
import type {
  ActionResult,
} from '../types/index'
import {
  classifySendFailure,
  invalidateAgentQueries,
  reconcileAgentQueries,
  selectActionInvalidations,
} from '../hooks/chat-composer-core'

function makeAction(overrides: Partial<ActionResult> = {}): ActionResult {
  return {
    type: 'CreateHabit',
    status: 'Success',
    entityId: null,
    entityName: null,
    error: null,
    field: null,
    suggestedSubHabits: null,
    conflictWarning: null,
    ...overrides,
  }
}

describe('classifySendFailure', () => {
  it.each(allowanceRefusals)('classifies the producer $period refusal in $locale as a limit', ({ body }) => {
    expect(classifySendFailure({ status: 403, code: body.errorCode, reason: body.error }).kind).toBe('limit')
  })

  it('classifies a daily ceiling independently of the message allowance', () => {
    expect(classifySendFailure({ status: 400, code: 'AI_DAILY_BUDGET_EXCEEDED', reason: 'Daily budget reached' }).kind).toBe('dailyBudget')
  })

  it('classifies a 408 as a timeout', () => {
    const result = classifySendFailure({ status: 408, reason: 'CHAT_TIMEOUT' })
    expect(result.kind).toBe('timeout')
  })

  it('classifies a 403 with a non-upgrade reason as a limit', () => {
    const result = classifySendFailure({ status: 403, reason: 'Daily message limit reached' })
    expect(result.kind).toBe('limit')
  })

  it('classifies a daily Astra 403 PAY_GATE as a limit', () => {
    const result = classifySendFailure({
      status: 403,
      code: 'PAY_GATE',
      reason: "You've reached your daily AI message limit (5).",
    })
    expect(result.kind).toBe('limit')
  })

  it('classifies a premium denial reason as an upgrade', () => {
    const result = classifySendFailure({ status: 403, reason: 'Premium plan required to use AI' })
    expect(result.kind).toBe('upgrade')
    expect(result.upgrade.shouldUpgrade).toBe(true)
  })

  it('classifies a PAY_GATE code as an upgrade regardless of status', () => {
    const result = classifySendFailure({ status: 500, code: 'PAY_GATE', reason: 'blocked' })
    expect(result.kind).toBe('upgrade')
  })

  it('classifies an unknown failure as generic', () => {
    const result = classifySendFailure({ status: 500, reason: 'Something broke' })
    expect(result.kind).toBe('generic')
    expect(result.reason).toBe('Something broke')
  })
})

describe('selectActionInvalidations', () => {
  it('flags habits when a successful habit action is present', () => {
    expect(selectActionInvalidations([makeAction({ type: 'CreateHabit' })])).toEqual({
      habits: true,
      goals: false,
      tags: false,
    })
  })

  it('flags goals when a successful goal action is present', () => {
    expect(selectActionInvalidations([makeAction({ type: 'CreateGoal' })])).toEqual({
      habits: false,
      goals: true,
      tags: false,
    })
  })

  it('flags habits when an unlog succeeds', () => {
    expect(selectActionInvalidations([makeAction({ type: 'UnlogHabit' })])).toEqual({
      habits: true,
      goals: false,
      tags: false,
    })
  })

  it('flags nothing when an unlog fails', () => {
    expect(
      selectActionInvalidations([makeAction({ type: 'UnlogHabit', status: 'Failed' })]),
    ).toEqual({ habits: false, goals: false, tags: false })
  })

  it('flags habits and goals when an unlog and goal creation succeed', () => {
    expect(
      selectActionInvalidations([
        makeAction({ type: 'UnlogHabit' }),
        makeAction({ type: 'CreateGoal' }),
      ]),
    ).toEqual({ habits: true, goals: true, tags: false })
  })

  it('flags nothing for an unknown action type', () => {
    expect(selectActionInvalidations([makeAction({ type: 'UnknownAction' })])).toEqual({
      habits: false,
      goals: false,
      tags: false,
    })
  })

  it('flags both when successful habit and goal actions are present', () => {
    expect(
      selectActionInvalidations([
        makeAction({ type: 'CreateHabit' }),
        makeAction({ type: 'UpdateGoal' }),
      ]),
    ).toEqual({ habits: true, goals: true, tags: false })
  })

  it('flags tags and habits when a successful tag action is present', () => {
    expect(selectActionInvalidations([makeAction({ type: 'CreateTag' })])).toEqual({
      habits: true,
      goals: false,
      tags: true,
    })
  })

  it('flags habits when a habit reorder succeeds', () => {
    expect(selectActionInvalidations([makeAction({ type: 'ReorderHabits' })])).toEqual({
      habits: true,
      goals: false,
      tags: false,
    })
  })

  it('flags goals when a goal reorder succeeds', () => {
    expect(selectActionInvalidations([makeAction({ type: 'ReorderGoals' })])).toEqual({
      habits: false,
      goals: true,
      tags: false,
    })
  })

  it('flags nothing when no action succeeded', () => {
    expect(
      selectActionInvalidations([makeAction({ type: 'CreateHabit', status: 'Failed' })]),
    ).toEqual({ habits: false, goals: false, tags: false })
  })

  it('flags nothing for an empty or undefined action list', () => {
    expect(selectActionInvalidations(undefined)).toEqual({
      habits: false,
      goals: false,
      tags: false,
    })
    expect(selectActionInvalidations([])).toEqual({ habits: false, goals: false, tags: false })
  })
})

describe('invalidateAgentQueries', () => {
  it('refetches inactive affected queries before interruption recovery completes', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let revision = 1
    const habits = { queryKey: ['habits'], queryFn: () => Promise.resolve(revision) }
    const goals = { queryKey: ['goals'], queryFn: () => Promise.resolve(revision) }
    try {
      await Promise.all([queryClient.fetchQuery(habits), queryClient.fetchQuery(goals)])
      revision = 2
      await reconcileAgentQueries(queryClient)
      expect(queryClient.getQueryData(habits.queryKey)).toBe(2)
      expect(queryClient.getQueryData(goals.queryKey)).toBe(2)
    } finally {
      queryClient.clear()
    }
  })

  it('does not fail the refresh for a cached habit that is gone', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const gone = { queryKey: ['habits', 'detail', 'gone'], queryFn: () => Promise.reject(new ApiClientError(404, 'That habit is not here any more.')) }
    const goals = { queryKey: ['goals'], queryFn: () => Promise.resolve(1) }
    try {
      await Promise.all([queryClient.fetchQuery(goals), expect(queryClient.fetchQuery(gone)).rejects.toMatchObject({ status: 404 })])
      await expect(reconcileAgentQueries(queryClient)).resolves.toBeUndefined()
    } finally {
      queryClient.clear()
    }
  })

  it('does not fail the refresh for a mounted read that a write cancels before its first answer', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const month = { queryKey: ['habits', 'calendar', 'month'], queryFn: () => new Promise<number>(() => {}) }
    const closeScreen = new QueryObserver(queryClient, month).subscribe(() => {})
    try {
      await queryClient.cancelQueries({ queryKey: month.queryKey })
      const refresh = reconcileAgentQueries(queryClient)
      await vi.waitFor(() => { expect(queryClient.isFetching({ queryKey: month.queryKey })).toBe(1) })
      await queryClient.cancelQueries({ queryKey: month.queryKey })
      await expect(refresh).resolves.toBeUndefined()
    } finally {
      closeScreen()
      queryClient.clear()
    }
  })

  it('still fails the refresh when a cached query fails for another reason', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const down = { queryKey: ['goals'], queryFn: () => Promise.reject(new ApiClientError(500, 'Server error')) }
    try {
      await expect(queryClient.fetchQuery(down)).rejects.toMatchObject({ status: 500 })
      await expect(reconcileAgentQueries(queryClient)).rejects.toMatchObject({ status: 500 })
    } finally {
      queryClient.clear()
    }
  })

  it('keeps the surviving invalidations without the retired query family', async () => {
    const invalidatedKeys: (readonly unknown[])[] = []
    const queryClient = {
      invalidateQueries: async ({ queryKey }: { queryKey: readonly unknown[] }) => {
        invalidatedKeys.push(queryKey)
      },
      isMutating: () => 0,
    }
    await invalidateAgentQueries(queryClient as never)
    const retiredQueryKey = ['user', 'Facts'].join('')
    expect(invalidatedKeys).not.toContainEqual([retiredQueryKey])
    expect(invalidatedKeys).toContainEqual(['habits'])
    expect(invalidatedKeys).toContainEqual(['profile'])
  })
})
