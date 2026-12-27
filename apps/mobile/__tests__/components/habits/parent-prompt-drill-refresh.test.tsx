import { act, create } from 'react-test-renderer'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import { registerParentPromptDrillRefreshSuite } from '@orbit/shared/test-support/parent-prompt-drill-refresh-suite'
import { useParentPromptQueue } from '@/components/habits/use-parent-prompt-queue'
import { useHabitListDrill, useHabitListVisibility, useHabitRecentCompletionState, useHabitRecentCompletions } from '@/components/habits/use-habit-list-state'

vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-mutation' }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

registerParentPromptDrillRefreshSuite({
  act,
  create,
  setOnline: (online) => { onlineManager.setOnline(online) },
  wrapWithClient: (Probe) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return {
      render: () => <QueryClientProvider client={client}><Probe /></QueryClientProvider>,
      clear: () => { client.clear() },
    }
  },
  useProbe: ({ date, profile, snapshot, habitsQuery, bulkLog, log }) => {
    const recent = useHabitRecentCompletionState({ selectedDateStr: date })
    const completions = useHabitRecentCompletions({ selectedDateStr: date, setRecentlyCompletedDates: recent.setRecentlyCompletedDates })
    const list = useHabitListVisibility({ movingHabitId: null }, snapshot, { selectedDateStr: date }, { searchQuery: '', showCompleted: false }, recent)
    const { drill } = useHabitListDrill(
      { ...snapshot, habitsQuery } as unknown as Parameters<typeof useHabitListDrill>[0],
      { selectedDateStr: date, todayStr: date },
      { searchQuery: '', showCompleted: false, view: 'general' },
      recent,
    )
    const queue = useParentPromptQueue({
      selectedDateStr: date,
      selectedDate: new Date(`${date}T12:00:00Z`),
      profile,
      habitsById: snapshot.habitsById,
      additionalHabitsById: drill.settlementHabitsById,
      additionalHabitsUpdatedAtById: drill.settlementUpdatedAtById,
      getChildren: () => [],
      visibility: list.visibility,
      view: 'general',
      habitsQuery,
      ...completions,
      bulkLog,
      bulkSkip: { mutateAsync: vi.fn() },
      showError: vi.fn(),
      t: (key: string) => key,
      logMutateAsync: log,
      skipMutation: { mutateAsync: vi.fn() },
      accountTimeZone: 'UTC',
      settlementDateIsReadOnly: () => false,
    } as unknown as Parameters<typeof useParentPromptQueue>[0])
    return { drill, queue }
  },
})
