import { useAuthStore } from '@/stores/auth-store'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useUIStore } from '@/stores/ui-store'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { throughBffRoute } from '@/__tests__/support/bff-route-fetch'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import {
  useGoals,
  useGoalDetail,
  useCreateGoal,
  useUpdateGoal,
  useDeleteGoal,
  useRestoreGoal,
  useUpdateGoalProgress,
  useUpdateGoalStatus,
  useReorderGoals,
} from '@/hooks/use-goals'
import { makeEnrichedHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitKeys, goalKeys } from '@orbit/shared/query'
import type { Goal, GoalDetailWithMetrics, PaginatedGoalResponse } from '@orbit/shared/types/goal'
import { createMockGoal } from '@orbit/shared/__tests__/factories'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const { mockCookieStore } = vi.hoisted(() => ({ mockCookieStore: { get: vi.fn(), set: vi.fn() } }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: () => Promise.resolve(mockCookieStore) }))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

function apiCalls(method: string, path: string) {
  return mockFetch.mock.calls.filter(([url, init]) => {
    const sent = (init as RequestInit | undefined)?.method ?? 'GET'
    return sent === method && new URL(String(url), 'http://localhost').pathname === path
  })
}

function sentBody(method: string, path: string): unknown {
  return JSON.parse((apiCalls(method, path).at(-1)![1] as { body: string }).body) as unknown
}

function answerWrites(status = 204, body: unknown = null) {
  mockFetch.mockImplementation(() => Promise.resolve(
    status === 204 ? new Response(null, { status }) : Response.json(body, { status }),
  ))
}

function holdWrites() {
  const answers: ((response: Response) => void)[] = []
  mockFetch.mockImplementation(() => new Promise<Response>((resolve) => answers.push(resolve)))
  return {
    async answer(response: Response) {
      await waitFor(() => expect(answers.length).toBeGreaterThan(0))
      answers.shift()!(response)
    },
  }
}

function seededGoalCache(overrides: Partial<Goal> = {}) {
  const goal = createMockGoal({ id: 'g-1', title: 'Read 12 Books', targetValue: 12, unit: 'books', status: 'Active', ...overrides })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queryClient.setQueryData(goalKeys.lists(), [goal])
  queryClient.setQueryData<GoalDetailWithMetrics>(goalKeys.detail('g-1'), {
    goal: { ...goal, progressHistory: [] },
    metrics: { progressPercentage: goal.progressPercentage, velocityPerDay: 0, projectedCompletionDate: null, daysToDeadline: null, trackingStatus: 'on_track', habitAdherence: [] },
  })
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: queryClient }, children)
  return {
    queryClient,
    wrapper,
    listed: () => queryClient.getQueryData<Goal[]>(goalKeys.lists())?.[0],
    detailed: () => queryClient.getQueryData<GoalDetailWithMetrics>(goalKeys.detail('g-1'))?.goal,
  }
}

function toastMessage() {
  return useAppToastStore.getState().currentToast?.toast.message
}

function makePaginatedGoalResponse(items: Goal[]): PaginatedGoalResponse {
  return {
    items,
    page: 1,
    pageSize: 100,
    totalCount: items.length,
    totalPages: 1,
  }
}

function createWrapper(queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
})) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(
      QueryClientProvider,
      { client: queryClient },
      children,
    )
  }
}

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  mockCookieStore.get.mockImplementation((name: string) => (name === 'auth_token' ? { value: makeAccessToken('account-a') } : undefined))
  useAppToastStore.getState().dismissAllToasts()
  useUIStore.setState(useUIStore.getInitialState())
})

