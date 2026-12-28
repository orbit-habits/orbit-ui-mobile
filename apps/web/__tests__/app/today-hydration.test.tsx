import React from 'react'
import { act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { TodayPageClient } from '@/app/(app)/today-page-client'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}))
vi.mock('@/hooks/use-color-scheme', () => ({
  useColorScheme: () => ({ syncThemeFromProfile: vi.fn(), detectAndSaveThemeIfNeeded: vi.fn() }),
}))
vi.mock('@/hooks/use-session-reset', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-session-reset')>(),
  useAccountGeneration: () => 0,
}))
vi.mock('@/stores/auth-store', () => ({
  useHeldAccountId: () => 'account-a',
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) => selector({ isAuthenticated: true }),
}))
vi.mock('@/app/(app)/use-today-page', () => ({
  useTodayPage: () => ({
    activeView: 'today',
    nav: { dateStr: '2026-09-28', today: '2026-09-28', dateNav: { isTodaySelected: true, nextDisabled: false, rowDate: { weekday: '', date: '28 September' } } },
    isSelectMode: false,
    search: { view: 'today', text: '', query: '', clear: () => {}, changeText: () => {} },
    showCreateModal: false,
    listSurfaceOpen: false,
    data: { isFetching: false, showLoadError: false, hasFetched: false, filters: {}, habitsById: new Map(), childrenByParent: new Map() },
  }),
}))
vi.mock('@/app/(app)/today-page-view', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/app/(app)/today-page-view')>(),
  TodayHabitsPanel: () => null,
  TodayOverlays: () => null,
}))
vi.mock('@/components/today/today-ai', () => ({ TodayAi: () => null }))
function Tree({ client }: { client: QueryClient }) {
  return <QueryClientProvider client={client}>
    <TodayPageClient initialToday="2026-09-28" initialHabits={null} initialProfile={null} />
  </QueryClientProvider>
}

describe('Today hydration', () => {
  it('keeps the loading tree until mount when the client already has a profile', async () => {
    const serverClient = new QueryClient()
    const html = renderToString(<Tree client={serverClient} />)
    expect(html).toContain('data-screen="loading"')
    const container = document.createElement('div')
    container.innerHTML = html
    document.body.append(container)

    const client = new QueryClient()
    client.setQueryData(profileKeys.detail(), createMockProfile())
    const recoverableError = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, <Tree client={client} />, { onRecoverableError: recoverableError })
    })
    expect(recoverableError).not.toHaveBeenCalled()
    expect(container.querySelector('[data-screen="loading"]')).not.toBeNull()
    await act(async () => root?.unmount())
    container.remove()
    client.clear()
    serverClient.clear()
  })
})
