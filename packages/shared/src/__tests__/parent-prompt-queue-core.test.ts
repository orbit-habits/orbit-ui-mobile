import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import { createMockHabit,createMockProfile } from './factories'
import { computeParentPromptChain,type ParentPromptChain } from '../utils'
import { createParentPromptQueue,transitionParentPromptQueue,createConfirmedResolutionRecord,refreshConfirmedResolutions,createUseParentPromptQueue,type ParentPromptInputs } from '../hooks/parent-prompt-queue-core'
import { createHookStateHarness } from '../test-support/hook-state'

function parentPromptHarness() {
  const state = createHookStateHarness()
  const effects: (() => void)[] = []
  const useRef = <Value,>(initial: Value) => state.useState(() => ({ current: initial }))[0]
  const useEffect = (effect: () => void | (() => void), dependencies: readonly unknown[]) => {
    const record = useRef<{ dependencies?: readonly unknown[]; cleanup?: () => void }>({})
    if (record.current.dependencies && dependencies.every((value, index) => Object.is(value, record.current.dependencies?.[index]))) return
    effects.push(() => {
      record.current.cleanup?.()
      record.current = { dependencies: [...dependencies], cleanup: effect() ?? undefined }
    })
  }
  let reset = () => {}
  const useQueue = createUseParentPromptQueue({ useState: state.useState, useRef, useEffect, useLayoutEffect: useEffect,
    useResetOnAccountChange: callback => { reset = callback } })
  const parent = createMockHabit({ id: 'parent', scheduledDates: ['2026-09-12'] })
  const child = createMockHabit({ id: 'child', parentId: parent.id, scheduledDates: ['2026-09-12'] })
  const habits = [parent, child]
  const logHabit = vi.fn<ParentPromptInputs['logHabit']>().mockResolvedValue(undefined)
  const skipHabit = vi.fn<ParentPromptInputs['skipHabit']>().mockResolvedValue(undefined)
  const bulkLog = vi.fn<ParentPromptInputs['bulkLog']>(async items => ({ results: items.map(({ habitId }) => ({ habitId, status: 'Success' })) }))
  const inputs: ParentPromptInputs = { selectedDateStr: '2026-09-12', selectedDate: new Date(2026, 8, 12),
    profile: createMockProfile({ timeZone: 'UTC' }), habitsById: new Map(habits.map(habit => [habit.id, habit])),
    getChildren: id => habits.filter(habit => habit.parentId === id), view: 'today', updatedAt: 1, isSavedDay: false,
    visibility: { isRelevantToday: () => true, isDueOnSelectedDate: () => true }, logHabit, skipHabit,
    bulkLog, bulkSkip: bulkLog, markRecentlyCompleted: vi.fn(), clearRecentlyCompleted: vi.fn(),
    showError: vi.fn(), t: key => key, showToggle: vi.fn<ParentPromptInputs['showToggle']>() }
  const render = () => {
    const queue = state.render(() => useQueue(inputs))
    for (const effect of effects.splice(0)) effect()
    return queue
  }
  render()
  const holdLog = () => {
    let settle!: () => void
    logHabit.mockReturnValueOnce(new Promise(resolve => { settle = () => resolve(undefined) }))
    return () => settle()
  }
  return { render, inputs, parent, child, logHabit, skipHabit, bulkLog, holdLog, resetAccount: () => reset() }
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-12T12:00:00Z')) })
afterEach(() => vi.useRealTimers())

function promptFixture(date = '2026-09-12'): ParentPromptChain {
  const root = createMockHabit({ id: 'root', scheduledDates: [date] })
  const parent = createMockHabit({ id: 'parent', parentId: root.id, scheduledDates: [date] })
  const child = createMockHabit({ id: 'child', parentId: parent.id, scheduledDates: [date] })
  const habits = [root, parent, child]
  const ancestors = computeParentPromptChain(child.id, new Map(habits.map((habit) => [habit.id, habit])), date, {
    getChildren: (id) => habits.filter((habit) => habit.parentId === id),
    isRelevantToday: () => true,
    isDueOnSelectedDate: () => true,
    skippedIds: new Set(),
    resolvedModes: new Map([[child.id, 'log']]),
  })
  return { ...ancestors[0]!, childId: child.id, date, ancestors, selectedCount: 1 }
}

it('closes each open parent question on a dismissal and offers it again on the next log', async () => {
  const queue = parentPromptHarness()
  await queue.render().handleDirectToggle(queue.child, 'log')
  expect(queue.render().parentPrompt?.habit.id).toBe(queue.parent.id)
  queue.render().dismissParentPrompts()
  expect(queue.render().parentPrompt).toBeNull()
  queue.render().checkAndPromptParentLog(queue.child.id)
  expect(queue.render().parentPrompt?.habit.id).toBe(queue.parent.id)
})

describe('parent prompt transitions', () => {
  it('enqueues in order and starts a new queue for another date', () => {
    const prompt = promptFixture()
    const first = transitionParentPromptQueue(createParentPromptQueue(prompt.date), { type: 'enqueue', prompt })
    const second = { ...prompt, childId: 'another-child' }
    const queued = transitionParentPromptQueue(first, { type: 'enqueue', prompt: second })
    expect(queued.prompts).toEqual([prompt, second])
    const nextDate = promptFixture('2026-09-13')
    expect(transitionParentPromptQueue(queued, { type: 'enqueue', prompt: nextDate })).toEqual({ date: nextDate.date, prompts: [nextDate] })
  })

  it('shifts only the active date and retains the next prompt', () => {
    const prompt = promptFixture()
    const second = { ...prompt, childId: 'another-child' }
    const queue = { date: prompt.date, prompts: [prompt, second] }
    expect(transitionParentPromptQueue(queue, { type: 'shift', date: '2026-09-13' })).toBe(queue)
    expect(transitionParentPromptQueue(queue, { type: 'shift', date: prompt.date }).prompts).toEqual([second])
  })

  it('progresses the selected ancestor prefix without changing a different prompt', () => {
    const prompt = promptFixture()
    const other = { ...prompt, childId: 'another-child' }
    const queue = { date: prompt.date, prompts: [prompt, other] }
    const progressed = transitionParentPromptQueue(queue, { type: 'progress', prompt, index: 1, checked: true })
    expect(progressed.prompts[0]?.selectedCount).toBe(2)
    expect(progressed.prompts[1]).toBe(other)
    const reduced = transitionParentPromptQueue(progressed, { type: 'progress', prompt: progressed.prompts[0]!, index: 0, checked: false })
    expect(reduced.prompts[0]?.selectedCount).toBe(0)
  })

  it('clears every prompt and owns the next date', () => {
    const prompt = promptFixture()
    const queue = { date: prompt.date, prompts: [prompt] }
    expect(transitionParentPromptQueue(queue, { type: 'clear', date: '2026-09-13' })).toEqual(createParentPromptQueue('2026-09-13'))
  })
})


describe('confirmed parent resolutions', () => {
  it('retains day resolutions across idle refetches', () => {
    const record = createConfirmedResolutionRecord('2026-09-12')
    const habit = createMockHabit({ id: 'child' })
    record.sources.set(habit.id, { habit, mode: 'log' })
    record.modes.set(habit.id, 'log')
    refreshConfirmedResolutions(record, new Map())
    expect(record.modes.get(habit.id)).toBe('log')
    refreshConfirmedResolutions(record, new Map())
    expect(record.modes.get(habit.id)).toBe('log')
    expect(record.sources.has(habit.id)).toBe(true)
  })

  it('drops persisted optimistic modes while retaining the source for a queued ancestor', () => {
    const record = createConfirmedResolutionRecord('2026-09-12')
    const child = createMockHabit({ id: 'child', isCompleted: true })
    record.sources.set(child.id, { habit: child, mode: 'skip' })
    record.modes.set(child.id, 'skip')
    record.skippedIds.add(child.id)
    refreshConfirmedResolutions(record, new Map([[child.id, child]]))
    expect(record.modes.size).toBe(0)
    expect(record.skippedIds.size).toBe(0)
    expect(record.sources.has(child.id)).toBe(true)
  })
})

describe('parent prompt controller', () => {
  it.each([false, true])('opens the parent prompt before the server answers, bad=%s', async isBadHabit => {
    const queue = parentPromptHarness()
    const parent = { ...queue.parent, isBadHabit }
    const child = { ...queue.child, isBadHabit }
    queue.inputs.habitsById = new Map([[parent.id, parent], [child.id, child]])
    queue.inputs.getChildren = id => id === parent.id ? [child] : []
    queue.logHabit.mockReturnValueOnce(new Promise(() => {}))
    void queue.render().handleDirectToggle(child, 'log')
    await Promise.resolve()
    expect(queue.render().parentPrompt?.habit.id).toBe(parent.id)
  })

  it.each((['direct', 'callback', 'ancestor'] as const).flatMap(path =>
    ([false, true] as const).map(dismiss => ({ path, dismiss })),
  ))('writes a bad parent slip only on confirm across $path, dismiss=$dismiss', async ({ path, dismiss }) => {
    const queue = parentPromptHarness()
    const date = queue.inputs.selectedDateStr
    const root = createMockHabit({ id: 'root', isBadHabit: true, scheduledDates: [date] })
    const slipped = createMockHabit({ id: 'slipped', parentId: root.id, isBadHabit: true, isCompleted: true, scheduledDates: [date] })
    const parent = { ...queue.parent, isBadHabit: true, parentId: path === 'ancestor' ? root.id : null }
    const child = { ...queue.child, isBadHabit: true }
    const habits = path === 'ancestor' ? [root, slipped, parent, child] : [parent, child]
    queue.inputs.habitsById = new Map(habits.map(habit => [habit.id, habit]))
    queue.inputs.getChildren = id => habits.filter(habit => habit.parentId === id)
    if (path === 'direct') await queue.render().handleDirectToggle(child, 'log')
    else if (path === 'callback') queue.render().checkAndPromptParentLog(child.id)
    else { queue.render().settleBulkHabitResolutions([{ habitId: child.id, mode: 'skip' }], date); await queue.render().skipFromRow(parent) }
    const targetId = path === 'ancestor' ? root.id : parent.id
    expect(queue.render().parentPrompt).toMatchObject({ habit: { id: targetId, isBadHabit: true }, mode: 'log' })
    expect(queue.logHabit.mock.calls.map(([input]) => input.habitId)).toEqual(path === 'direct' ? [child.id] : [])
    if (dismiss) queue.render().cancelParentPrompt()
    else await queue.render().confirmParentSettlement()
    expect(queue.bulkLog).toHaveBeenCalledTimes(dismiss ? 0 : 1)
    if (!dismiss) expect(queue.bulkLog).toHaveBeenCalledWith([{ habitId: targetId, date }], [])
    expect(queue.render().parentPrompt).toBeNull()
  })

  it.each(['log', 'skip'] as const)(
    'writes and asks nothing after a two-branch bulk action under a bad root, b1=%s', async b1Mode => {
      const queue = parentPromptHarness()
      const date = queue.inputs.selectedDateStr
      const root = createMockHabit({ id: 'root', isBadHabit: true, scheduledDates: [date] })
      const habits = [root, ...['a', 'b'].flatMap(id => [createMockHabit({ id, parentId: root.id, isBadHabit: true, scheduledDates: [date] }), createMockHabit({ id: `${id}1`, parentId: id, isBadHabit: true, scheduledDates: [date] })])]
      queue.inputs.habitsById = new Map(habits.map(habit => [habit.id, habit]))
      queue.inputs.getChildren = id => habits.filter(habit => habit.parentId === id)
      queue.render().settleBulkHabitResolutions([{ habitId: 'a1', mode: 'log' }, { habitId: 'b1', mode: b1Mode }], date)
      await Promise.resolve(); await Promise.resolve()
      for (const write of [queue.skipHabit, queue.logHabit, queue.bulkLog]) expect(write).not.toHaveBeenCalled()
      expect(queue.render().parentPrompt).toBeNull()
    })
  it.each((['log', 'skip'] as const).flatMap(b1Mode => ([false, true] as const).map(dismiss => ({ b1Mode, dismiss }))))('offers the bad root after two-branch row resolutions confirm, b1=$b1Mode, dismiss=$dismiss', async ({ b1Mode, dismiss }) => {
    const queue = parentPromptHarness(); const habits = ([['root'], ['a', 'root'], ['a1', 'a'], ['b', 'root'], ['b1', 'b']] as const).map(([id, parentId]) => createMockHabit({ id, parentId, isBadHabit: true, scheduledDates: [queue.inputs.selectedDateStr] }))
    queue.inputs.habitsById = new Map(habits.map(habit => [habit.id, habit])); queue.inputs.getChildren = id => habits.filter(habit => habit.parentId === id)
    await queue.render().handleDirectToggle(habits[2]!, 'log'); await (b1Mode === 'log' ? queue.render().handleDirectToggle(habits[4]!, 'log') : queue.render().skipFromRow(habits[4]!)); for (const id of ['a', 'b']) { expect(queue.render().parentPrompt?.ancestors.map(({ habit }) => habit.id)).toEqual([id]); await queue.render().confirmParentSettlement() }
    expect(queue.render().parentPrompt).toMatchObject({ habit: { id: 'root', isBadHabit: true }, mode: 'log' }); if (dismiss) queue.render().cancelParentPrompt(); else await queue.render().confirmParentSettlement()
    expect(queue.bulkLog.mock.calls.map(([items]) => items[0]?.habitId)).toEqual(['a', 'b', ...(dismiss ? [] : ['root'])]); expect(queue.render().parentPrompt).toBeNull()
  })

  it('offers and confirms the parent after its child is logged', async () => {
    const queue = parentPromptHarness()
    await queue.render().handleDirectToggle(queue.child, 'log')
    const prompted = queue.render()
    expect(prompted.parentPrompt?.habit.id).toBe(queue.parent.id)
    await prompted.confirmParentSettlement()
    expect(queue.bulkLog).toHaveBeenCalledWith([{ habitId: queue.parent.id, date: queue.inputs.selectedDateStr }], [])
    expect(queue.render().parentPrompt).toBeNull()
  })

  it('deduplicates a pending toggle and releases its parent when the child fails', async () => {
    const queue = parentPromptHarness()
    let reject!: (error: Error) => void
    queue.logHabit.mockReturnValueOnce(new Promise((_, fail) => { reject = fail }))
    const first = queue.render().handleDirectToggle(queue.child, 'log')
    expect(queue.render().parentPrompt?.habit.id).toBe(queue.parent.id)
    await queue.render().handleDirectToggle(queue.child, 'log')
    expect(queue.logHabit).toHaveBeenCalledOnce()
    reject(new Error('Write failed'))
    await first
    expect(queue.render().parentPrompt).toBeNull()
    expect(queue.inputs.clearRecentlyCompleted).toHaveBeenCalledWith(queue.child.id, queue.inputs.selectedDateStr)
  })

  it('runs the opposite tap after the write in flight and releases its parent', async () => {
    const queue = parentPromptHarness()
    const finish = queue.holdLog()
    const first = queue.render().handleDirectToggle(queue.child, 'log')
    await queue.render().handleDirectToggle(queue.child, 'unlog')
    expect(queue.logHabit).toHaveBeenCalledOnce()
    expect(queue.inputs.clearRecentlyCompleted).toHaveBeenCalledWith(queue.child.id, queue.inputs.selectedDateStr)
    finish()
    await first
    expect(queue.logHabit.mock.calls.map(([input]) => input.intent)).toEqual(['log', 'unlog'])
    expect(queue.render().parentPrompt).toBeNull()
  })

  it('keeps the parent prompt when a tap during an unlog logs again', async () => {
    const queue = parentPromptHarness()
    const finish = queue.holdLog()
    const first = queue.render().handleDirectToggle(queue.child, 'unlog')
    await queue.render().handleDirectToggle(queue.child, 'log')
    finish()
    await first
    expect(queue.logHabit.mock.calls.map(([input]) => input.intent)).toEqual(['unlog', 'log'])
    expect(queue.render().parentPrompt?.habit.id).toBe(queue.parent.id)
  })

  it.each(['account', 'date'] as const)('does not carry a tap in flight across another %s', async change => {
    const queue = parentPromptHarness()
    const finish = queue.holdLog()
    const first = queue.render().handleDirectToggle(queue.child, 'log')
    if (change === 'account') {
      await queue.render().handleDirectToggle(queue.child, 'unlog')
      queue.resetAccount()
      queue.render()
    } else {
      queue.inputs.selectedDateStr = '2026-09-11'
      await queue.render().handleDirectToggle(queue.child, 'log')
    }
    finish()
    await first
    expect(queue.logHabit.mock.calls.map(([input]) => input.date)).toEqual(change === 'account' ? ['2026-09-12'] : ['2026-09-12', '2026-09-11'])
  })

  it.each([false, true])('waits for the child and rejects an obsolete account: %s', async replaceAccount => {
    const queue = parentPromptHarness()
    let finish!: () => void
    queue.logHabit.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(undefined) }))
    const child = queue.render().handleDirectToggle(queue.child, 'log')
    const confirmation = queue.render().confirmParentSettlement()
    await Promise.resolve()
    expect(queue.bulkLog).not.toHaveBeenCalled()
    if (replaceAccount) { queue.resetAccount(); queue.render() }
    finish()
    await Promise.all([child, confirmation])
    expect(queue.bulkLog).toHaveBeenCalledTimes(replaceAccount ? 0 : 1)
  })

  it('withdraws a skip prompt when the row undo restores its child', async () => {
    const queue = parentPromptHarness()
    await queue.render().skipFromRow(queue.child)
    expect(queue.render().parentPrompt?.mode).toBe('skip')
    queue.skipHabit.mock.calls[0]?.[0].onUndo?.()
    expect(queue.render().parentPrompt).toBeNull()
  })

  it('reports a partial confirmation failure', async () => {
    const failed = parentPromptHarness()
    failed.render().checkAndPromptParentLog(failed.child.id)
    failed.bulkLog.mockResolvedValueOnce({ results: [{ habitId: failed.parent.id, status: 'Failed' }] })
    await failed.render().confirmParentSettlement()
    expect(failed.inputs.showError).toHaveBeenCalledWith('habits.bulkBar.partialFailure')
  })

  it('refuses an unresolved account day and clears the queue when the date changes', async () => {
    const queue = parentPromptHarness()
    queue.inputs.profile = undefined
    await queue.render().handleDirectToggle(queue.child, 'log')
    expect(queue.logHabit).not.toHaveBeenCalled()
    queue.inputs.profile = createMockProfile({ timeZone: 'UTC' })
    queue.render().checkAndPromptParentLog(queue.child.id)
    expect(queue.render().parentPrompt).not.toBeNull()
    queue.inputs.selectedDateStr = '2026-09-13'
    expect(queue.render().parentPrompt).toBeNull()
  })
})