describe('useGoals', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('fetches and normalizes goals sorted by position', async () => {
    const goals = [
      createMockGoal({ id: 'g-1', title: 'Goal A', position: 2 }),
      createMockGoal({ id: 'g-2', title: 'Goal B', position: 0 }),
      createMockGoal({ id: 'g-3', title: 'Goal C', position: 1 }),
    ]
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makePaginatedGoalResponse(goals)),
    })

    const { result } = renderHook(() => useGoals(), { wrapper: createWrapper() })

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.allGoals).toHaveLength(3)
    expect(result.current.data!.allGoals[0]!.id).toBe('g-2')
    expect(result.current.data!.allGoals[1]!.id).toBe('g-3')
    expect(result.current.data!.allGoals[2]!.id).toBe('g-1')
  })

  it('populates goalsById map', async () => {
    const goals = [
      createMockGoal({ id: 'g-1' }),
      createMockGoal({ id: 'g-2', title: 'Lose Weight' }),
    ]
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makePaginatedGoalResponse(goals)),
    })

    const { result } = renderHook(() => useGoals(), { wrapper: createWrapper() })

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.goalsById.size).toBe(2)
    expect(result.current.data!.goalsById.get('g-1')?.title).toBe('Read 12 Books')
    expect(result.current.data!.goalsById.get('g-2')?.title).toBe('Lose Weight')
  })

  it('passes status filter to API', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve(
          makePaginatedGoalResponse([
            createMockGoal({ id: 'g-1', status: 'Completed' }),
          ]),
        ),
    })

    const { result } = renderHook(() => useGoals('Completed'), {
      wrapper: createWrapper(),
    })

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const calledUrl = mockFetch.mock.calls[0]![0] as string
    expect(calledUrl).toContain('status=Completed')
  })

  it('returns empty data for no goals', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makePaginatedGoalResponse([])),
    })

    const { result } = renderHook(() => useGoals(), { wrapper: createWrapper() })

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.goalsById.size).toBe(0)
    expect(result.current.data!.allGoals).toEqual([])
  })

  it('handles fetch error', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Internal Server Error' }),
    })

    const { result } = renderHook(() => useGoals(), { wrapper: createWrapper() })

    expect(result.current.isError).toBe(false)
    await act(async () => { await expect(result.current.refetch({ cancelRefetch: false, throwOnError: true })).rejects.toThrow() })
    await waitFor(() => expect(result.current.isError).toBe(true))
  })
})

describe('useCreateGoal', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('resolves creation only after the active Metas list includes the saved goal', async () => {
    const created = createMockGoal({ id: 'created-goal', title: 'Read every day' })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const detail = { ...makeEnrichedHabitDetail(), id: 'habit-reading' }
    client.setQueryData(habitKeys.detail(detail.id), detail)
    client.setQueryData(goalKeys.list({}), [])
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children)
    let finishRefresh!: (response: Response) => void
    const refresh = new Promise<Response>((resolve) => { finishRefresh = resolve })
    mockFetch.mockImplementation((url: string, init?: RequestInit) => (
      init?.method === 'POST' ? Promise.resolve(Response.json({ id: created.id })) : refresh
    ))
    const { result } = renderHook(() => ({ goals: useGoals(), create: useCreateGoal() }), { wrapper })
    expect(result.current.goals.data?.allGoals).toEqual([])
    let finished = false
    let saving!: Promise<unknown>
    await act(async () => {
      saving = result.current.create.mutateAsync({ title: created.title, targetValue: 12, unit: 'books', habitIds: ['habit-reading'] }).then(() => { finished = true })
      await Promise.resolve()
    })
    await waitFor(() => expect(apiCalls('GET', '/api/goals').length).toBeGreaterThan(0))
    expect(finished).toBe(false)
    await act(async () => {
      finishRefresh(new Response(JSON.stringify(makePaginatedGoalResponse([created])), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      await saving
    })
    await waitFor(() => expect(result.current.goals.data?.allGoals.map((goal) => goal.id)).toContain(created.id))
    expect(finished).toBe(true)
    expect(client.getQueryState(habitKeys.detail(detail.id))?.isInvalidated).toBe(true)
    client.clear()
  })

  it('posts the new goal to the API', async () => {
    answerWrites(200, { id: 'new-goal' })

    const { result } = renderHook(() => useCreateGoal(), { wrapper: createWrapper() })

    let created: unknown
    await act(async () => {
      created = await result.current.mutateAsync({
        title: 'New Goal',
        targetValue: 10,
        unit: 'items',
      })
    })

    expect(created).toEqual({ id: 'new-goal' })
    expect(apiCalls('POST', '/api/goals')).toHaveLength(1)
    expect(sentBody('POST', '/api/goals')).toEqual({ title: 'New Goal', targetValue: 10, unit: 'items' })
  })
})

