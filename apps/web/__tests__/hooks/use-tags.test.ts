import { makeEnrichedHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { useAuthStore } from '@/stores/auth-store'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { MutationObserver, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import React from 'react'
import { habitKeys, habitListMutationKey, tagKeys } from '@orbit/shared/query'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import type { HabitDetail, HabitScheduleItem } from '@orbit/shared/types/habit'
import { useAssignTags, useCreateTag, useDeleteTag, useRestoreTag, useSuggestTags, useTags, useUpdateTag } from '@/hooks/use-tags'

const mockShowQueued = vi.fn()
const mockShowSuccess = vi.fn()
const mockShowError = vi.fn()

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

vi.mock('@/lib/actions/tags', () => ({
  getTags: vi.fn(),
  createTag: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
  restoreTag: vi.fn(),
  assignTags: vi.fn(),
  suggestTags: vi.fn(),
}))

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

function makeHabit(overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  return {
    id: overrides.id ?? 'habit-1',
    title: overrides.title ?? 'Exercise',
    description: overrides.description ?? null,
    frequencyUnit: overrides.frequencyUnit ?? 'Day',
    frequencyQuantity: overrides.frequencyQuantity ?? 1,
    isBadHabit: overrides.isBadHabit ?? false,
    isCompleted: overrides.isCompleted ?? false,
    isGeneral: overrides.isGeneral ?? false,
    isFlexible: overrides.isFlexible ?? false,
    days: overrides.days ?? [],
    dueDate: overrides.dueDate ?? '2025-01-01',
    dueTime: overrides.dueTime ?? null,
    dueEndTime: overrides.dueEndTime ?? null,
    endDate: overrides.endDate ?? null,
    position: overrides.position ?? 0,
    checklistItems: overrides.checklistItems ?? [],
    createdAtUtc: overrides.createdAtUtc ?? '2025-01-01T00:00:00Z',
    scheduledDates: overrides.scheduledDates ?? ['2025-01-01'],
    isOverdue: overrides.isOverdue ?? false,
    reminderEnabled: overrides.reminderEnabled ?? false,
    reminderTimes: overrides.reminderTimes ?? [],
    scheduledReminders: overrides.scheduledReminders ?? [],
    slipAlertEnabled: overrides.slipAlertEnabled ?? false,
    tags: overrides.tags ?? [{ id: 'tag-1', name: 'Health', color: '#00ff00' }],
    children: overrides.children ?? [],
    hasSubHabits: overrides.hasSubHabits ?? false,
    flexibleTarget: overrides.flexibleTarget ?? null,
    flexibleCompleted: overrides.flexibleCompleted ?? null,
    linkedGoals: overrides.linkedGoals ?? [createMockGoal({ id: 'goal-1' })].map((goal) => ({
      id: goal.id,
      title: goal.title,
    })),
    instances: overrides.instances ?? [],
    searchMatches: overrides.searchMatches,
  }
}

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})