it('prompts for a resolved child loaded only in the drill inventory', async () => {
  const queue = parentPromptHarness()
  queue.inputs.habitsById = new Map([[queue.parent.id, queue.parent]])
  queue.inputs.getChildren = () => []
  Object.assign(queue.inputs, { additionalHabitsById: new Map([[queue.child.id, queue.child]]) })
  await queue.render().handleDirectToggle(queue.child, 'log')
  expect(queue.render().parentPrompt?.habit.id).toBe(queue.parent.id)
})


it('keeps current schedule facts ahead of a stale drill child', async () => {
  const queue = parentPromptHarness()
  const sibling = createMockHabit({ id: 'sibling', parentId: queue.parent.id, scheduledDates: [queue.inputs.selectedDateStr] })
  queue.inputs.habitsById.set(sibling.id, sibling)
  queue.inputs.additionalHabitsById = new Map([[sibling.id, { ...sibling, isCompleted: true }]])
  await queue.render().handleDirectToggle(queue.child, 'log')
  expect(queue.render().parentPrompt).toBeNull()
})

it.each([false, true])('asks about a parent only after the list of Today replaces the saved day, with an overdue sub-habit: %s', async hasOverdue => {
  const queue = parentPromptHarness()
  queue.inputs.isSavedDay = true
  await queue.render().handleDirectToggle(queue.child, 'log')
  expect(queue.render().parentPrompt).toBeNull()
  const late = createMockHabit({ id: 'late', parentId: queue.parent.id, isOverdue: true })
  const children = hasOverdue ? [queue.child, late] : [queue.child]
  Object.assign(queue.inputs, { isSavedDay: false, updatedAt: 2, getChildren: (id: string) => id === queue.parent.id ? children : [],
    habitsById: new Map([queue.parent, ...children].map(habit => [habit.id, habit])) })
  queue.render()
  expect(queue.render().parentPrompt?.habit.id).toBe(hasOverdue ? undefined : queue.parent.id)
})