describe('useUpdateGoal', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('puts the goal data to the API under the goal id', async () => {
    answerWrites()

    const { result } = renderHook(() => useUpdateGoal(), { wrapper: createWrapper() })

    await act(async () => {
      await result.current.mutateAsync({
        goalId: 'g-1',
        data: { title: 'Updated', targetValue: 20, unit: 'books' },
      })
    })

    expect(apiCalls('PUT', '/api/goals/g-1')).toHaveLength(1)
    expect(sentBody('PUT', '/api/goals/g-1')).toEqual({ title: 'Updated', targetValue: 20, unit: 'books' })
  })

  it('shows the new name, target, unit and deadline in the list and the page before the server answers', async () => {
    const server = holdWrites()
    const cache = seededGoalCache()
    const { result } = renderHook(() => useUpdateGoal(), { wrapper: cache.wrapper })

    let saved: Promise<unknown> = Promise.resolve()
    act(() => {
      saved = result.current.mutateAsync({ goalId: 'g-1', data: { title: 'Read 20 Novels', targetValue: 20, unit: 'novels', deadline: '2027-06-30' } })
    })

    await waitFor(() => expect(cache.listed()).toMatchObject({ title: 'Read 20 Novels', targetValue: 20, unit: 'novels', deadline: '2027-06-30' }))
    expect(cache.detailed()).toMatchObject({ title: 'Read 20 Novels', targetValue: 20, unit: 'novels', deadline: '2027-06-30' })
    expect(result.current.isPending).toBe(true)

    await server.answer(new Response(null, { status: 204 }))
    await act(async () => { await saved })
  })

  it('puts the goal back as it was when the server refuses the save', async () => {
    const server = holdWrites()
    const cache = seededGoalCache()
    const { result } = renderHook(() => useUpdateGoal(), { wrapper: cache.wrapper })

    act(() => {
      result.current.mutate({ goalId: 'g-1', data: { title: 'Read 20 Novels', targetValue: 20, unit: 'novels' } })
    })
    await waitFor(() => expect(cache.listed()?.title).toBe('Read 20 Novels'))

    await server.answer(Response.json({ error: 'Server error' }, { status: 500 }))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(cache.listed()).toMatchObject({ title: 'Read 12 Books', targetValue: 12, unit: 'books' })
    expect(cache.detailed()).toMatchObject({ title: 'Read 12 Books', targetValue: 12, unit: 'books' })
  })
})

describe('useDeleteGoal', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('deletes the goal through the API', async () => {
    answerWrites()

    const { result } = renderHook(() => useDeleteGoal(), { wrapper: createWrapper() })

    await act(async () => {
      await result.current.mutateAsync('g-1')
    })

    expect(apiCalls('DELETE', '/api/goals/g-1')).toHaveLength(1)
  })

  it('shows an undo snackbar on successful delete and restores when undone', async () => {
    answerWrites()

    const { result } = renderHook(() => useDeleteGoal(), { wrapper: createWrapper() })

    await act(async () => {
      await result.current.mutateAsync('g-1')
    })

    const shown = useAppToastStore.getState().currentToast?.toast
    expect(shown).toMatchObject({ message: 'undo.goalDeleted', actionLabel: 'undo.action' })
    expect(apiCalls('POST', '/api/goals/g-1/restore')).toHaveLength(0)

    await act(async () => {
      useAppToastStore.getState().triggerAction()
    })

    await waitFor(() => expect(apiCalls('POST', '/api/goals/g-1/restore')).toHaveLength(1))
  })

  it('hands the same undo to the caller instead of the snackbar when the result dialog offers it', async () => {
    answerWrites()
    let undo: (() => void) | undefined

    const { result } = renderHook(() => useDeleteGoal({ onDeleted: (offered) => { undo = offered } }), { wrapper: createWrapper() })
    await act(async () => { await result.current.mutateAsync('g-1') })

    expect(useAppToastStore.getState().currentToast).toBeNull()
    expect(apiCalls('POST', '/api/goals/g-1/restore')).toHaveLength(0)
    await act(async () => { undo!() })
    await waitFor(() => expect(apiCalls('POST', '/api/goals/g-1/restore')).toHaveLength(1))
  })
})

