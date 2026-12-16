import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { DAY_FILTERS } from '@orbit/shared/__tests__/concurrent-habit-writes-fixtures'
import { QUEUED_TOGGLE_DAY, describeQueuedToggle } from '@orbit/shared/__tests__/queued-toggle-fixtures'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useParentPromptQueue } from '@/components/habits/use-parent-prompt-queue'
import { useHabits, useLogHabit } from '@/hooks/use-habits'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => name === 'auth_token' ? { value: ACCOUNT_A_ACCESS_TOKEN } : undefined }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

let tree: ReactTestRenderer | undefined
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(async () => { await act(() => tree?.unmount()); tree = undefined; vi.useRealTimers(); vi.unstubAllGlobals() })

function queueInputs() {
  const habit = createMockHabit({ id: 'habit', scheduledDates: ['2026-09-12'] })
  const mutation = { mutateAsync: vi.fn(() => Promise.resolve(undefined)) }
  return {
    habit,
    inputs: {
      selectedDateStr: '2026-09-12', selectedDate: new Date(2026, 8, 12),
      profile: createMockProfile({ timeZone: 'UTC' }),
      habitsById: new Map([[habit.id, habit]]), getChildren: () => [],
      visibility: { isRelevantToday: () => true, isDueOnSelectedDate: () => true },
      view: 'today', habitsQuery: { dataUpdatedAt: 1, refetch: vi.fn(() => Promise.resolve(undefined)) },
      markRecentlyCompleted: vi.fn(), clearRecentlyCompleted: vi.fn(),
      showError: vi.fn(), t: (key: string) => key,
      bulkLog: mutation, bulkSkip: mutation,
      skipHabit: mutation, logHabit: mutation,
    } as unknown as Parameters<typeof useParentPromptQueue>[0],
  }
}

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

describeQueuedToggle({
  getClient: () => client,
  act: async (action) => { await act(action) },
  mount: async () => {
    useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
    const { inputs } = queueInputs()
    let queue!: ReturnType<typeof useParentPromptQueue>
    function Probe() {
      const habitsQuery = useHabits(DAY_FILTERS, undefined, { completeDay: true })
      const logHabit = useLogHabit()
      queue = useParentPromptQueue({ ...inputs, selectedDateStr: QUEUED_TOGGLE_DAY, habitsById: habitsQuery.data?.habitsById ?? new Map(), habitsQuery, logHabit })
      return null
    }
    await act(() => { tree = create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>) })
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
  const latestSkip = vi.fn(() => Promise.resolve({ skipId: 'skip' }))
  inputs.skipHabit = { ...inputs.skipHabit, mutateAsync: latestSkip }
  for (let index = 0; index < 3; index += 1) await act(() => tree!.update(<Probe />))
  const handlers = ['cancelParentPrompt', 'checkAndPromptParentLog', 'settleBulkHabitResolutions',
    'skipFromRow', 'confirmParentSettlement', 'selectParentAncestor', 'handleDirectToggle'] as const
  for (const handler of handlers) expect(queue[handler], handler).toBe(first[handler])
  await act(async () => { await first.skipFromRow(habit) })
  expect(latestSkip).toHaveBeenCalledWith({ habitId: habit.id, date: inputs.selectedDateStr, onUndo: expect.any(Function) })
})
