import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import { TodayPageClient } from '@/app/(app)/today-page-client'
import type { TodayInitialHabits } from '@/app/(app)/today-initial-data'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'
import { useUIStore } from '@/stores/ui-store'

const boundary = vi.hoisted(() => ({ seed: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/hooks/use-profile', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-profile')>(),
  useProfile: () => ({ profile: createMockProfile() }),
}))
vi.mock('@/app/(app)/use-today-page', () => ({ useTodayPage: (_today: string, initialHabits: TodayInitialHabits | null) => {
  boundary.seed(initialHabits)
  return { activeView: 'today', isSelectMode: false, showCreateModal: false, listSurfaceOpen: false, showCompleted: true, habitListAllCollapsed: false, search: { view: 'today', text: '', query: '', clear: () => {}, changeText: () => {} }, nav: { today: '2026-09-12', dateStr: '2026-09-12', dateNav: { isTodaySelected: true, nextDisabled: false, rowDate: { weekday: '', date: '12 September' } } }, data: { hasFetched: true, showLoadError: false, isFetching: false, filters: {}, habitsById: new Map(), childrenByParent: new Map() } }
} }))
vi.mock('@/app/(app)/today-page-view', async (importOriginal) => ({ ...await importOriginal<typeof import('@/app/(app)/today-page-view')>(), TodayHabitsPanel: () => null, TodayOverlays: () => null }))
vi.mock('@/components/today/today-astra', () => ({ TodayAstra: () => null }))

it('keeps the server preload fenced after an account change and a Hoje reset', async () => {
  vi.stubGlobal('fetch', vi.fn())
  holdAccount('account-one')
  const initialHabits = { queryKey: habitKeys.list({}), items: [], totalCount: 0 }
  const client = new QueryClient()
  const rendered = render(<TodayPageClient initialToday="2026-09-12" initialHabits={initialHabits} />, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  })
  try {
    expect(boundary.seed).toHaveBeenLastCalledWith(initialHabits)
    await replaceAccountWith('account-two')
    await act(async () => { useUIStore.getState().resetToday() })
    expect(boundary.seed).toHaveBeenLastCalledWith(null)
  } finally {
    rendered.unmount()
    vi.unstubAllGlobals()
  }
})
