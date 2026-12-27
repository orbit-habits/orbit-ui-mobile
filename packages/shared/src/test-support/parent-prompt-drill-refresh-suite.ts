import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild, createMockHabitScheduleItem, createMockProfile } from '../__tests__/factories'
import { API } from '../api'
import { makeEnrichedHabitDetail, makeHabitDetailChild } from './habit-detail-fixtures'
import type { HabitDetail, NormalizedHabit, Profile } from '../types'
import { normalizeHabitQueryData, type NormalizedHabitQueryData } from '../utils'

export interface DrillQueueState {
  currentParentId: string | null
  currentParent: { id: string } | null
  drillError: string
  drillLoading: boolean
  settlementHabitsById: Map<string, NormalizedHabit>
  settlementUpdatedAtById: Map<string, number>
  drillInto: (id: string) => Promise<unknown> | void
  drillBack: () => void
  drillReset: () => void
}

export interface DrillPromptQueueState {
  parentPrompt: { habit: { id: string }; mode: string } | null
  handleDirectToggle: (habit: NormalizedHabit, mode: 'log') => Promise<void>
  checkAndPromptParentLog: (habitId: string) => void
}

export interface ParentPromptDrillProbeInput {
  date: string
  profile: Profile
  snapshot: NormalizedHabitQueryData
  habitsQuery: { dataUpdatedAt: number; refetch: () => Promise<void> }
  bulkLog: { mutateAsync: ReturnType<typeof vi.fn> }
  log: (input: { habitId: string }) => Promise<void>
}

interface TestRendererLike<TElement> {
  update: (element: TElement) => void
  unmount: () => void
}

interface SuiteDependencies<TElement> {
  act: {
    (callback: () => Promise<void>): unknown
    (callback: () => void): unknown
  }
  create: (element: TElement) => TestRendererLike<TElement>
  wrapWithClient: (probe: () => TElement | null) => { render: () => TElement; clear: () => void }
  setOnline: (online: boolean) => void
  useProbe: (input: ParentPromptDrillProbeInput) => { drill: DrillQueueState; queue: DrillPromptQueueState }
}

const requestPath = (input: string | URL | Request) =>
  new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname

