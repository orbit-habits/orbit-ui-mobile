import { vi } from 'vitest'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describeLinkedGoalCacheSuite } from '@orbit/shared/test-support/linked-goal-cache-suite'
import { logHabitResponseSchema } from '@orbit/shared/types/habit'
import { useLogHabit } from '@/hooks/use-habits'
import { act, renderHook } from '@testing-library/react'
import { logHabit } from '@/lib/actions/habits'

vi.mock('@/lib/actions/habits', () => ({ logHabit: vi.fn() }))
vi.mock('@/lib/posthog', () => ({ captureHabitLogged: vi.fn() }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showError: vi.fn() }),
}))

describeLinkedGoalCacheSuite({
  createQueryClient: (config) => new QueryClient(config),
  mountMutation: async (queryClient, intent = 'log') => {
    const { result, unmount } = renderHook(() => useLogHabit(), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client: queryClient as QueryClient }, children),
    })
    return {
      run: () => act(async () => { await result.current.mutateAsync({ habitId: 'habit-1', intent }) }),
      unmount: () => act(async () => { unmount(); await Promise.resolve() }),
    }
  },
  respond: (response) => {
    vi.mocked(logHabit).mockResolvedValue(logHabitResponseSchema.parse(response))
  },
  reject: (error) => {
    vi.mocked(logHabit).mockRejectedValue(error)
  },
})
