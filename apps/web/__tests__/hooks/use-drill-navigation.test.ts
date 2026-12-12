import { buildChildrenIndex, getChildrenFromIndex, computeParentPromptChain } from '@orbit/shared/utils'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook as renderHookBase, act, waitFor, cleanup, type RenderHookOptions } from '@testing-library/react'
import type { HabitDetail, NormalizedHabit } from '@orbit/shared/types/habit'
import { habitKeys } from '@orbit/shared/query'
import { validateReminderSelection } from '@orbit/shared/validation'

vi.mock('next-intl', () => ({
  useTranslations: () => {
    const t = (key: string) => key
    return t
  },
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: { getState: () => ({ confirmSessionRefreshFailure: vi.fn(), recoverSessionRefreshFailure: vi.fn() }) },
}))

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

import { useDrillNavigation } from '@/hooks/use-drill-navigation'
import { registerOverlay, unregisterOverlay } from '@/lib/overlay-stack'

const clients: QueryClient[] = []

function renderHook<Result, Props>(callback: (props: Props) => Result, options?: RenderHookOptions<Props>) {
  const client = new QueryClient()
  clients.push(client)
  function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return createElement(QueryClientProvider, { client }, children)
  }
  return renderHookBase(callback, { ...options, wrapper: Wrapper })
}

afterEach(() => {
  cleanup()
  for (const client of clients) client.clear()
  clients.length = 0
  vi.useRealTimers()
})

function pressEscape() {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
}

function makeHabit(overrides: Partial<NormalizedHabit> = {}): NormalizedHabit {
  return {
    id: 'h1',
    title: 'Test',
    description: '',
    frequencyUnit: null,
    frequencyQuantity: null,
    isBadHabit: false,
    isCompleted: false,
    isGeneral: false,
    isFlexible: false,
    days: [],
    dueDate: '2025-01-15',
    dueTime: '',
    dueEndTime: '',
    endDate: '',
    position: 0,
    checklistItems: [],
    createdAtUtc: '2025-01-01T00:00:00Z',
    parentId: null,
    scheduledDates: [],
    isOverdue: false,
    reminderEnabled: false,
    reminderTimes: [],
    scheduledReminders: [],
    slipAlertEnabled: false,
    tags: [],
    hasSubHabits: true,
    flexibleTarget: null,
    flexibleCompleted: 0,
    isLoggedInRange: false,
    linkedGoals: [],
    instances: [],
    searchMatches: null,
    ...overrides,
  } as NormalizedHabit
}

function makeDetailResponse(): HabitDetail {
  return {
    id: 'parent1',
    title: 'Parent',
    description: '',
    frequencyUnit: null,
    frequencyQuantity: null,
    isBadHabit: false,
    isCompleted: false,
    isGeneral: false,
    isFlexible: false,
    days: [],
    dueDate: '2025-01-15',
    dueTime: null,
    dueEndTime: null,
    endDate: null,
    position: 0,
    checklistItems: [],
    createdAtUtc: '2025-01-01T00:00:00Z',
    reminderEnabled: false,
    reminderTimes: [],
    scheduledReminders: [],
    children: [
      {
        id: 'child1',
        title: 'Child 1',
        description: '',
        frequencyUnit: null,
        frequencyQuantity: null,
        isBadHabit: false,
        isCompleted: false,
        isGeneral: false,
        isFlexible: false,
        days: [],
        dueDate: '2025-01-15',
        dueTime: null,
        dueEndTime: null,
        endDate: null,
        position: 0,
        checklistItems: [],
        children: [],
      },
    ],
  }
}

