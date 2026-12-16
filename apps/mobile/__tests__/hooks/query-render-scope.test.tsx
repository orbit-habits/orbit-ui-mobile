import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { useHabitMetrics, useHabits } from '@/hooks/use-habit-queries'
import { useProfile } from '@/hooks/use-profile'
import { apiClient } from '@/lib/api-client'

const TestRenderer = require('react-test-renderer')

vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
vi.mock('react-i18next', () => {
  const translation = { i18n: { language: 'en', changeLanguage: () => Promise.resolve() } }
  return { useTranslation: () => translation }
})
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) => selector({ isAuthenticated: true }),
}))

const metrics = { currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 50, monthlyCompletionRate: 50, totalCompletions: 1, lastCompletedDate: null }
const emptyPage = { items: [], page: 1, pageSize: 100, totalCount: 0, totalPages: 0 }

describe('mobile query hook render scope', () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let renderer: { unmount: () => void } | undefined

  beforeEach(() => vi.mocked(apiClient).mockReset())

  afterEach(async () => {
    await TestRenderer.act(() => { renderer?.unmount() })
    queryClient.clear()
  })

  it.each([
    { name: 'useProfile', body: createMockProfile(), queryKey: profileKeys.all, useRead: () => useProfile().profile },
    { name: 'useHabits', body: emptyPage, queryKey: habitKeys.lists(), useRead: () => useHabits({}).data },
    { name: 'useHabitMetrics', body: metrics, queryKey: habitKeys.metrics('h-1'), useRead: () => useHabitMetrics('h-1').data },
  ])('does not render a $name consumer for a background refetch with equal data', async ({ body, queryKey, useRead }) => {
    vi.mocked(apiClient).mockImplementation(() => Promise.resolve(structuredClone(body)))
    let renders = 0
    let observed: unknown
    function Consumer() {
      renders += 1
      observed = useRead()
      return null
    }
    await TestRenderer.act(() => {
      renderer = TestRenderer.create(<QueryClientProvider client={queryClient}><Consumer /></QueryClientProvider>)
    })
    await vi.waitFor(() => expect(observed).toBeDefined())
    const settledRenders = renders
    const reads = vi.mocked(apiClient).mock.calls.length

    await TestRenderer.act(async () => {
      await queryClient.refetchQueries({ queryKey })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(vi.mocked(apiClient).mock.calls.length).toBeGreaterThan(reads)
    expect(renders).toBe(settledRenders)
  })
})