describe('useRestoreGoal', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('restores the goal, marks the goal lists stale, and confirms', async () => {
    answerWrites()

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    queryClient.setQueryData(goalKeys.list({}), [])
    expect(queryClient.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(false)
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children)

    const { result } = renderHook(() => useRestoreGoal(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync('g-1')
    })

    expect(apiCalls('POST', '/api/goals/g-1/restore')).toHaveLength(1)
    expect(queryClient.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(true)
    expect(toastMessage()).toBe('undo.restored')
  })

  it('surfaces an error toast when restore fails', async () => {
    answerWrites(400, { error: 'nope' })

    const { result } = renderHook(() => useRestoreGoal(), { wrapper: createWrapper() })

    await act(async () => {
      await expect(result.current.mutateAsync('g-1')).rejects.toThrow('nope')
    })

    expect(apiCalls('POST', '/api/goals/g-1/restore')).toHaveLength(1)
    expect(toastMessage()).toBe('undo.restoreFailed')
  })
})

describe('useUpdateGoalProgress', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('puts the progress to the API and enqueues one target completion', async () => {
    answerWrites()

    const { result } = renderHook(() => useUpdateGoalProgress(), { wrapper: createWrapper() })

    await act(async () => {
      await result.current.mutateAsync({
        goalId: 'g-1',
        data: { currentValue: 5, note: 'Halfway' },
        goalName: 'Ship Orbit',
        goalCount: 5,
        goalUnit: 'releases',
      })
    })

    expect(apiCalls('PUT', '/api/goals/g-1/progress')).toHaveLength(1)
    expect(sentBody('PUT', '/api/goals/g-1/progress')).toEqual({ currentValue: 5, note: 'Halfway' })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    expect(useUIStore.getState().goalCompletedCelebration).toEqual({
      name: 'Ship Orbit',
      count: 5,
      unit: 'releases',
    })
  })

  it('optimistically completes a manual goal when progress reaches its target', async () => {
    answerWrites()
    const goal = createMockGoal({
      id: 'g-1',
      currentValue: 11,
      targetValue: 12,
      progressPercentage: 92,
      status: 'Active',
      isProgressDerived: false,
    })
    const detail: GoalDetailWithMetrics = {
      goal: { ...goal, progressHistory: [] },
      metrics: {
        progressPercentage: 92,
        velocityPerDay: 0,
        projectedCompletionDate: null,
        daysToDeadline: null,
        trackingStatus: 'on_track',
        habitAdherence: [],
      },
    }
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    queryClient.setQueryData(goalKeys.lists(), [goal])
    queryClient.setQueryData(goalKeys.detail('g-1'), detail)
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children)
    const { result } = renderHook(() => useUpdateGoalProgress(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        goalId: 'g-1',
        data: { currentValue: 12 },
      })
    })

    expect(queryClient.getQueryData<Goal[]>(goalKeys.lists())?.[0]?.status).toBe('Completed')
    expect(queryClient.getQueryData<GoalDetailWithMetrics>(goalKeys.detail('g-1'))?.goal.status).toBe('Completed')
    expect(useUIStore.getState().goalCompletedCelebration).toBeNull()
  })
})

