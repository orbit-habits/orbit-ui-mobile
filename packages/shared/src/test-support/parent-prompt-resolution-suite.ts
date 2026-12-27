import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild, createMockHabitScheduleItem, createMockProfile } from '../__tests__/factories'
import type { NormalizedHabit, Profile } from '../types'
import {
  buildOptimisticSkipPatch,
  findHabitInList,
  normalizeHabitQueryData,
  optimisticPatchHabit,
  optimisticSetDatedCompletion,
  type NormalizedHabitQueryData,
} from '../utils'

export interface ResolutionPromptQueueState {
  parentPrompt: {
    habit: { id: string; isBadHabit?: boolean }
    mode: string
    date: string
    ancestors: { habit: { id: string } }[]
  } | null
  cancelParentPrompt: () => void
  confirmParentSettlement: () => Promise<unknown> | void
  selectParentAncestor: (index: number, checked: boolean) => void
  checkAndPromptParentLog: (habitId: string) => void
  settleBulkHabitResolutions: (entries: { habitId: string; mode: 'log' | 'skip' }[], date: string) => void
  skipFromRow: (habit: NormalizedHabit) => Promise<void>
  handleDirectToggle: (habit: NormalizedHabit, mode: 'log') => Promise<void>
}

export interface ParentPromptResolutionProbeInput {
  date: string
  view: 'today' | 'all' | 'general'
  profile: Profile
  snapshot: NormalizedHabitQueryData
  habitsQuery: { dataUpdatedAt: number; refetch: () => Promise<void> }
  bulkLog: { mutateAsync: ReturnType<typeof vi.fn> }
  bulkSkip: { mutateAsync: ReturnType<typeof vi.fn> }
  log: (input: { habitId: string }) => Promise<void>
  skip: (input: { habitId: string }) => Promise<void>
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
  wrapWithClient: (Probe: () => TElement | null) => () => TElement
  useProbe: (input: ParentPromptResolutionProbeInput) => ResolutionPromptQueueState
}

