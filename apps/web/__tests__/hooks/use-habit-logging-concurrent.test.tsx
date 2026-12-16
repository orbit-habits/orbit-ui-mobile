import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, vi } from 'vitest'
import { DAY_FILTERS, describeConcurrentHabitWrites } from '@orbit/shared/__tests__/concurrent-habit-writes'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useBulkLogHabits, useBulkSkipHabits, useDeleteHabit, useHabits, useLogHabit, useSkipHabit } from '@/hooks/use-habits'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => name === 'auth_token' ? { value: ACCOUNT_A_ACCESS_TOKEN } : undefined }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

let client: QueryClient
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebratedDate: '' })
})

describeConcurrentHabitWrites({
  getClient: () => client,
  getCelebration: () => useUIStore.getState().activeCelebration,
  act: async (action) => { await act(action) },
  mount: async () => {
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result, unmount } = renderHook(() => ({
      habits: useHabits(DAY_FILTERS, undefined, { completeDay: true }),
      log: useLogHabit(), skip: useSkipHabit(), bulkLog: useBulkLogHabits(), bulkSkip: useBulkSkipHabits(), remove: useDeleteHabit(),
    }), { wrapper })
    return {
      unmount, refetch: () => result.current.habits.refetch(),
      log: (habitId) => result.current.log.mutateAsync({ habitId, intent: 'log' }),
      skip: (habitId) => result.current.skip.mutateAsync({ habitId }),
      bulkLog: (habitId) => result.current.bulkLog.mutateAsync([{ habitId }]),
      bulkSkip: (habitId) => result.current.bulkSkip.mutateAsync([{ habitId }]),
      remove: (habitId) => result.current.remove.mutateAsync(habitId),
    }
  },
})