describe('useUpdateGoalStatus', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('puts the status to the API and enqueues one completion celebration', async () => {
    answerWrites()

    const { result } = renderHook(() => useUpdateGoalStatus(), { wrapper: createWrapper() })

    await act(async () => {
      await result.current.mutateAsync({
        goalId: 'g-1',
        data: { status: 'Completed' },
        goalName: 'Ship Orbit',
        goalCount: 12,
        goalUnit: 'releases',
      })
    })

    expect(apiCalls('PUT', '/api/goals/g-1/status')).toHaveLength(1)
    expect(sentBody('PUT', '/api/goals/g-1/status')).toEqual({ status: 'Completed' })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    expect(useUIStore.getState().goalCompletedCelebration).toEqual({
      name: 'Ship Orbit',
      count: 12,
      unit: 'releases',
    })
  })

  it.each(['Abandoned', 'Completed'] as const)('shows the goal as %s in the list and the page before the server answers, and celebrates only after', async (status) => {
    const server = holdWrites()
    const cache = seededGoalCache()
    const { result } = renderHook(() => useUpdateGoalStatus(), { wrapper: cache.wrapper })

    let saved: Promise<unknown> = Promise.resolve()
    act(() => {
      saved = result.current.mutateAsync({ goalId: 'g-1', data: { status }, goalName: 'Read 12 Books', goalCount: 12, goalUnit: 'books' })
    })

    await waitFor(() => expect(cache.listed()?.status).toBe(status))
    expect(cache.detailed()?.status).toBe(status)
    expect(useUIStore.getState().goalCompletedCelebration).toBeNull()

    await server.answer(new Response(null, { status: 204 }))
    await act(async () => { await saved })
    expect(useUIStore.getState().goalCompletedCelebration).toEqual(status === 'Completed' ? { name: 'Read 12 Books', count: 12, unit: 'books' } : null)
  })

  it('shows a reopened goal as active before the server answers', async () => {
    const server = holdWrites()
    const cache = seededGoalCache({ status: 'Abandoned' })
    const { result } = renderHook(() => useUpdateGoalStatus(), { wrapper: cache.wrapper })

    act(() => {
      result.current.mutate({ goalId: 'g-1', data: { status: 'Active' }, goalName: 'Read 12 Books' })
    })

    await waitFor(() => expect(cache.listed()?.status).toBe('Active'))
    expect(cache.detailed()?.status).toBe('Active')
    await server.answer(new Response(null, { status: 204 }))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
  })

  it('puts the goal back to active when the server refuses the new status', async () => {
    const server = holdWrites()
    const cache = seededGoalCache()
    const { result } = renderHook(() => useUpdateGoalStatus(), { wrapper: cache.wrapper })

    act(() => {
      result.current.mutate({ goalId: 'g-1', data: { status: 'Abandoned' }, goalName: 'Read 12 Books' })
    })
    await waitFor(() => expect(cache.listed()?.status).toBe('Abandoned'))

    await server.answer(Response.json({ error: 'Server error' }, { status: 500 }))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(cache.listed()?.status).toBe('Active')
    expect(cache.detailed()?.status).toBe('Active')
  })
})