describe('web tag hooks', () => {
  it.each(['rename', 'delete', 'assign'] as const)('keeps B saved and refetched when tag %s on A fails', async (operation) => {
    const actions = await import('@/lib/actions/tags')
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const original = makeEnrichedHabitDetail()
    original.children[0]!.tags = original.tags
    const other = { ...makeEnrichedHabitDetail(), id: 'habit-b', tags: [], children: [] }
    const nextTag = { id: 'tag-3', name: 'Saved B', color: '#123456' }
    const saved = { ...other, tags: [nextTag], title: 'Saved B from server' }
    const key = habitKeys.detail(original.id)
    const otherKey = habitKeys.detail(other.id)
    queryClient.setQueryData(key, original)
    queryClient.setQueryData(otherKey, other)
    queryClient.setQueryData(tagKeys.lists(), [nextTag])
    const refetch = vi.fn<() => Promise<HabitDetail>>().mockResolvedValueOnce(saved)
      .mockImplementation(() => new Promise(() => {}))
    const observer = new QueryObserver(queryClient, { queryKey: otherKey, queryFn: refetch, staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})
    let rejectFirst!: (error: Error) => void
    const pending = () => new Promise<void>((_resolve, reject) => { rejectFirst = reject })
    vi.mocked(actions.updateTag).mockImplementation(pending)
    vi.mocked(actions.deleteTag).mockImplementation(pending)
    vi.mocked(actions.assignTags).mockImplementation((habitId) => habitId === other.id ? Promise.resolve() : pending())
    const { result, unmount } = renderHook(() => ({ rename: useUpdateTag(), remove: useDeleteTag(), first: useAssignTags(), second: useAssignTags() }), { wrapper: createWrapper(queryClient) })
    try {
      act(() => {
        if (operation === 'rename') result.current.rename.mutate({ tagId: 'tag-1', name: 'Pending', color: '#123456' })
        else if (operation === 'delete') result.current.remove.mutate('tag-1')
        else result.current.first.mutate({ habitId: 'child-1', tagIds: ['tag-3'] })
      })
      await waitFor(() => expect(rejectFirst).toBeTypeOf('function'))
      await act(() => result.current.second.mutateAsync({ habitId: other.id, tagIds: ['tag-3'] }))
      await waitFor(() => expect(queryClient.getQueryData(otherKey)).toEqual(saved))
      expect(refetch).toHaveBeenCalledOnce()
      await act(async () => { rejectFirst(new Error('A failed')) })
      await waitFor(() => expect([result.current.rename, result.current.remove, result.current.first].some((mutation) => mutation.isError)).toBe(true))
      expect(queryClient.getQueryData(otherKey)).toEqual(saved)
      expect(queryClient.getQueryData(key)).toEqual(original)
    } finally {
      unmount()
      unsubscribe()
      queryClient.clear()
    }
  })

  it('refreshes restored list tags while a detail refresh is still pending', async () => {
    const { restoreTag } = await import('@/lib/actions/tags')
    vi.mocked(restoreTag).mockResolvedValue(undefined)
    const queryClient = new QueryClient()
    const original = makeEnrichedHabitDetail()
    const listKey = habitKeys.list({})
    const restored = [makeHabit()]
    queryClient.setQueryData(habitKeys.detail(original.id), original)
    queryClient.setQueryData(listKey, [makeHabit({ tags: [] })])
    const detailObserver = new QueryObserver(queryClient, { queryKey: habitKeys.detail(original.id), queryFn: () => new Promise<HabitDetail>(() => {}), staleTime: Infinity })
    const listObserver = new QueryObserver(queryClient, { queryKey: listKey, queryFn: async () => restored, staleTime: Infinity })
    const unsubscribeDetail = detailObserver.subscribe(() => {})
    const unsubscribeList = listObserver.subscribe(() => {})
    const { result, unmount } = renderHook(() => useRestoreTag(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync('tag-1'))
      await waitFor(() => expect(queryClient.getQueryData(listKey)).toEqual(restored))
      expect(queryClient.getQueryState(habitKeys.detail(original.id))?.fetchStatus).toBe('fetching')
    } finally {
      unmount()
      unsubscribeDetail()
      unsubscribeList()
      queryClient.clear()
    }
  })

  it.each(['rename', 'delete', 'assign'] as const)('updates detail tags and embedded children on %s and rolls back failure', async (operation) => {
    const actions = await import('@/lib/actions/tags')
    let rejectWrite!: (error: Error) => void
    const pending = () => new Promise<void>((_resolve, reject) => { rejectWrite = reject })
    vi.mocked(actions.updateTag).mockImplementation(pending)
    vi.mocked(actions.deleteTag).mockImplementation(pending)
    vi.mocked(actions.assignTags).mockImplementation(pending)
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    const detail = makeEnrichedHabitDetail()
    detail.children[0]!.tags = detail.tags
    const key = habitKeys.detail(detail.id)
    queryClient.setQueryData(key, detail)
    queryClient.setQueryData(tagKeys.lists(), [{ id: 'tag-2', name: 'Health', color: '#123456' }])
    const { result } = renderHook(() => {
      const rename = useUpdateTag()
      const remove = useDeleteTag()
      const assign = useAssignTags()
      return () => operation === 'rename' ? rename.mutate({ tagId: 'tag-1', name: 'Renamed', color: '#123456' })
        : operation === 'delete' ? remove.mutate('tag-1') : assign.mutate({ habitId: 'child-1', tagIds: ['tag-2'] })
    }, { wrapper: createWrapper(queryClient) })
    act(() => result.current())
    const expected = operation === 'rename' ? [{ ...detail.tags![0], name: 'Renamed' }]
      : operation === 'delete' ? [] : [{ id: 'tag-2', name: 'Health', color: '#123456' }]
    await waitFor(() => expect(queryClient.getQueryData<HabitDetail>(key)?.children[0]?.tags).toEqual(expected))
    expect(queryClient.getQueryData<HabitDetail>(key)?.tags).toEqual(operation === 'assign' ? detail.tags : expected)
    await act(async () => { rejectWrite(new Error('Tag update failed')) })
    await waitFor(() => expect(queryClient.getQueryData(key)).toEqual(detail))
    queryClient.clear()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })
  it('invalidates every search page after renaming a tag without applying array updates to pages', async () => {
    const { updateTag } = await import('@/lib/actions/tags')
    vi.mocked(updateTag).mockResolvedValue(undefined)
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    const keys = [habitKeys.search({ search: 'Health', page: 1 }), habitKeys.search({ search: 'Focus', page: 2 })]
    const response = { items: [makeHabit()], page: 1, pageSize: 20, totalCount: 1, totalPages: 1 }
    for (const key of keys) queryClient.setQueryData(key, response)
    queryClient.setQueryData(habitKeys.list({}), response.items)
    const { result } = renderHook(() => useUpdateTag(), { wrapper: createWrapper(queryClient) })
    await act(() => result.current.mutateAsync({ tagId: 'tag-1', name: 'Focus', color: '#00ff00' }))
    for (const key of keys) {
      await waitFor(() => expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true))
      expect(queryClient.getQueryData(key)).toEqual(response)
    }
    queryClient.clear()
  })


  it('leaves Today with no tags when the list query rejects', async () => {
    const { getTags } = await import('@/lib/actions/tags')
    vi.mocked(getTags).mockRejectedValue(new Error('Unexpected API response shape for /api/tags'))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    const { result } = renderHook(() => useTags(), { wrapper: createWrapper(queryClient) })

    await waitFor(() => expect(queryClient.getQueryState(tagKeys.lists())?.status).toBe('error'))
    expect(result.current.tags).toEqual([])
  })

  it('creates a tag optimistically and remaps the temp id on success', async () => {
    const { createTag } = await import('@/lib/actions/tags')
    vi.mocked(createTag).mockResolvedValue({ id: 'tag-2' })
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('temp-id')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    queryClient.setQueryData(tagKeys.lists(), [{ id: 'tag-1', name: 'Health', color: '#00ff00' }])

    const { result } = renderHook(() => useCreateTag(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ name: 'Focus', color: '#0000ff' })
    })

    expect(queryClient.getQueryData(tagKeys.lists())).toEqual([
      { id: 'tag-1', name: 'Health', color: '#00ff00' },
      { id: 'tag-2', name: 'Focus', color: '#0000ff' },
    ])
  })

  it('updates tag names/colors across both tag and habit caches', async () => {
    const { updateTag } = await import('@/lib/actions/tags')
    vi.mocked(updateTag).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(undefined), 50)),
    )

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    queryClient.setQueryData(tagKeys.lists(), [{ id: 'tag-1', name: 'Health', color: '#00ff00' }])
    queryClient.setQueryData(habitKeys.lists(), [makeHabit()])

    const { result } = renderHook(() => useUpdateTag(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      result.current.mutate({ tagId: 'tag-1', name: 'Fitness', color: '#ff00ff' })
      await Promise.resolve()
    })

    expect(queryClient.getQueryData(tagKeys.lists())).toEqual([
      { id: 'tag-1', name: 'Fitness', color: '#ff00ff' },
    ])
    expect((queryClient.getQueryData(habitKeys.lists()) as HabitScheduleItem[])[0]?.tags).toEqual([
      { id: 'tag-1', name: 'Fitness', color: '#ff00ff' },
    ])
  })

  it('restores tag and habit caches when deleting a tag fails', async () => {
    const { deleteTag } = await import('@/lib/actions/tags')
    vi.mocked(deleteTag).mockRejectedValue(new Error('Delete failed'))

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    const initialTags = [{ id: 'tag-1', name: 'Health', color: '#00ff00' }]
    const initialHabits = [makeHabit()]
    queryClient.setQueryData(tagKeys.lists(), initialTags)
    queryClient.setQueryData(habitKeys.lists(), initialHabits)

    const { result } = renderHook(() => useDeleteTag(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await expect(result.current.mutateAsync('tag-1')).rejects.toThrow('Delete failed')
    })

    expect(queryClient.getQueryData(tagKeys.lists())).toEqual(initialTags)
    expect(queryClient.getQueryData(habitKeys.lists())).toEqual(initialHabits)
  })

  it('returns AI tag suggestions from the suggest action', async () => {
    const { suggestTags } = await import('@/lib/actions/tags')
    const response = {
      tags: [
        { name: 'Health', color: '#10b981', isExisting: true, id: 'tag-1' },
        { name: 'Reading', color: '#7c3aed', isExisting: false, id: null },
      ],
    }
    vi.mocked(suggestTags).mockResolvedValue(response)

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const { result } = renderHook(() => useSuggestTags(), {
      wrapper: createWrapper(queryClient),
    })

    let returned: unknown
    await act(async () => {
      returned = await result.current.mutateAsync({
        title: 'Morning run',
        description: null,
        language: 'en',
      })
    })

    expect(suggestTags).toHaveBeenCalledWith('Morning run', null, 'en', 'account-a')
    expect(returned).toEqual(response)
  })

  it('optimistically assigns tags onto the habit cache', async () => {
    const { assignTags } = await import('@/lib/actions/tags')
    vi.mocked(assignTags).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(undefined), 50)),
    )

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    queryClient.setQueryData(tagKeys.lists(), [
      { id: 'tag-1', name: 'Health', color: '#00ff00' },
      { id: 'tag-2', name: 'Focus', color: '#0000ff' },
    ])
    queryClient.setQueryData(habitKeys.lists(), [makeHabit()])

    const { result } = renderHook(() => useAssignTags(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      result.current.mutate({ habitId: 'habit-1', tagIds: ['tag-2'] })
      await Promise.resolve()
    })

    expect((queryClient.getQueryData(habitKeys.lists()) as HabitScheduleItem[])[0]?.tags).toEqual([
      { id: 'tag-2', name: 'Focus', color: '#0000ff' },
    ])
  })

  it('shows an undo snackbar on successful delete and restores when undone', async () => {
    const { deleteTag, restoreTag } = await import('@/lib/actions/tags')
    vi.mocked(deleteTag).mockResolvedValue(undefined)
    vi.mocked(restoreTag).mockResolvedValue(undefined)

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    queryClient.setQueryData(tagKeys.lists(), [{ id: 'tag-1', name: 'Health', color: '#00ff00' }])

    const { result } = renderHook(() => useDeleteTag(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync('tag-1')
    })

    expect(mockShowQueued).toHaveBeenCalledWith(
      'undo.tagDeleted',
      'undo.action',
      expect.any(Function),
      expect.any(Function),
    )

    const performUndo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    await act(async () => {
      performUndo()
    })

    await waitFor(() => expect(vi.mocked(restoreTag)).toHaveBeenCalledWith('tag-1', 'account-a'))
  })

  it('restores a tag, invalidates tag and habit lists, and confirms', async () => {
    const { restoreTag } = await import('@/lib/actions/tags')
    vi.mocked(restoreTag).mockResolvedValue(undefined)

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    const { result } = renderHook(() => useRestoreTag(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync('tag-1')
    })

    expect(vi.mocked(restoreTag)).toHaveBeenCalledWith('tag-1', 'account-a')
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: tagKeys.all })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
    expect(mockShowSuccess).toHaveBeenCalledWith('undo.restored')
  })

  it('refetches the habit lists after a habit write ends, not while it runs', async () => {
    const { restoreTag } = await import('@/lib/actions/tags')
    vi.mocked(restoreTag).mockResolvedValue(undefined)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const reads = vi.fn(async () => [makeHabit()])
    const stop = new QueryObserver(queryClient, { queryKey: habitKeys.list({ dateFrom: '2025-01-01' }), queryFn: reads, staleTime: Infinity }).subscribe(() => {})
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(1))
    let finish!: () => void
    const gate = new Promise<void>((resolve) => { finish = resolve })
    void new MutationObserver(queryClient, { mutationKey: habitListMutationKey, mutationFn: () => gate }).mutate()
    await waitFor(() => expect(queryClient.isMutating({ mutationKey: habitListMutationKey })).toBe(1))
    const { result } = renderHook(() => useRestoreTag(), { wrapper: createWrapper(queryClient) })

    await act(async () => {
      await result.current.mutateAsync('tag-1')
    })
    expect(reads).toHaveBeenCalledTimes(1)
    finish()
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(2))
    stop()
  })

  it('surfaces an error toast when restoring a tag fails', async () => {
    const { restoreTag } = await import('@/lib/actions/tags')
    vi.mocked(restoreTag).mockRejectedValue(new Error('nope'))

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })

    const { result } = renderHook(() => useRestoreTag(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      try {
        await result.current.mutateAsync('tag-1')
      } catch {
      }
    })

    expect(mockShowError).toHaveBeenCalledWith('undo.restoreFailed')
  })
})
