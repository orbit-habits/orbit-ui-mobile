import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { habitKeys } from '@orbit/shared/query'
import { createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { useHabits } from '@/hooks/use-habit-queries'
import { useProfile } from '@/hooks/use-profile'
const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)
vi.mock('next-intl', () => ({ useLocale: () => 'en' }))
vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ syncThemeFromProfile: vi.fn(), detectAndSaveThemeIfNeeded: vi.fn() }) }))
vi.mock('@/stores/auth-store', () => ({
  useHeldAccountId: () => 'account-a',
  useAuthStore: Object.assign((select: (state: { isAuthenticated: boolean }) => unknown) => select({ isAuthenticated: true }), { getState: () => ({ recoverSessionRefreshFailure: vi.fn(), confirmSessionRefreshFailure: vi.fn() }) }),
}))
const filters = { dateFrom: '2026-09-12', dateTo: '2026-09-12' }
const stale = createMockHabitScheduleItem({ id: 'h-1', isCompleted: false })
const respond = (body: unknown) => fetchMock.mockResolvedValue(Response.json(body))
const page = (item: typeof stale) => ({ items: [item], page: 1, pageSize: 50, totalCount: 1, totalPages: 1 })
function mount<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, ...renderHook(hook, { wrapper }) }
}
afterEach(() => fetchMock.mockReset())
describe('a seed from the router cache', () => {
  it('shows the habit list at once on a client navigation, then reads the newer write once', async () => {
    respond(page({ ...stale, isCompleted: true }))
    const { result } = mount(() => useHabits(filters, [stale]))
    expect(result.current.data?.habitsById.get('h-1')?.isCompleted).toBe(false)
    await waitFor(() => expect(result.current.data?.habitsById.get('h-1')?.isCompleted).toBe(true))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('shows the profile at once on a client navigation, then reads the newer write once', async () => {
    const profile = createMockProfile({ hasProAccess: false })
    respond({ ...profile, hasProAccess: true })
    const { result } = mount(() => useProfile({ initialData: profile }))
    expect(result.current.profile?.hasProAccess).toBe(false)
    await waitFor(() => expect(result.current.profile?.hasProAccess).toBe(true))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('reads nothing on the hydration of the document that rendered the seed', async () => {
    const client = new QueryClient()
    const Probe = () => <p>{String(useHabits(filters, [stale]).data?.habitsById.size)}</p>
    const tree = <QueryClientProvider client={client}><Probe /></QueryClientProvider>
    const container = document.createElement('div')
    container.innerHTML = renderToString(tree)
    await act(async () => { hydrateRoot(container, tree) })
    expect(container.textContent).toBe('1')
    expect(client.getQueryState(habitKeys.list(filters))?.isInvalidated).toBe(false)
  })
})