export function registerParentPromptDrillRefreshSuite<TElement>({
  act,
  create,
  wrapWithClient,
  setOnline,
  useProbe,
}: SuiteDependencies<TElement>): void {
  const date = '2026-09-12'
  let tree: TestRendererLike<TElement> | undefined
  let clearClient: (() => void) | undefined

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`${date}T12:00:00Z`))
  })

  afterEach(async () => {
    await act(() => { tree?.unmount() })
    tree = undefined
    clearClient?.()
    clearClient = undefined
    setOnline(true)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function mountDrillQueue(partialList = false, stale = true) {
    const initial: HabitDetail = {
      ...makeEnrichedHabitDetail(),
      id: 'parent',
      frequencyUnit: null,
      isGeneral: true,
      isBadHabit: true,
      children: ['first', 'second'].map((id) => ({
        ...makeHabitDetailChild(),
        id,
        frequencyUnit: null,
        isGeneral: true,
        isBadHabit: true,
        isCompleted: id === 'first',
      })),
    }
    let releaseDetail!: (detail: HabitDetail) => void
    let rejectDetail!: (error: Error) => void
    const detailResponse = new Promise<HabitDetail>((resolve, reject) => {
      releaseDetail = resolve
      rejectDetail = reject
    })
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(initial))
      .mockImplementation(() => detailResponse.then((detail) => Response.json(detail)))
    vi.stubGlobal('fetch', fetchMock)
    const snapshot = normalizeHabitQueryData(partialList ? [createMockHabitScheduleItem({
      id: initial.id,
      frequencyUnit: null,
      isGeneral: true,
      isBadHabit: true,
      hasSubHabits: true,
      children: [createMockHabitScheduleChild({ id: 'second', frequencyUnit: null, isGeneral: true, isBadHabit: true })],
    })] : [])
    let updatedAt = 1
    let queue!: DrillPromptQueueState
    let drill!: DrillQueueState
    const bulkLog = { mutateAsync: vi.fn().mockResolvedValue({ results: [] }) }
    const writeList = () => {
      updatedAt += 1
      tree!.update(wrapped.render())
      return Promise.resolve()
    }
    const refetch = vi.fn(writeList)
    const log = vi.fn<(input: { habitId: string }) => Promise<void>>(writeList)
    function Probe() {
      const result = useProbe({
        date,
        profile: createMockProfile({ timeZone: 'UTC' }),
        snapshot,
        habitsQuery: { dataUpdatedAt: updatedAt, refetch },
        bulkLog,
        log,
      })
      drill = result.drill
      queue = result.queue
      return null
    }
    const wrapped = wrapWithClient(Probe)
    clearClient = wrapped.clear
    await act(() => { tree = create(wrapped.render()) })
    await act(async () => { await drill.drillInto('parent') })
    if (stale) await act(refetch)
    return {
      current: () => queue,
      drill: () => drill,
      fetchMock,
      log,
      refetch,
      failDetail: async () => {
        await act(async () => {
          rejectDetail(new TypeError('Network request failed'))
          await expect(detailResponse).rejects.toThrow('Network request failed')
        })
      },
      resolve: async (path: 'direct' | 'callback') => {
        await act(async () => {
          if (path === 'direct') await queue.handleDirectToggle(drill.settlementHabitsById.get('second')!, 'log')
          else queue.checkAndPromptParentLog('second')
        })
      },
      finishDetail: async (parentCompleted: boolean) => {
        await act(async () => {
          releaseDetail({
            ...initial,
            isCompleted: parentCompleted,
            children: initial.children.map((child) => ({ ...child, isCompleted: true })),
          })
          await detailResponse
        })
      },
      replaceDetail: async (parentCompleted: boolean) => {
        fetchMock.mockImplementation(() => Promise.resolve(Response.json({
          ...initial,
          isCompleted: parentCompleted,
          children: initial.children.map((child) => ({ ...child, isCompleted: true })),
        })))
        await act(refetch)
      },
      openOtherParent: async () => {
        fetchMock.mockImplementation(async (input) =>
          Response.json(requestPath(input) === API.habits.get('other') ? { ...initial, id: 'other', children: [] } : await detailResponse))
        await act(() => { void drill.drillInto('other') })
      },
    }
  }

  it.each(['direct', 'callback'] as const)('waits for drill-only settlement inventory after a %s slip', async (path) => {
    const queue = await mountDrillQueue()
    await queue.resolve(path)
    expect(queue.fetchMock).toHaveBeenCalledTimes(path === 'direct' ? 3 : 2)
    expect(queue.drill().settlementHabitsById.get('parent')?.isCompleted).toBe(false)
    expect(queue.current().parentPrompt).toBeNull()
    expect(queue.log.mock.calls.map(([input]) => input.habitId)).toEqual(path === 'direct' ? ['second'] : [])
    await queue.finishDetail(true)
    expect(queue.drill().settlementHabitsById.get('parent')?.isCompleted).toBe(true)
    expect(queue.current().parentPrompt).toBeNull()
    expect(queue.log.mock.calls.map(([input]) => input.habitId)).toEqual(path === 'direct' ? ['second'] : [])
  })

  it.each(([false, true] as const).flatMap((offline) => (['direct', 'callback'] as const).map((path) => ({ path, offline }))))('continues $path settlement after a drill refresh rejects, offline: $offline', async ({ path, offline }) => {
    const queue = await mountDrillQueue(true)
    await queue.resolve(path)
    expect(queue.current().parentPrompt).toBeNull()
    expect(queue.log.mock.calls.map(([input]) => input.habitId)).toEqual(path === 'direct' ? ['second'] : [])
    if (offline) setOnline(false)
    await queue.failDetail()
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode: 'log' })
  })

  it.each(['direct', 'callback'] as const)('continues %s settlement offline without waiting for drill details', async (path) => {
    const queue = await mountDrillQueue(true, false)
    setOnline(false)
    await queue.resolve(path)
    expect(queue.fetchMock).toHaveBeenCalledOnce()
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode: 'log' })
  })

  it.each(['direct', 'callback'] as const)('continues %s settlement when fresh drill details leave the parent open', async (path) => {
    const queue = await mountDrillQueue()
    await queue.resolve(path)
    expect(queue.current().parentPrompt).toBeNull()
    expect(queue.log.mock.calls.map(([input]) => input.habitId)).toEqual(path === 'direct' ? ['second'] : [])
    await queue.finishDetail(false)
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode: 'log' })
  })

  it.each(([false, true] as const).flatMap((parentCompleted) =>
    (['pending', 'finished'] as const).flatMap((reentry) =>
      (['direct', 'callback'] as const).map((path) => ({ path, parentCompleted, reentry }))),
  ))('preserves $path settlement across Back and $reentry cached re-entry, parent completed: $parentCompleted', async ({ path, parentCompleted, reentry }) => {
    const queue = await mountDrillQueue()
    await queue.resolve(path)
    await act(() => { queue.drill().drillBack() })
    expect(queue.drill().currentParentId).toBeNull()
    if (reentry === 'pending') await act(async () => { await queue.drill().drillInto('parent') })
    expect(queue.current().parentPrompt).toBeNull()
    expect(queue.log.mock.calls.map(([input]) => input.habitId)).toEqual(path === 'direct' ? ['second'] : [])
    await queue.finishDetail(parentCompleted)
    if (reentry === 'finished') await act(async () => { await queue.drill().drillInto('parent') })
    expect(queue.drill().currentParentId).toBe('parent')
    expect(queue.drill().settlementHabitsById.get('parent')?.isCompleted).toBe(parentCompleted)
    if (parentCompleted) expect(queue.current().parentPrompt).toBeNull()
    else expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode: 'log' })
    expect(queue.log.mock.calls.filter(([input]) => input.habitId === 'parent')).toHaveLength(0)
  })

  it.each(([false, true] as const).flatMap((offline) =>
    (['direct', 'callback'] as const).map((path) => ({ path, offline })),
  ))('releases cached $path settlement after Back when the refresh fails, offline: $offline', async ({ path, offline }) => {
    const queue = await mountDrillQueue(true)
    await queue.resolve(path)
    await act(() => { queue.drill().drillBack() })
    await act(async () => { await queue.drill().drillInto('parent') })
    expect(queue.current().parentPrompt).toBeNull()
    if (offline) setOnline(false)
    await queue.failDetail()
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode: 'log' })
  })

  it.each(['direct', 'callback'] as const)('keeps newer settlement after Back when an older %s refresh finishes', async (path) => {
    const queue = await mountDrillQueue()
    await queue.resolve(path)
    await act(() => { queue.drill().drillBack() })
    await queue.replaceDetail(true)
    expect(queue.drill().settlementHabitsById.get('parent')?.isCompleted).toBe(true)
    await queue.finishDetail(false)
    await act(async () => { await queue.drill().drillInto('parent') })
    expect(queue.drill().settlementHabitsById.get('parent')?.isCompleted).toBe(true)
    expect(queue.current().parentPrompt).toBeNull()
    expect(queue.log.mock.calls.map(([input]) => input.habitId)).toEqual(path === 'direct' ? ['second'] : [])
  })

  it.each(['direct', 'callback'] as const)('refreshes retained %s settlement when navigating to an uncached parent', async (path) => {
    const queue = await mountDrillQueue()
    await queue.resolve(path)
    await act(() => { queue.drill().drillBack() })
    await queue.openOtherParent()
    expect(queue.current().parentPrompt).toBeNull()
    await queue.finishDetail(false)
    expect(queue.drill().currentParentId).toBe('other')
    expect(queue.drill().currentParent?.id).toBe('other')
    expect(queue.drill().drillError).toBe('')
    expect(queue.drill().drillLoading).toBe(false)
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode: 'log' })
  })

  it('discards a pending settlement refresh when the drill inventory is reset', async () => {
    const queue = await mountDrillQueue()
    await queue.resolve('direct')
    await act(() => { queue.drill().drillReset() })
    await queue.finishDetail(true)
    expect(queue.drill().currentParentId).toBeNull()
    expect(queue.drill().settlementHabitsById.size).toBe(0)
    expect(queue.current().parentPrompt).toBeNull()
  })

  it('removes an obsolete queued action when refreshed drill details prove the parent settled', async () => {
    const queue = await mountDrillQueue()
    await queue.resolve('direct')
    await queue.finishDetail(false)
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' } })
    await queue.replaceDetail(true)
    expect(queue.drill().settlementHabitsById.get('parent')?.isCompleted).toBe(true)
    expect(queue.current().parentPrompt).toBeNull()
  })
}
