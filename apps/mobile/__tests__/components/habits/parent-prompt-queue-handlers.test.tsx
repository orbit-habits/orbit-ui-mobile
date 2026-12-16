import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { DAY_FILTERS } from '@orbit/shared/__tests__/concurrent-habit-writes-fixtures'
import { QUEUED_TOGGLE_DAY, describeQueuedToggle } from '@orbit/shared/__tests__/queued-toggle-fixtures'
import { useParentPromptQueue } from '@/components/habits/use-parent-prompt-queue'
import { useHabits, useLogHabit } from '@/hooks/use-habits'
import { setAccountId } from '@/lib/account-scope'
import { i18n } from '@/lib/i18n'
import { subscribeBulkReplaySuccesses } from '@/lib/bulk-replay-events'
import { queryClient } from '@/lib/query-client'
import { useAuthStore } from '@/stores/auth-store'

const { sqliteDb } = await vi.hoisted(async () => {
  const { DatabaseSync } = await import('node:sqlite')
  return { sqliteDb: new DatabaseSync(':memory:') }
})
vi.mock('posthog-react-native', () => ({ PostHog: class { optIn = vi.fn(async () => {}); optOut = vi.fn(async () => {}); identify = vi.fn(); reset = vi.fn(); capture = vi.fn() } }))
vi.mock('@react-native-community/netinfo', () => ({ default: { addEventListener: () => () => {}, fetch: () => Promise.resolve({ isConnected: true, isInternetReachable: true }) } }))
vi.mock('expo-sqlite', () => ({ openDatabaseSync: () => ({ execSync: (sql: string) => sqliteDb.exec(sql), runSync: (sql: string, p: import('node:sqlite').SQLInputValue[] = []) => { sqliteDb.prepare(sql).run(...p) }, getAllSync: (sql: string, p: import('node:sqlite').SQLInputValue[] = []) => sqliteDb.prepare(sql).all(...p), getFirstSync: (sql: string, p: import('node:sqlite').SQLInputValue[] = []) => sqliteDb.prepare(sql).get(...p) ?? null, withTransactionSync: (t: () => void) => { sqliteDb.exec('BEGIN'); try { t(); sqliteDb.exec('COMMIT') } catch (e) { sqliteDb.exec('ROLLBACK'); throw e } } }) }))
vi.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }))
vi.mock('expo-secure-store',() => ({ getItemAsync: vi.fn(() => Promise.resolve('access-token')), setItemAsync: vi.fn(() => Promise.resolve()), deleteItemAsync: vi.fn(() => Promise.resolve()) }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn((key: string) => Promise.resolve(key === '@orbit/offline-state' ? null : '1')), setItem: vi.fn(() => Promise.resolve()), removeItem: vi.fn(() => Promise.resolve()) } }))

const replay = vi.hoisted(() => ({ unsubscribe: vi.fn() }))
vi.mock('@/lib/bulk-replay-events', () => ({ subscribeBulkReplaySuccesses: vi.fn(() => replay.unsubscribe) }))

let tree: ReactTestRenderer | undefined
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(async () => { await act(() => tree?.unmount()); tree = undefined; vi.useRealTimers(); vi.unstubAllGlobals() })

function queueInputs() {
  const habit = createMockHabit({ id: 'habit', scheduledDates: ['2026-09-12'] })
  const mutation = { mutateAsync: vi.fn() }
  return {
    habit,
    inputs: {
      selectedDateStr: '2026-09-12', selectedDate: new Date(2026, 8, 12),
      profile: createMockProfile({ timeZone: 'UTC' }), accountTimeZone: 'UTC', settlementDateIsReadOnly: () => false,
      habitsById: new Map([[habit.id, habit]]), getChildren: () => [],
      visibility: { isRelevantToday: () => true, isDueOnSelectedDate: () => true },
      view: 'today', habitsQuery: { dataUpdatedAt: 1, refetch: vi.fn(() => Promise.resolve(undefined)) },
      markRecentlyCompleted: vi.fn(), clearRecentlyCompleted: vi.fn(),
      showError: vi.fn(), t: i18n.t,
      bulkLog: mutation, bulkSkip: mutation,
      skipMutation: { ...mutation, mutateAsync: () => Promise.resolve({ skipId: 'skip', outcome: undefined }) }, logMutateAsync: mutation.mutateAsync, refetch: vi.fn(() => Promise.resolve(undefined)),
    } as unknown as Parameters<typeof useParentPromptQueue>[0],
  }
}

describeQueuedToggle({
  getClient: () => queryClient,
  act: async (action) => { await act(action) },
  mount: async () => {
    setAccountId('account-a')
    useAuthStore.setState({ isAuthenticated: true, user: { userId: 'account-a', name: 'Alex', email: 'alex@example.com' } })
    const { inputs } = queueInputs()
    let queue!: ReturnType<typeof useParentPromptQueue>
    function Probe() {
      const habitsQuery = useHabits(DAY_FILTERS, { completeDay: true })
      const log = useLogHabit()
      queue = useParentPromptQueue({ ...inputs, selectedDateStr: QUEUED_TOGGLE_DAY, habitsById: habitsQuery.data?.habitsById ?? new Map(),
        habitsQuery, refetch: habitsQuery.refetch, logMutateAsync: log.mutateAsync, showToggle: log.showToggle })
      return null
    }
    await act(() => { tree = create(<QueryClientProvider client={queryClient}><Probe /></QueryClientProvider>) })
    return (habit, intent) => queue.handleDirectToggle(habit, intent)
  },
})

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

it('subscribes to bulk replay once across rerenders with unchanged inputs', async () => {
  vi.mocked(subscribeBulkReplaySuccesses).mockClear()
  replay.unsubscribe.mockClear()
  const { inputs } = queueInputs()
  function Probe() { useParentPromptQueue(inputs); return null }
  await act(() => { tree = create(<Probe />) })
  for (let index = 0; index < 3; index += 1) await act(() => tree!.update(<Probe />))
  expect(subscribeBulkReplaySuccesses).toHaveBeenCalledTimes(1)
  expect(replay.unsubscribe).not.toHaveBeenCalled()
  inputs.selectedDateStr = '2026-09-13'
  await act(() => tree!.update(<Probe />))
  expect(subscribeBulkReplaySuccesses).toHaveBeenCalledTimes(2)
  expect(replay.unsubscribe).toHaveBeenCalledTimes(1)
  await act(() => tree!.unmount())
  tree = undefined
  expect(replay.unsubscribe).toHaveBeenCalledTimes(2)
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
  const replaySuccess = vi.mocked(subscribeBulkReplaySuccesses).mock.calls.at(-1)![0]
  await act(async () => {
    replaySuccess({ mutationId: 'replayed-child', type: 'bulkLogHabits', items: [{ habitId: child.id, date: inputs.selectedDateStr }] })
    await Promise.resolve()
  })
  expect(inputs.logMutateAsync).toHaveBeenCalledWith({ habitId: parent.id, date: inputs.selectedDateStr, intent: 'log' })
})
