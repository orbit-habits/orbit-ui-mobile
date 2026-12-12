import { useAuthStore } from '@/stores/auth-store'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import {
  useGoals,
  useGoalDetail,
  useGoalMetrics,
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

const mockShowQueued = vi.fn()
const mockShowSuccess = vi.fn()
const mockShowError = vi.fn()
const mockSetGoalCompleted = vi.hoisted(() => vi.fn())

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({
    showError: mockShowError,
    showSuccess: mockShowSuccess,
    showInfo: vi.fn(),
    showToast: vi.fn(),
    showQueued: mockShowQueued,
    dismissToast: vi.fn(),
  }),
}))

vi.mock('@/lib/actions/goals', () => ({
  createGoal: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
  restoreGoal: vi.fn(),
  updateGoalProgress: vi.fn(),
  updateGoalStatus: vi.fn(),
  reorderGoals: vi.fn(),
}))

vi.mock('@/stores/ui-store', () => ({
  setUIAccountScope: vi.fn(),
  useUIStore: Object.assign(
    () => ({
      setGoalCompletedCelebration: mockSetGoalCompleted,
    }),
    {
      getState: () => ({
        setGoalCompletedCelebration: mockSetGoalCompleted,
      }),
    },
  ),
}))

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
    const { createGoal } = await import('@/lib/actions/goals')
    const created = createMockGoal({ id: 'created-goal', title: 'Read every day' })
    vi.mocked(createGoal).mockResolvedValue({ id: created.id })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const detail = { ...makeEnrichedHabitDetail(), id: 'habit-reading' }
    client.setQueryData(habitKeys.detail(detail.id), detail)
    client.setQueryData(goalKeys.list({}), [])
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children)
    let finishRefresh!: (response: Response) => void
    mockFetch.mockReturnValueOnce(new Promise<Response>((resolve) => { finishRefresh = resolve }))
    const { result } = renderHook(() => ({ goals: useGoals(), create: useCreateGoal() }), { wrapper })
    expect(result.current.goals.data?.allGoals).toEqual([])
    let finished = false
    let saving!: Promise<unknown>
    await act(async () => {
      saving = result.current.create.mutateAsync({ title: created.title, targetValue: 12, unit: 'books', habitIds: ['habit-reading'] }).then(() => { finished = true })
      await Promise.resolve()
    })
    await waitFor(() => expect(mockFetch).toHaveBeenCalled())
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

  it('calls createGoal action', async () => {
    const { createGoal } = await import('@/lib/actions/goals')
    const mockedCreateGoal = vi.mocked(createGoal)
    mockedCreateGoal.mockResolvedValue({ id: 'new-goal' } as any)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useCreateGoal(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        title: 'New Goal',
        targetValue: 10,
        unit: 'items',
      })
    })

    expect(mockedCreateGoal).toHaveBeenCalledWith({
      title: 'New Goal',
      targetValue: 10,
      unit: 'items',
    }, 'account-a')
  })
})

describe('useUpdateGoal', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls updateGoal action with goalId and data', async () => {
    const { updateGoal } = await import('@/lib/actions/goals')
    const mockedUpdateGoal = vi.mocked(updateGoal)
    mockedUpdateGoal.mockResolvedValue(undefined as any)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useUpdateGoal(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        goalId: 'g-1',
        data: { title: 'Updated', targetValue: 20, unit: 'books' },
      })
    })

    expect(mockedUpdateGoal).toHaveBeenCalledWith('g-1', {
      title: 'Updated',
      targetValue: 20,
      unit: 'books',
    }, 'account-a')
  })
})

describe('useDeleteGoal', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls deleteGoal action', async () => {
    const { deleteGoal } = await import('@/lib/actions/goals')
    const mockedDeleteGoal = vi.mocked(deleteGoal)
    mockedDeleteGoal.mockResolvedValue(undefined as any)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useDeleteGoal(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync('g-1')
    })

    expect(mockedDeleteGoal).toHaveBeenCalledWith('g-1', 'account-a')
  })

  it('shows an undo snackbar on successful delete and restores when undone', async () => {
    mockShowQueued.mockReset()
    const { deleteGoal, restoreGoal } = await import('@/lib/actions/goals')
    vi.mocked(deleteGoal).mockResolvedValue(undefined as never)
    vi.mocked(restoreGoal).mockResolvedValue(undefined as never)

    const { result } = renderHook(() => useDeleteGoal(), { wrapper: createWrapper() })

    await act(async () => {
      await result.current.mutateAsync('g-1')
    })

    expect(mockShowQueued).toHaveBeenCalledWith(
      'undo.goalDeleted',
      'undo.action',
      expect.any(Function),
      expect.any(Function),
    )

    const performUndo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    await act(async () => {
      performUndo()
    })

    await waitFor(() => expect(vi.mocked(restoreGoal)).toHaveBeenCalledWith('g-1', 'account-a'))
  })

  it('hands the same undo to the caller instead of the snackbar when the result dialog offers it', async () => {
    mockShowQueued.mockReset()
    const { deleteGoal, restoreGoal } = await import('@/lib/actions/goals')
    vi.mocked(deleteGoal).mockResolvedValue(undefined as never)
    vi.mocked(restoreGoal).mockReset().mockResolvedValue(undefined as never)
    const onDeleted = vi.fn()

    const { result } = renderHook(() => useDeleteGoal({ onDeleted }), { wrapper: createWrapper() })
    await act(async () => { await result.current.mutateAsync('g-1') })

    expect(mockShowQueued).not.toHaveBeenCalled()
    expect(onDeleted).toHaveBeenCalledOnce()
    await act(async () => { (onDeleted.mock.calls[0]![0] as () => void)() })
    await waitFor(() => expect(vi.mocked(restoreGoal)).toHaveBeenCalledWith('g-1', 'account-a'))
  })
})