describe('useDrillNavigation', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('uses fresh enclosing children after undo and fresh direct parents after drilling again', async () => {
    const parent = { ...makeDetailResponse(), id: '00000000-0000-4000-8000-000000000001' }
    const completed = { ...parent.children[0]!, id: 'branch', isCompleted: true, children: [{ ...parent.children[0]!, id: 'leaf', isCompleted: true }] }
    const sibling = { ...parent.children[0]!, id: 'sibling' }
    parent.children = [completed, sibling]
    const branch = { ...parent, ...completed, parentId: parent.id }
    mockFetch.mockResolvedValueOnce(Response.json(parent)).mockResolvedValueOnce(Response.json(branch))
    const { result } = renderHook(() => useDrillNavigation(new Map(), 0))
    await act(async () => { await result.current.drillInto(parent.id) })
    await act(async () => { await result.current.drillInto(branch.id) })
    await act(async () => { await result.current.refreshCurrent() })
    act(() => result.current.drillBack())
    mockFetch.mockResolvedValueOnce(Response.json({ ...parent, children: [{ ...completed, isCompleted: false }, sibling] }))
    await act(async () => { await result.current.refreshCurrent() })
    const chain = () => {
      const inventory = result.current.settlementHabitsById
      const index = buildChildrenIndex(inventory)
      return computeParentPromptChain(sibling.id, inventory, '2025-01-15', {
        getChildren: id => getChildrenFromIndex(id, inventory, index), isRelevantToday: () => true,
        isDueOnSelectedDate: () => true, skippedIds: new Set(), resolvedModes: new Map([[sibling.id, 'log']]),
      }).map(({ habit }) => habit.id)
    }
    expect(result.current.settlementHabitsById.get(branch.id)?.isCompleted).toBe(false)
    expect(chain()).toEqual([])
    await act(async () => { await result.current.drillInto(branch.id) })
    mockFetch.mockResolvedValueOnce(Response.json(branch))
    await act(async () => { await result.current.refreshCurrent() })
    expect(result.current.settlementHabitsById.get(branch.id)?.isCompleted).toBe(true)
    expect(chain()).toEqual([parent.id])
  })

  const habitsById = new Map<string, NormalizedHabit>([
    ['parent1', makeHabit({ id: 'parent1', title: 'Parent' })],
  ])

  it.each(['today', 'general'] as const)('leaves the all drill when changing to %s', async (view) => {
    mockFetch.mockResolvedValue(Response.json(makeDetailResponse()))
    const { result, rerender } = renderHook(
      ({ view, habits }) => useDrillNavigation(habits, 0, undefined, view),
      { initialProps: { view: 'all' as 'all' | 'today' | 'general', habits: habitsById } },
    )
    await act(async () => { await result.current.drillInto('parent1') })
    expect(result.current.currentParent?.id).toBe('parent1')
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['child1'])
    rerender({ view, habits: new Map() })
    expect({ parent: result.current.currentParent, children: result.current.drillChildren }).toEqual({ parent: null, children: [] })
    expect(result.current.drillStack).toEqual([])
    rerender({ view: 'all', habits: habitsById })
    expect(result.current.currentParentId).toBeNull()
    expect(result.current.getDrillChildren('parent1')).toEqual([])
  })

  it.each(['today', 'general'] as const)('cancels a pending all drill when changing to %s', async (view) => {
    let resolveDetail = (_response: Response) => {}
    mockFetch.mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveDetail = resolve }))
    const { result, rerender } = renderHook(
      ({ view }) => useDrillNavigation(habitsById, 0, undefined, view),
      { initialProps: { view: 'all' as 'all' | 'today' | 'general' } },
    )
    let pending = Promise.resolve()
    act(() => { pending = result.current.drillInto('parent1') })
    expect(result.current.drillLoading).toBe(true)
    rerender({ view })
    expect(result.current.drillLoading).toBe(false)
    await act(async () => {
      resolveDetail(Response.json(makeDetailResponse()))
      await pending
    })
    expect({ parent: result.current.currentParent, children: result.current.drillChildren }).toEqual({ parent: null, children: [] })
    expect(result.current.drillError).toBe('')
    rerender({ view: 'all' })
    expect(result.current.getDrillChildren('parent1')).toEqual([])
  })

  it.each([429, 503])('keeps children loading until a %s recovery read returns', async (status) => {
    vi.useFakeTimers()
    mockFetch.mockResolvedValueOnce(Response.json(status === 503 ? { errorCode: 'UPSTREAM_STARTING' } : null, { status, headers: { 'Retry-After': '60' } }))
      .mockResolvedValue(Response.json(makeDetailResponse()))
    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))
    act(() => { void result.current.drillInto('parent1') })
    await act(async () => { await vi.advanceTimersByTimeAsync(59_999) })
    expect(result.current.drillLoading).toBe(true)
    expect(result.current.drillError).toBe('')
    expect(mockFetch).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(2) })
    expect(result.current.drillLoading).toBe(false)
    expect(result.current.drillError).toBe('')
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['child1'])
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('shows a child read error only after the rate limit recovery window', async () => {
    vi.useFakeTimers()
    mockFetch.mockImplementation(async () => Response.json(null, { status: 429 }))
    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))
    act(() => { void result.current.drillInto('parent1') })
    await act(async () => { await vi.advanceTimersByTimeAsync(124_999) })
    expect(result.current.drillLoading).toBe(true)
    expect(result.current.drillError).toBe('')
    await act(async () => { await vi.advanceTimersByTimeAsync(2) })
    expect(result.current.drillLoading).toBe(false)
    expect(result.current.drillError).not.toBe('')
    expect(mockFetch).toHaveBeenCalledTimes(7)
  })

  it('keeps a fetched overdue child on account Today when device Today differs', async () => {
    const today = '2025-01-15'
    const detail = makeDetailResponse()
    detail.children = [{ ...detail.children[0]!, dueDate: '2025-01-14', isOverdue: true }]
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(detail) })
    const options = {
      habitsById, childrenByParent: new Map([['parent1', ['child1']]]),
      selectedDate: today, searchQuery: '', showCompleted: false,
      recentlyCompletedIds: new Set<string>(),
    }

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0, options, 'today', today))
    await act(async () => { await result.current.drillInto('parent1') })
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['child1'])
  })

  it.each(['today', 'all', 'general'] as const)('keeps children on other dates and toggles only completed one-time tasks from %s', async (view) => {
    const date = '2025-01-15'
    const detail = makeDetailResponse()
    detail.children = [
      { ...detail.children[0]!, id: 'future', dueDate: '2025-02-01', position: 1 },
      { ...detail.children[0]!, id: 'undated', isGeneral: true, position: 0 },
      { ...detail.children[0]!, id: 'done-once', isCompleted: true, position: 2 },
    ]
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(detail) })
    const byId = new Map<string, NormalizedHabit>()
    const options = { habitsById: byId, childrenByParent: new Map<string, string[]>(),
      selectedDate: date, searchQuery: '', showCompleted: false, recentlyCompletedIds: new Set<string>() }
    const { result, rerender } = renderHook(({ showCompleted }) =>
      useDrillNavigation(byId, 0, { ...options, showCompleted }, view, date), { initialProps: { showCompleted: false } })
    await act(async () => { await result.current.drillInto('parent1') })
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['undated', 'future'])
    rerender({ showCompleted: true })
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['undated', 'future', 'done-once'])
    expect(result.current.completedCount).toBe(0)
  })

  it('uses the cached nested parent title when that parent is absent from the date list', async () => {
    const detail = makeDetailResponse()
    const leaf = { ...detail.children[0]!, id: 'leaf', title: 'Leaf' }
    detail.children = [{ ...detail.children[0]!, id: 'branch', title: 'Branch', children: [leaf] }]
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(detail) })
    const { result } = renderHook(() => useDrillNavigation(new Map(), 0))
    await act(async () => { await result.current.drillInto('parent1') })
    await act(async () => { await result.current.drillInto('branch') })
    expect(result.current.currentParent).toMatchObject({ id: 'branch', title: 'Branch' })
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['leaf'])
    act(() => result.current.drillBack())
    expect(result.current.currentParent?.id).toBe('parent1')
  })

  it('hides completed one-time children and keeps logged recurring children', async () => {
    const date = '2025-01-15'
    const detail = makeDetailResponse()
    detail.children = [
      { ...detail.children[0]!, id: 'one-time', isCompleted: true },
      { ...detail.children[0]!, id: 'recurring', frequencyUnit: 'Day' },
    ]
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(detail) })
    const byId = new Map<string, NormalizedHabit>([
      ['one-time', makeHabit({ id: 'one-time', parentId: 'parent1', isCompleted: true,
        scheduledDates: [date], isLoggedInRange: true })],
      ['recurring', makeHabit({ id: 'recurring', parentId: 'parent1', frequencyUnit: 'Day',
        scheduledDates: [date], isLoggedInRange: true,
        instances: [{ date, status: 'Completed', logId: 'log-1' }] })],
    ])
    const options = {
      habitsById: byId, childrenByParent: new Map([['parent1', ['one-time', 'recurring']]]),
      selectedDate: date, searchQuery: '', showCompleted: false,
      recentlyCompletedIds: new Set<string>(),
    }

    const hidden = renderHook(() => useDrillNavigation(byId, 0, options, 'today'))
    await act(async () => { await hidden.result.current.drillInto('parent1') })
    expect(hidden.result.current.drillChildren.map((child) => child.id)).toEqual(['recurring'])
    expect(hidden.result.current.hasUnfilteredChildren).toBe(true)
    expect(hidden.result.current.canRevealCompletedChildren).toBe(false)
    hidden.unmount()

    const shown = renderHook(() => useDrillNavigation(byId, 0, {
      ...options, showCompleted: true,
    }, 'today'))
    await act(async () => { await shown.result.current.drillInto('parent1') })
    expect(shown.result.current.drillChildren.map((child) => child.id)).toEqual([
      'one-time', 'recurring',
    ])
    expect(shown.result.current.completedCount).toBe(2)
  })

  it('counts a visible completed container only with selected-date evidence', async () => {
    const date = '2025-01-15'
    const detail = makeDetailResponse()
    const active = { ...detail.children[0]!, id: 'active', dueDate: date }
    const container = {
      ...detail.children[0]!, id: 'container', isCompleted: true,
      dueDate: '2025-01-14', children: [active],
    }
    detail.children = [container]
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(detail) })
    const byId = new Map<string, NormalizedHabit>([
      ['container', makeHabit({
        id: 'container', parentId: 'parent1', isCompleted: true,
        dueDate: '2025-01-14', isLoggedInRange: false,
      })],
      ['active', makeHabit({
        id: 'active', parentId: 'container', dueDate: date, scheduledDates: [date, '2025-01-16'],
      })],
    ])
    const options = {
      habitsById: byId,
      childrenByParent: new Map([['parent1', ['container']], ['container', ['active']]]),
      selectedDate: date, searchQuery: '', showCompleted: true,
      recentlyCompletedIds: new Set<string>(),
    }

    const pastCompletion = renderHook(() => useDrillNavigation(byId, 0, options, 'today'))
    await act(async () => { await pastCompletion.result.current.drillInto('parent1') })
    expect(pastCompletion.result.current.drillChildren.map((child) => child.id)).toEqual(['container'])
    expect(pastCompletion.result.current.completedCount).toBe(0)
    pastCompletion.unmount()

    const recentCompletionDates = new Map([['container', new Set([date])]])
    const justCompleted = renderHook(({ selectedDate }) => useDrillNavigation(byId, 0, {
      ...options, selectedDate, recentlyCompletedIds: new Set(['container']),
      recentlyCompletedDates: recentCompletionDates,
    }, 'today'), { initialProps: { selectedDate: date } })
    await act(async () => { await justCompleted.result.current.drillInto('parent1') })
    expect(justCompleted.result.current.completedCount).toBe(1)
    justCompleted.rerender({ selectedDate: '2025-01-16' })
    expect(justCompleted.result.current.drillChildren.map((child) => child.id)).toEqual(['container'])
    expect(justCompleted.result.current.completedCount).toBe(0)
    recentCompletionDates.set('container', new Set([date, '2025-01-16']))
    justCompleted.rerender({ selectedDate: '2025-01-16' })
    expect(justCompleted.result.current.completedCount).toBe(1)
    justCompleted.rerender({ selectedDate: date })
    expect(justCompleted.result.current.completedCount).toBe(1)
  })

  it('starts with empty drill stack', () => {
    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))
    expect(result.current.drillStack).toEqual([])
    expect(result.current.currentParentId).toBeNull()
    expect(result.current.currentParent).toBeNull()
    expect(result.current.drillChildren).toEqual([])
  })

  it('drills into a habit and fetches children', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    await waitFor(() => {
      expect(result.current.drillStack).toEqual(['parent1'])
      expect(result.current.currentParentId).toBe('parent1')
      expect(result.current.drillChildren.length).toBeGreaterThanOrEqual(1)
    })
  })

  it('drills back removes last item from stack', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    act(() => {
      result.current.drillBack()
    })

    expect(result.current.drillStack).toEqual([])
    expect(result.current.currentParentId).toBeNull()
  })

  it('drillReset clears everything', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    act(() => {
      result.current.drillReset()
    })

    expect(result.current.drillStack).toEqual([])
    expect(result.current.drillChildren).toEqual([])
  })

  it('getDrillChildren returns empty for unknown parent', () => {
    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))
    expect(result.current.getDrillChildren('unknown')).toEqual([])
  })

  it('handles fetch error', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Server error' }),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    expect(result.current.drillError).toBeTruthy()
  })

  it('keeps the active drill error when a stale drill fetch succeeds later', async () => {
    const stale: { resolve: (response: unknown) => void } = { resolve: () => undefined }
    mockFetch.mockImplementationOnce(() => new Promise((resolve) => { stale.resolve = resolve }))
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: 'Server error' }),
      })
    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    let staleDrill: Promise<void> = Promise.resolve()
    act(() => { staleDrill = result.current.drillInto('parent1') })
    act(() => { result.current.drillBack() })
    await act(async () => { await result.current.drillInto('parent2') })
    expect(result.current.drillError).not.toBe('')

    await act(async () => {
      stale.resolve({ ok: true, json: () => Promise.resolve(makeDetailResponse()) })
      await staleDrill
    })

    expect(result.current.currentParentId).toBe('parent2')
    expect(result.current.drillError).not.toBe('')
  })

  it('keeps the latest same-parent failure when an older visit succeeds later', async () => {
    const stale: { resolve: (response: unknown) => void } = { resolve: () => undefined }
    mockFetch.mockImplementationOnce(() => new Promise((resolve) => { stale.resolve = resolve }))
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: 'Server error' }),
      })
    const { result } = renderHook(() => useDrillNavigation(new Map(), 0))

    let staleDrill: Promise<void> = Promise.resolve()
    act(() => { staleDrill = result.current.drillInto('parent1') })
    act(() => { result.current.drillBack() })
    await act(async () => { await result.current.drillInto('parent1') })
    const latestError = result.current.drillError
    expect(latestError).not.toBe('')
    expect(result.current.drillChildren).toEqual([])

    await act(async () => {
      stale.resolve({ ok: true, json: () => Promise.resolve(makeDetailResponse()) })
      await staleDrill
    })

    expect(result.current.currentParentId).toBe('parent1')
    expect(result.current.drillError).toBe(latestError)
    expect(result.current.currentParent).toBeNull()
    expect(result.current.drillChildren).toEqual([])
    expect(result.current.drillLoading).toBe(false)
  })

  it('keeps the latest same-parent success when an older visit succeeds later', async () => {
    const stale: { resolve: (response: unknown) => void } = { resolve: () => undefined }
    const freshDetail = makeDetailResponse()
    freshDetail.title = 'Fresh Parent'
    freshDetail.children[0]!.id = 'fresh'
    mockFetch.mockImplementationOnce(() => new Promise((resolve) => { stale.resolve = resolve }))
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(freshDetail) })
    const { result } = renderHook(() => useDrillNavigation(new Map(), 0))

    let staleDrill: Promise<void> = Promise.resolve()
    act(() => { staleDrill = result.current.drillInto('parent1') })
    act(() => { result.current.drillBack() })
    await act(async () => { await result.current.drillInto('parent1') })
    expect(result.current.currentParent?.title).toBe('Fresh Parent')
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['fresh'])

    await act(async () => {
      stale.resolve({ ok: true, json: () => Promise.resolve(makeDetailResponse()) })
      await staleDrill
    })
    expect(result.current.currentParent?.title).toBe('Fresh Parent')
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['fresh'])
    expect(result.current.drillLoading).toBe(false)
  })

  it('finishes loading when an automatic refresh supersedes the initial fetch', async () => {
    const stale: { resolve: (response: unknown) => void } = { resolve: () => undefined }
    const freshDetail = makeDetailResponse()
    freshDetail.children[0]!.id = 'fresh'
    mockFetch.mockImplementationOnce(() => new Promise((resolve) => { stale.resolve = resolve }))
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(freshDetail) })
    const { result, rerender } = renderHook(
      ({ updated }) => useDrillNavigation(new Map(), updated),
      { initialProps: { updated: 1 } },
    )

    let staleDrill: Promise<void> = Promise.resolve()
    act(() => { staleDrill = result.current.drillInto('parent1') })
    expect(result.current.drillLoading).toBe(true)
    rerender({ updated: 2 })
    await waitFor(() => expect(result.current.drillChildren.map((child) => child.id)).toEqual(['fresh']))
    expect(result.current.drillLoading).toBe(false)

    await act(async () => {
      stale.resolve({ ok: true, json: () => Promise.resolve(makeDetailResponse()) })
      await staleDrill
    })
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['fresh'])
    expect(result.current.drillLoading).toBe(false)
  })

  it('shows an automatic refresh failure while the initial fetch is pending', async () => {
    const stale: { resolve: (response: unknown) => void } = { resolve: () => undefined }
    mockFetch.mockImplementationOnce(() => new Promise((resolve) => { stale.resolve = resolve }))
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: 'Server error' }),
      })
    const { result, rerender } = renderHook(
      ({ updated }) => useDrillNavigation(new Map(), updated),
      { initialProps: { updated: 1 } },
    )

    let staleDrill: Promise<void> = Promise.resolve()
    act(() => { staleDrill = result.current.drillInto('parent1') })
    rerender({ updated: 2 })
    await waitFor(() => expect(result.current.drillError).not.toBe(''))
    expect(result.current.drillLoading).toBe(false)

    await act(async () => {
      stale.resolve({ ok: true, json: () => Promise.resolve(makeDetailResponse()) })
      await staleDrill
    })
    expect(result.current.drillError).not.toBe('')
    expect(result.current.drillChildren).toEqual([])
  })

  it('clears a failed drill after Retry loads its children', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Server error' }),
    }).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })
    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => { await result.current.drillInto('parent1') })
    expect(result.current.drillError).not.toBe('')

    await act(async () => { await result.current.refreshCurrent() })

    expect(result.current.drillError).toBe('')
    expect(result.current.drillChildren.map((child) => child.id)).toEqual(['child1'])
  })

  it('pops one drill level on Escape (mirrors mobile hardware back)', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })
    expect(result.current.currentParentId).toBe('parent1')

    act(() => {
      pressEscape()
    })

    expect(result.current.drillStack).toEqual([])
    expect(result.current.currentParentId).toBeNull()
  })

  it('does not pop on Escape while an overlay is open (overlay wins LIFO)', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    registerOverlay({ id: 'overlay-1', dismiss: () => {} })
    try {
      act(() => {
        pressEscape()
      })
      expect(result.current.currentParentId).toBe('parent1')
    } finally {
      unregisterOverlay('overlay-1')
    }
  })

  it('does not pop on Escape while focus is inside an open menu/popover', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    const item = document.createElement('button')
    menu.appendChild(item)
    document.body.appendChild(menu)
    item.focus()
    try {
      act(() => {
        item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(result.current.currentParentId).toBe('parent1')
    } finally {
      menu.remove()
    }
  })

  it('does not pop on Escape while typing in a text field', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    try {
      act(() => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(result.current.currentParentId).toBe('parent1')
    } finally {
      input.remove()
    }
  })

  it('refreshes the current drill parent on demand', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeDetailResponse()),
    })

    const { result } = renderHook(() => useDrillNavigation(habitsById, 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    await act(async () => {
      await result.current.refreshCurrent()
    })

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(2)
    })
  })

  it('caches a drilled parent with its stored reminder clock as HH:mm so the edit form accepts it', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ...makeDetailResponse(), dueTime: '09:30:00', reminderEnabled: true, scheduledReminders: [{ when: 'DayBefore', time: '18:00:00' }] }),
    })

    const { result } = renderHook(() => useDrillNavigation(new Map(), 0))

    await act(async () => {
      await result.current.drillInto('parent1')
    })

    const cached = clients.at(-1)?.getQueryData<HabitDetail>(habitKeys.detail('parent1'))
    expect(cached?.scheduledReminders).toEqual([{ when: 'day_before', time: '18:00' }])
    expect(result.current.currentParent?.scheduledReminders).toEqual([{ when: 'day_before', time: '18:00' }])
    expect(validateReminderSelection(true, '09:30', [], cached?.scheduledReminders ?? [])).toBeNull()
  })
})