describe('useGoalDetail', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('fetches goal detail when id is provided', async () => {
    const goalDetail = {
      ...createMockGoal({ id: 'g-1', title: 'Read 12 Books' }),
      metrics: { completionRate: 0.5, daysRemaining: 30 },
    }
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(goalDetail),
    })

    const { result } = renderHook(() => useGoalDetail('g-1'), {
      wrapper: createWrapper(),
    })

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toBeDefined()
  })

  it('does not fetch when id is null', () => {
    const { result } = renderHook(() => useGoalDetail(null), {
      wrapper: createWrapper(),
    })

    expect(result.current.fetchStatus).toBe('idle')
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('useReorderGoals', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('puts the new positions to the API', async () => {
    answerWrites()

    const { result } = renderHook(() => useReorderGoals(), { wrapper: createWrapper() })

    const positions = [
      { id: 'g-1', position: 0 },
      { id: 'g-2', position: 1 },
    ]

    await act(async () => {
      await result.current.mutateAsync(positions)
    })

    expect(apiCalls('PUT', '/api/goals/reorder')).toHaveLength(1)
    expect(sentBody('PUT', '/api/goals/reorder')).toEqual({ positions })
  })

  it('rolls back on error', async () => {
    answerWrites(500, { error: 'Server error' })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const first = createMockGoal({ id: 'g-1', position: 0 })
    const second = createMockGoal({ id: 'g-2', position: 1 })
    queryClient.setQueryData(goalKeys.lists(), [first, second])
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children)
    const { result } = renderHook(() => useReorderGoals(), { wrapper })

    const positions = [
      { id: 'g-1', position: 1 },
      { id: 'g-2', position: 0 },
    ]

    act(() => {
      result.current.mutate(positions)
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(queryClient.getQueryData<Goal[]>(goalKeys.lists())?.map((goal) => [goal.id, goal.position])).toEqual([['g-1', 0], ['g-2', 1]])
  })
})

describe('account guard on goal writes', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    vi.stubGlobal('fetch', throughBffRoute(mockFetch))
  })
  afterEach(() => {
    vi.stubGlobal('fetch', mockFetch)
  })

  it.each<{
    name: string
    invoke: (wrapper: ReturnType<typeof createWrapper>) => () => Promise<unknown>
  }>([
    {
      name: 'useCreateGoal',
      invoke: (wrapper) => {
        const { result } = renderHook(() => useCreateGoal(), { wrapper })
        return () => result.current.mutateAsync({ title: 'New Goal', targetValue: 10, unit: 'items' })
      },
    },
    {
      name: 'useUpdateGoal',
      invoke: (wrapper) => {
        const { result } = renderHook(() => useUpdateGoal(), { wrapper })
        return () => result.current.mutateAsync({ goalId: 'g-1', data: { title: 'Updated', targetValue: 20, unit: 'books' } })
      },
    },
    {
      name: 'useDeleteGoal',
      invoke: (wrapper) => {
        const { result } = renderHook(() => useDeleteGoal(), { wrapper })
        return () => result.current.mutateAsync('g-1')
      },
    },
    {
      name: 'useRestoreGoal',
      invoke: (wrapper) => {
        const { result } = renderHook(() => useRestoreGoal(), { wrapper })
        return () => result.current.mutateAsync('g-1')
      },
    },
    {
      name: 'useUpdateGoalProgress',
      invoke: (wrapper) => {
        const { result } = renderHook(() => useUpdateGoalProgress(), { wrapper })
        return () => result.current.mutateAsync({ goalId: 'g-1', data: { currentValue: 5 } })
      },
    },
    {
      name: 'useUpdateGoalStatus',
      invoke: (wrapper) => {
        const { result } = renderHook(() => useUpdateGoalStatus(), { wrapper })
        return () => result.current.mutateAsync({ goalId: 'g-1', data: { status: 'Completed' } })
      },
    },
    {
      name: 'useReorderGoals',
      invoke: (wrapper) => {
        const { result } = renderHook(() => useReorderGoals(), { wrapper })
        return () => result.current.mutateAsync([{ id: 'g-1', position: 0 }])
      },
    },
  ])('$name is refused by the route and reaches no API when the cookie holds another account', async ({ invoke }) => {
    answerWrites(200, { id: 'new-goal' })
    mockCookieStore.get.mockImplementation((name: string) => (
      name === 'auth_token' ? { value: makeAccessToken('account-b') } : undefined
    ))
    const mutate = invoke(createWrapper())

    await act(async () => {
      await expect(mutate()).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_CHANGED' })
    })

    expect(mockFetch).not.toHaveBeenCalled()
    expect(toastMessage()).toBe('errors.api.accountChanged')
  })
})