describe('useRestoreGoal', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockShowSuccess.mockReset()
    mockShowError.mockReset()
  })

  it('calls restoreGoal action, invalidates goal lists, and confirms', async () => {
    const { restoreGoal } = await import('@/lib/actions/goals')
    vi.mocked(restoreGoal).mockResolvedValue(undefined as never)

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    queryClient.setQueryData(goalKeys.list({}), [])
    queryClient.setQueryData(goalKeys.detail('g-1'), {})
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children)

    const { result } = renderHook(() => useRestoreGoal(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync('g-1')
    })

    expect(vi.mocked(restoreGoal)).toHaveBeenCalledWith('g-1', 'account-a')
    expect(queryClient.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(goalKeys.detail('g-1'))?.isInvalidated).toBe(false)
    expect(mockShowSuccess).toHaveBeenCalledWith('undo.restored')
  })

  it('surfaces an error toast when restore fails', async () => {
    const { restoreGoal } = await import('@/lib/actions/goals')
    vi.mocked(restoreGoal).mockRejectedValue(new Error('nope'))

    const { result } = renderHook(() => useRestoreGoal(), { wrapper: createWrapper() })

    await act(async () => {
      try {
        await result.current.mutateAsync('g-1')
      } catch {
      }
    })

    expect(mockShowError).toHaveBeenCalledWith('undo.restoreFailed')
  })
})

describe('useUpdateGoalProgress', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockSetGoalCompleted.mockReset()
  })

  it('calls the progress action and enqueues one target completion', async () => {
    const { updateGoalProgress } = await import('@/lib/actions/goals')
    const mockedUpdateProgress = vi.mocked(updateGoalProgress)
    mockedUpdateProgress.mockResolvedValue(undefined as any)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useUpdateGoalProgress(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        goalId: 'g-1',
        data: { currentValue: 5, note: 'Halfway' },
        goalName: 'Ship Orbit',
        goalCount: 5,
        goalUnit: 'releases',
      })
    })

    expect(mockedUpdateProgress).toHaveBeenCalledWith('g-1', {
      currentValue: 5,
      note: 'Halfway',
    }, 'account-a')
    expect(mockSetGoalCompleted).toHaveBeenCalledWith({
      name: 'Ship Orbit',
      count: 5,
      unit: 'releases',
    })
    expect(mockSetGoalCompleted).toHaveBeenCalledTimes(1)
  })

  it('optimistically completes a manual goal when progress reaches its target', async () => {
    const { updateGoalProgress } = await import('@/lib/actions/goals')
    vi.mocked(updateGoalProgress).mockResolvedValue(undefined as never)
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
    expect(mockSetGoalCompleted).not.toHaveBeenCalled()
  })
})

describe('useUpdateGoalStatus', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockSetGoalCompleted.mockReset()
  })

  it('calls updateGoalStatus action', async () => {
    const { updateGoalStatus } = await import('@/lib/actions/goals')
    const mockedUpdateStatus = vi.mocked(updateGoalStatus)
    mockedUpdateStatus.mockResolvedValue(undefined as any)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useUpdateGoalStatus(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        goalId: 'g-1',
        data: { status: 'Completed' },
        goalName: 'Ship Orbit',
        goalCount: 12,
        goalUnit: 'releases',
      })
    })

    expect(mockedUpdateStatus).toHaveBeenCalledWith('g-1', { status: 'Completed' }, 'account-a')
    expect(mockSetGoalCompleted).toHaveBeenCalledWith({
      name: 'Ship Orbit',
      count: 12,
      unit: 'releases',
    })
    expect(mockSetGoalCompleted).toHaveBeenCalledTimes(1)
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

describe('useGoalMetrics', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('fetches goal metrics when id is provided', async () => {
    const metrics = { completionRate: 0.75, daysRemaining: 15 }
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(metrics),
    })

    const { result } = renderHook(() => useGoalMetrics('g-1'), {
      wrapper: createWrapper(),
    })

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toBeDefined()
  })

  it('does not fetch when id is null', () => {
    const { result } = renderHook(() => useGoalMetrics(null), {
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

  it('calls reorderGoals action', async () => {
    const { reorderGoals } = await import('@/lib/actions/goals')
    const mockedReorder = vi.mocked(reorderGoals)
    mockedReorder.mockResolvedValue(undefined as any)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useReorderGoals(), { wrapper })

    const positions = [
      { id: 'g-1', position: 0 },
      { id: 'g-2', position: 1 },
    ]

    await act(async () => {
      await result.current.mutateAsync(positions)
    })

    expect(mockedReorder).toHaveBeenCalledWith(positions, 'account-a')
  })

  it('rolls back on error', async () => {
    const { reorderGoals } = await import('@/lib/actions/goals')
    const mockedReorder = vi.mocked(reorderGoals)
    mockedReorder.mockRejectedValue(new Error('Server error'))

    const wrapper = createWrapper()
    const { result } = renderHook(() => useReorderGoals(), { wrapper })

    const positions = [
      { id: 'g-1', position: 1 },
      { id: 'g-2', position: 0 },
    ]

    act(() => {
      result.current.mutate(positions)
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
  })
})