export function registerParentPromptResolutionSuite<TElement>({
  act,
  create,
  wrapWithClient,
  useProbe,
}: SuiteDependencies<TElement>): void {
  const date = '2026-09-12'
  let tree: TestRendererLike<TElement> | undefined

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`${date}T12:00:00Z`))
  })

  afterEach(async () => {
    await act(() => { tree?.unmount() })
    tree = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function mountQueue(
    isBadHabit: boolean,
    view: 'today' | 'all' | 'general',
    options: { mixed?: boolean; root?: boolean; twoBranches?: boolean; hiddenBadSibling?: boolean } = {},
  ) {
    const isGeneral = view === 'general'
    let items = [createMockHabitScheduleItem({
      id: 'parent',
      isBadHabit,
      isGeneral,
      scheduledDates: [date],
      hasSubHabits: true,
      children: ['first', 'second'].map((id) => createMockHabitScheduleChild({
        id,
        isBadHabit: isBadHabit || (options.mixed === true && id === 'second'),
        isGeneral,
        dueDate: date,
        scheduledDates: [date],
      })),
    })]
    if (options.hiddenBadSibling) {
      items[0]!.children.push(createMockHabitScheduleChild({ id: 'unscheduled', isBadHabit: true, dueDate: '2026-09-13', scheduledDates: [] }))
    }
    const scheduleSnapshot = () => normalizeHabitQueryData(items.map((item) => ({
      ...item,
      children: item.children.filter((child) => child.id !== 'unscheduled'),
    })))
    if (options.root) {
      items = [createMockHabitScheduleItem({
        id: 'root',
        scheduledDates: [date],
        hasSubHabits: true,
        children: [
          createMockHabitScheduleChild({ ...items[0]!, children: items[0]!.children }),
          createMockHabitScheduleChild({ id: 'good', isCompleted: true, scheduledDates: [date] }),
        ],
      })]
    }
    if (options.twoBranches) {
      items = [createMockHabitScheduleItem({
        id: 'root',
        isBadHabit,
        scheduledDates: [date],
        hasSubHabits: true,
        children: ['a', 'b'].map((id) => createMockHabitScheduleChild({
          id,
          isBadHabit,
          scheduledDates: [date],
          hasSubHabits: true,
          children: [createMockHabitScheduleChild({ id: `${id}1`, isBadHabit, dueDate: date, scheduledDates: [date] })],
        })),
      })]
    }
    let snapshot = scheduleSnapshot()
    let updatedAt = 1
    let queue!: ResolutionPromptQueueState
    const bulkResult = (input: { habitId: string }[] | { items: { habitId: string }[] }) =>
      Promise.resolve({ results: (Array.isArray(input) ? input : input.items).map(({ habitId }) => ({ habitId, status: 'Success' })) })
    const bulkLog = { mutateAsync: vi.fn(bulkResult) }
    const bulkSkip = { mutateAsync: vi.fn(bulkResult) }
    const log = vi.fn(({ habitId }: { habitId: string }) => {
      items = optimisticSetDatedCompletion(items, habitId, date, true, 'child-log')
      return Promise.resolve()
    })
    const skip = vi.fn(({ habitId }: { habitId: string }) => {
      items = optimisticPatchHabit(items, habitId, buildOptimisticSkipPatch(findHabitInList(items, habitId)!, date))
      return Promise.resolve()
    })
    const refetch = vi.fn(() => {
      snapshot = scheduleSnapshot()
      updatedAt += 1
      tree!.update(renderElement())
      return Promise.resolve()
    })
    function Probe() {
      queue = useProbe({
        date,
        view,
        profile: createMockProfile({ timeZone: 'UTC' }),
        snapshot,
        habitsQuery: { dataUpdatedAt: updatedAt, refetch },
        bulkLog,
        bulkSkip,
        log,
        skip,
      })
      return null
    }
    const renderElement = wrapWithClient(Probe)
    await act(() => { tree = create(renderElement()) })
    return {
      current: () => queue,
      habit: (id: string) => snapshot.habitsById.get(id)!,
      bulkLog,
      bulkSkip,
      log,
      skip,
      callbackLog: async (id: string) => {
        await act(async () => { await log({ habitId: id }); await refetch() })
        await act(() => { queue.checkAndPromptParentLog(id) })
      },
      bulkLogChildren: async () => {
        await act(async () => {
          await log({ habitId: 'first' })
          await log({ habitId: 'second' })
          queue.settleBulkHabitResolutions(['first', 'second'].map((habitId) => ({ habitId, mode: 'log' })), date)
        })
      },
      settleParentOnServer: () => {
        items = optimisticSetDatedCompletion(items, 'parent', date, true, 'server-parent-log')
      },
      refetch: async () => { await act(refetch) },
      resolve: async (id: string, mode: 'log' | 'skip') => {
        const habit = snapshot.habitsById.get(id)!
        await act(async () => {
          if (mode === 'skip') await queue.skipFromRow(habit)
          else await queue.handleDirectToggle(habit, 'log')
        })
      },
    }
  }

  describe.each([false, true])('parent resolution through list state, bad=%s', (isBadHabit) => {
    describe.each(['today', 'all', 'general'] as const)('%s', (view) => {
      describe.each([false, true])('refetch between actions=%s', (refetchBetween) => {
        it.each([['log', 'skip'], ['skip', 'log'], ['skip', 'skip'], ['log', 'log']] as const)('offers once after %s then %s across a refetch', async (first, second) => {
          const queue = await mountQueue(isBadHabit, view)
          await queue.resolve('first', first)
          expect(queue.current().parentPrompt).toBeNull()
          if (refetchBetween) await queue.refetch()
          await queue.resolve('second', second)
          const mode = first === 'skip' && second === 'skip' ? 'skip' : 'log'
          expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode, date })
          await queue.refetch()
          await act(() => { queue.current().cancelParentPrompt() })
          await queue.refetch()
          await act(() => { queue.current().checkAndPromptParentLog('second') })
          expect(queue.current().parentPrompt).toBeNull()
        })
      })
    })
  })

  describe.each(['today', 'all', 'general'] as const)('mixed parent rules in %s', (view) => {
    it('prompts a good parent after its good child logs while a bad child stays unslipped', async () => {
      const queue = await mountQueue(false, view, { mixed: true })
      await queue.resolve('first', 'log')
      expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode: 'log' })
      await act(async () => { await queue.current().confirmParentSettlement() })
      expect(queue.bulkLog.mutateAsync).toHaveBeenCalledWith([{ habitId: 'parent', date }])
    })
  })

  it.each([false, true])('opens the parent prompt before logHabit resolves, bad=%s', async (isBadHabit) => {
    const queue = await mountQueue(isBadHabit, 'today')
    await queue.resolve('first', 'log')
    let finish!: () => void
    queue.log.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
    let pending!: Promise<void>
    await act(() => { pending = queue.current().handleDirectToggle(queue.habit('second'), 'log') })
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent', isBadHabit }, mode: 'log', date })
    await act(async () => { finish(); await pending })
  })

  it('offers the bad parent and actionable root at once and confirms the selected ancestor', async () => {
    const queue = await mountQueue(true, 'today', { root: true })
    await queue.resolve('first', 'log')
    await queue.refetch()
    await queue.resolve('second', 'log')
    expect(queue.current().parentPrompt?.ancestors.map(({ habit }) => habit.id)).toEqual(['parent', 'root'])
    await queue.refetch()
    await act(async () => { await queue.current().confirmParentSettlement() })
    expect(queue.bulkLog.mutateAsync).toHaveBeenCalledExactlyOnceWith([{ habitId: 'parent', date }])
    expect(queue.bulkSkip.mutateAsync).not.toHaveBeenCalled()
  })

  it('keeps a selected higher ancestor when the nearer parent settles during refetch', async () => {
    const queue = await mountQueue(false, 'today', { root: true })
    await queue.resolve('first', 'log')
    await queue.resolve('second', 'log')
    expect(queue.current().parentPrompt?.ancestors.map(({ habit }) => habit.id)).toEqual(['parent', 'root'])
    await act(() => { queue.current().selectParentAncestor(1, true) })
    queue.settleParentOnServer()
    await queue.refetch()
    await act(async () => { await queue.current().confirmParentSettlement() })
    expect(queue.bulkLog.mutateAsync).toHaveBeenCalledExactlyOnceWith([{ habitId: 'root', date }])
  })

  it('prompts at once when an unscheduled bad sibling is absent from the schedule', async () => {
    const queue = await mountQueue(true, 'today', { hiddenBadSibling: true })
    await queue.resolve('first', 'log')
    await queue.resolve('second', 'log')
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'parent' }, mode: 'log' })
    await act(async () => { await queue.current().confirmParentSettlement() })
    expect(queue.bulkLog.mutateAsync).toHaveBeenCalledExactlyOnceWith([{ habitId: 'parent', date }])
  })

  it('offers the bad parent and root at once after callback logs', async () => {
    const queue = await mountQueue(true, 'today', { root: true })
    await queue.callbackLog('first')
    await queue.callbackLog('second')
    expect(queue.current().parentPrompt?.ancestors.map(({ habit }) => habit.id)).toEqual(['parent', 'root'])
    await act(async () => { await queue.current().confirmParentSettlement() })
    expect(queue.bulkLog.mutateAsync).toHaveBeenCalledExactlyOnceWith([{ habitId: 'parent', date }])
  })

  it('writes and asks nothing after bulk child slips under a bad parent', async () => {
    const queue = await mountQueue(true, 'today', { root: true })
    await queue.bulkLogChildren()
    expect(queue.log.mock.calls.map(([input]) => input.habitId)).toEqual(['first', 'second'])
    expect(queue.bulkLog.mutateAsync).not.toHaveBeenCalled()
    expect(queue.bulkSkip.mutateAsync).not.toHaveBeenCalled()
    expect(queue.current().parentPrompt).toBeNull()
  })

  it.each(['log', 'skip'] as const)('writes and asks nothing after a two-branch bulk action under a bad root, b1=%s', async (b1Mode) => {
    const queue = await mountQueue(true, 'today', { twoBranches: true })
    await act(async () => {
      await queue.log({ habitId: 'a1' })
      await (b1Mode === 'log' ? queue.log({ habitId: 'b1' }) : queue.skip({ habitId: 'b1' }))
      queue.current().settleBulkHabitResolutions([{ habitId: 'a1', mode: 'log' }, { habitId: 'b1', mode: b1Mode }], date)
    })
    expect(queue.bulkLog.mutateAsync).not.toHaveBeenCalled()
    expect(queue.bulkSkip.mutateAsync).not.toHaveBeenCalled()
    expect(queue.current().parentPrompt).toBeNull()
  })

  it.each((['log', 'skip'] as const).flatMap((b1Mode) => ([false, true] as const).map((dismiss) => ({ b1Mode, dismiss }))))('offers the bad root after two-branch row resolutions confirm, b1=$b1Mode, dismiss=$dismiss', async ({ b1Mode, dismiss }) => {
    const queue = await mountQueue(true, 'today', { twoBranches: true })
    await queue.resolve('a1', 'log')
    await queue.resolve('b1', b1Mode)
    for (const id of ['a', 'b']) {
      expect(queue.current().parentPrompt?.ancestors.map(({ habit }) => habit.id)).toEqual([id])
      await act(async () => { await queue.current().confirmParentSettlement() })
    }
    expect(queue.current().parentPrompt).toMatchObject({ habit: { id: 'root', isBadHabit: true }, mode: 'log' })
    await act(async () => {
      if (dismiss) queue.current().cancelParentPrompt()
      else await queue.current().confirmParentSettlement()
    })
    expect([queue.bulkLog, queue.bulkSkip].map((write) => write.mutateAsync.mock.calls.map(([input]) => (Array.isArray(input) ? input : input.items)[0]?.habitId))).toEqual([
      ['a', ...(b1Mode === 'log' ? ['b'] : []), ...(dismiss ? [] : ['root'])],
      b1Mode === 'skip' ? ['b'] : [],
    ])
    expect(queue.current().parentPrompt).toBeNull()
  })
}
