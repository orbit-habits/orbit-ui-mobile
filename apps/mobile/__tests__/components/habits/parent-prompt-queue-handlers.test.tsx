import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { useParentPromptQueue } from '@/components/habits/use-parent-prompt-queue'
import { setAccountId } from '@/lib/account-scope'
import { notifyBulkReplaySuccess } from '@/lib/bulk-replay-events'
import { i18n } from '@/lib/i18n'

const storage = vi.hoisted(() => new Map<string, string>())
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => Promise.resolve(storage.get(key) ?? null),
    setItem: (key: string, value: string) => { storage.set(key, value); return Promise.resolve() },
  },
}))

let accountIndex = 0
let accountId = 'account-0'
let tree: ReactTestRenderer | undefined
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  storage.clear()
  accountIndex += 1
  accountId = `account-${accountIndex}`
  setAccountId(accountId)
})
afterEach(async () => { await act(() => tree?.unmount()); tree = undefined; setAccountId(null); vi.useRealTimers(); vi.unstubAllGlobals() })

function queueInputs() {
  const habit = createMockHabit({ id: 'habit', scheduledDates: ['2026-09-12'] })
  const mutation = { mutateAsync: vi.fn() }
  const markRecentlyCompleted = vi.fn()
  return {
    habit,
    markRecentlyCompleted,
    inputs: {
      selectedDateStr: '2026-09-12', selectedDate: new Date(2026, 8, 12),
      profile: createMockProfile({ timeZone: 'UTC' }), accountTimeZone: 'UTC', settlementDateIsReadOnly: () => false,
      habitsById: new Map([[habit.id, habit]]), getChildren: () => [],
      visibility: { isRelevantToday: () => true, isDueOnSelectedDate: () => true },
      view: 'today', habitsQuery: { dataUpdatedAt: 1, refetch: vi.fn(() => Promise.resolve(undefined)) },
      markRecentlyCompleted, clearRecentlyCompleted: vi.fn(),
      showError: vi.fn(), t: i18n.t,
      bulkLog: mutation, bulkSkip: mutation,
      skipMutation: { ...mutation, mutateAsync: () => Promise.resolve({ skipId: 'skip', outcome: undefined }) }, logMutateAsync: mutation.mutateAsync, refetch: vi.fn(() => Promise.resolve(undefined)),
    } as unknown as Parameters<typeof useParentPromptQueue>[0],
  }
}

it('retains every handler across rerenders and dispatches through the latest mutation', async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-12T12:00:00Z'))
  const { habit, inputs } = queueInputs()
  let queue!: ReturnType<typeof useParentPromptQueue>
  function Probe() { queue = useParentPromptQueue(inputs); return null }
  await act(() => { tree = create(<Probe />) })
  const first = queue
  const latestSkip = vi.fn(() => Promise.resolve({ skipId: 'skip', outcome: undefined }))
  inputs.skipMutation = { ...inputs.skipMutation, mutateAsync: latestSkip }
  for (let index = 0; index < 3; index += 1) await act(() => tree!.update(<Probe />))
  const handlers = ['cancelParentPrompt', 'checkAndPromptParentLog', 'settleBulkHabitResolutions',
    'skipFromRow', 'confirmParentSettlement', 'selectParentAncestor', 'handleDirectToggle'] as const
  for (const handler of handlers) expect(queue[handler], handler).toBe(first[handler])
  await act(async () => { await first.skipFromRow(habit) })
  expect(latestSkip).toHaveBeenCalledWith({ habitId: habit.id, date: inputs.selectedDateStr, onUndo: expect.any(Function) })
})

it('subscribes to bulk replay once across rerenders with unchanged inputs and cleans up on date change and unmount', async () => {
  const { habit, inputs, markRecentlyCompleted } = queueInputs()
  const storageKey = `@orbit/bulk-replay-successes:${accountId}`
  function Probe() { useParentPromptQueue(inputs); return null }
  await act(() => { tree = create(<Probe />) })
  for (let index = 0; index < 3; index += 1) await act(() => tree!.update(<Probe />))
  await act(async () => {
    await notifyBulkReplaySuccess({ mutationId: 'same-date', type: 'bulkLogHabits', items: [{ habitId: habit.id, date: '2026-09-12' }] })
  })
  expect(markRecentlyCompleted).toHaveBeenCalledExactlyOnceWith(habit.id, '2026-09-12')
  expect(storage.get(storageKey)).toBe('[]')

  markRecentlyCompleted.mockClear()
  inputs.selectedDateStr = '2026-09-13'
  inputs.habitsById.set(habit.id, createMockHabit({ id: habit.id, scheduledDates: ['2026-09-13'] }))
  await act(() => tree!.update(<Probe />))
  await act(async () => {
    await notifyBulkReplaySuccess({ mutationId: 'stale-date', type: 'bulkLogHabits', items: [{ habitId: habit.id, date: '2026-09-12' }] })
  })
  expect(markRecentlyCompleted).not.toHaveBeenCalled()
  expect(storage.get(storageKey)).toContain('"mutationId":"stale-date"')

  await act(async () => {
    await notifyBulkReplaySuccess({ mutationId: 'next-date', type: 'bulkLogHabits', items: [{ habitId: habit.id, date: '2026-09-13' }] })
  })
  expect(markRecentlyCompleted).toHaveBeenCalledExactlyOnceWith(habit.id, '2026-09-13')

  markRecentlyCompleted.mockClear()
  await act(() => tree!.unmount())
  tree = undefined
  await act(async () => {
    await notifyBulkReplaySuccess({ mutationId: 'after-unmount', type: 'bulkLogHabits', items: [{ habitId: habit.id, date: '2026-09-13' }] })
  })
  expect(markRecentlyCompleted).not.toHaveBeenCalled()
  expect(storage.get(storageKey)).toContain('"mutationId":"after-unmount"')
})


it('settles the parent after a replay resolves a drill-only child', async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-12T12:00:00Z'))
  const { inputs } = queueInputs()
  const parent = createMockHabit({ id: 'parent', scheduledDates: [inputs.selectedDateStr] })
  const child = createMockHabit({ id: 'child', parentId: parent.id, scheduledDates: [inputs.selectedDateStr] })
  inputs.habitsById.set(parent.id, parent)
  inputs.additionalHabitsById = new Map([[child.id, child]])
  function Probe() { useParentPromptQueue(inputs); return null }
  await act(() => { tree = create(<Probe />) })
  await act(async () => {
    await notifyBulkReplaySuccess({ mutationId: 'replayed-child', type: 'bulkLogHabits', items: [{ habitId: child.id, date: inputs.selectedDateStr }] })
    await Promise.resolve()
  })
  expect(inputs.logMutateAsync).toHaveBeenCalledWith({ habitId: parent.id, date: inputs.selectedDateStr, intent: 'log' })
})