describe('a bulk action changes only the marked habits', () => {
  it.each((['skip', 'log'] as const).flatMap(mode => [false, true].flatMap(isBadHabit =>
    [['child'], ['parent', 'child']].map(marked => ({ mode, isBadHabit, marked })))))(
    'writes nothing on an unmarked parent after a bulk action: $mode, bad=$isBadHabit, marked=$marked', async ({ mode, isBadHabit, marked }) => {
      const queue = parentPromptHarness()
      const date = queue.inputs.selectedDateStr
      const root = createMockHabit({ id: 'root', isBadHabit, scheduledDates: [date] })
      const habits = [root, { ...queue.parent, parentId: root.id, isBadHabit }, { ...queue.child, isBadHabit }]
      queue.inputs.habitsById = new Map(habits.map(habit => [habit.id, habit]))
      queue.inputs.getChildren = id => habits.filter(habit => habit.parentId === id)
      queue.render().settleBulkHabitResolutions(marked.map(habitId => ({ habitId, mode })), date)
      await Promise.resolve()
      for (const write of [queue.skipHabit, queue.logHabit, queue.bulkLog]) expect(write).not.toHaveBeenCalled()
      expect(queue.render().parentPrompt).toBeNull()
    })

  it('opens the parent prompt when a row skip resolves the last child of a bulk skip', async () => {
    const queue = parentPromptHarness()
    const date = queue.inputs.selectedDateStr
    const sibling = createMockHabit({ id: 'sibling', parentId: queue.parent.id, scheduledDates: [date] })
    queue.inputs.habitsById.set(sibling.id, sibling)
    queue.inputs.getChildren = id => id === queue.parent.id ? [queue.child, sibling] : []
    queue.render().settleBulkHabitResolutions([{ habitId: queue.child.id, mode: 'skip' }], date)
    await queue.render().skipFromRow(sibling)
    expect(queue.render().parentPrompt).toMatchObject({ habit: { id: queue.parent.id }, mode: 'skip' })
  })
})
