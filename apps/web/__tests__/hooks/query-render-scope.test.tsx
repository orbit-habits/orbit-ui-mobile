import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { useHabitDetail, useHabitMetrics, useHabits } from '@/hooks/use-habit-queries'
import { useProfile } from '@/hooks/use-profile'

vi.mock('next-intl', () => ({ useLocale: () => 'en' }))
vi.mock('@/hooks/use-color-scheme', () => {
  const scheme = { syncThemeFromProfile: () => {}, detectAndSaveThemeIfNeeded: () => {} }
  return { useColorScheme: () => scheme }
})
vi.mock('@/stores/auth-store', () => ({
  useHeldAccountId: () => 'account-a',
  useAuthStore: Object.assign((selector: (state: { isAuthenticated: boolean }) => unknown) => selector({ isAuthenticated: true }), {
    getState: () => ({ confirmSessionRefreshFailure: async () => {}, recoverSessionRefreshFailure: async () => {} }),
  }),
}))

const metrics = { currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 50, monthlyCompletionRate: 50, totalCompletions: 1, lastCompletedDate: null }
const emptyPage = { items: [], page: 1, pageSize: 100, totalCount: 0, totalPages: 0 }
const fetchStub = vi.fn<typeof fetch>()

describe('web query hook render scope', () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>

  beforeEach(() => {
    queryClient.clear()
    fetchStub.mockReset()
    vi.stubGlobal('fetch', fetchStub)
  })

  it.each([
    { name: 'useProfile', body: createMockProfile(), queryKey: profileKeys.all, useRead: () => useProfile().profile },
    { name: 'useHabits', body: emptyPage, queryKey: habitKeys.lists(), useRead: () => useHabits({}).data },
    { name: 'useHabitMetrics', body: metrics, queryKey: habitKeys.metrics('h-1'), useRead: () => useHabitMetrics('h-1').data },
  ])('does not render a $name consumer for a background refetch with equal data', async ({ body, queryKey, useRead }) => {
    fetchStub.mockImplementation(() => Promise.resolve(Response.json(body)))
    let renders = 0
    const { result } = renderHook(() => { renders += 1; return useRead() }, { wrapper })
    await waitFor(() => expect(result.current).toBeDefined())
    const settledRenders = renders
    const reads = fetchStub.mock.calls.length

    await act(async () => {
      await queryClient.refetchQueries({ queryKey })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(fetchStub.mock.calls.length).toBeGreaterThan(reads)
    expect(renders).toBe(settledRenders)
  })

  it('renders a consumer that reads isFetching while its refetch is in flight', async () => {
    fetchStub.mockRejectedValueOnce(new Error('unavailable')).mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => {
      const detail = useHabitDetail('h-1')
      return { isFetching: detail.isFetching, isError: detail.isError, retry: detail.retry }
    }, { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.isFetching).toBe(false)

    act(() => { void result.current.retry() })

    await waitFor(() => expect(result.current.isFetching).toBe(true))
  })
})
