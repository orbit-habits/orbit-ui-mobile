import { act, create } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import { registerParentPromptResolutionSuite } from '@orbit/shared/test-support/parent-prompt-resolution-suite'
import { useParentPromptQueue } from '@/components/habits/use-parent-prompt-queue'
import { useHabitListVisibility, useHabitRecentCompletionState, useHabitRecentCompletions } from '@/components/habits/use-habit-list-state'

vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-mutation' }))
vi.mock('@/lib/orbit-widget', () => ({ syncWidget: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

registerParentPromptResolutionSuite({
  act,
  create,
  wrapWithClient: (Probe) => {
    const client = new QueryClient()
    return () => <QueryClientProvider client={client}><Probe /></QueryClientProvider>
  },
  useProbe: ({ date, view, profile, snapshot, habitsQuery, bulkLog, bulkSkip, log, skip }) => {
    const recent = useHabitRecentCompletionState({ selectedDateStr: date })
    const completions = useHabitRecentCompletions({ selectedDateStr: date, setRecentlyCompletedDates: recent.setRecentlyCompletedDates })
    const { visibility } = useHabitListVisibility({ movingHabitId: null }, snapshot, { selectedDateStr: date }, { searchQuery: '', showCompleted: false }, recent)
    return useParentPromptQueue({
      selectedDateStr: date,
      selectedDate: new Date(`${date}T12:00:00Z`),
      profile,
      habitsById: snapshot.habitsById,
      getChildren: (id: string) => (snapshot.childrenByParent.get(id) ?? []).map((childId) => snapshot.habitsById.get(childId)!),
      visibility,
      view,
      habitsQuery,
      bulkLog,
      bulkSkip,
      ...completions,
      showError: vi.fn(),
      t: (key: string) => key,
      skipMutation: { mutateAsync: skip },
      logMutateAsync: log,
      accountTimeZone: 'UTC',
      settlementDateIsReadOnly: () => false,
    } as unknown as Parameters<typeof useParentPromptQueue>[0])
  },
})
