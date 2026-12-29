import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { Profile } from '@orbit/shared/types/profile'
import ProfilePage from '@/app/(app)/profile/(overview)/page'
import CalendarPage from '@/app/(app)/calendar/page'
import { RenderedAccountSeed } from '@/app/(app)/rendered-account-seed'
import { getQueryClient } from '@/lib/query-client'
import { SessionCookieProvider } from '@/lib/session-cookie-provider'
import { respondWithAccount, retireHeldAccount } from '@/__tests__/support/account-change'
import { useAuthStore } from '@/stores/auth-store'

const fetchJson = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api-fetch', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/api-fetch')>(),
  fetchJson,
}))
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => '/calendar',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/hooks/use-color-scheme', () => ({
  useColorScheme: () => ({ syncThemeFromProfile: vi.fn(), detectAndSaveThemeIfNeeded: vi.fn() }),
}))
vi.mock('@/hooks/use-is-client', () => ({ useIsClient: () => true }))
const monthWithHabit = vi.hoisted(() => new Map([['2026-08-28', [{ status: 'completed' }]]]))
vi.mock('@/hooks/use-calendar-data', () => ({
  useCalendarData: () => ({ dayMap: monthWithHabit, isLoading: false, isFetching: false, error: null, refresh: vi.fn() }),
  useCalendarRange: () => ({ dayMap: monthWithHabit, isLoading: false, isFetching: false, error: null, refresh: vi.fn() }),
}))
vi.mock('@/hooks/use-calendar-events', () => ({
  useCalendarEvents: () => ({ data: undefined, isPending: false, error: null, refetch: vi.fn() }),
}))
vi.mock('@/hooks/use-calendar-auto-sync', () => ({
  useCalendarAutoSyncState: () => ({ data: undefined }),
  useSetCalendarAutoSync: () => ({ mutateAsync: vi.fn() }),
  useRunCalendarSyncNow: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock('@/components/calendar-sync/calendar-import-content', () => ({ CalendarImportContent: () => null }))
vi.mock('@/hooks/use-habits', () => ({ useLogHabit: () => ({ mutateAsync: vi.fn() }) }))

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutateAsync: vi.fn() }) }
})
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: vi.fn() }) }))
vi.mock('@/hooks/use-date-format', () => ({ useDateFormat: () => ({ displayWeekdayDate: vi.fn() }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => false }))
vi.mock('@/app/(app)/today-provider', () => ({ useToday: () => '2026-08-29' }))
vi.mock('@/components/ui/sheet', () => ({ Sheet: () => null }))
vi.mock('@/components/calendar/calendar-grid', () => ({
  CalendarGrid: () => <div data-testid="calendar-grid">calendar.ready</div>,
}))
vi.mock('@/app/(app)/calendar/_components/calendar-shell', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/app/(app)/calendar/_components/calendar-shell')>(),
  CalendarLegend: () => null,
}))
vi.mock('@/components/calendar/calendar-stats', () => ({ CalendarStats: () => null }))
vi.mock('@/components/calendar/calendar-day-detail', () => ({ CalendarDayDetail: () => null }))
vi.mock('@/components/calendar/calendar-week-view', () => ({ CalendarWeekView: () => null }))
vi.mock('@/components/calendar/calendar-range-view', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/components/calendar/calendar-range-view')>(),
  CalendarRangeView: () => null,
}))
vi.mock('@/components/calendar/calendar-agenda-view', () => ({ CalendarAgendaView: () => null }))
vi.mock('@/components/calendar/calendar-load-error', () => ({ CalendarLoadError: () => null }))
vi.mock('@/components/calendar/show-recurring-toggle', () => ({ ShowRecurringToggle: () => null }))
vi.mock('@/components/ui/segmented-control', () => ({ SegmentedControl: () => null }))
vi.mock('@/components/ui/pill-button', () => ({ PillButton: () => null }))
vi.mock('@/components/ui/skeleton', () => ({ Skeleton: () => null }))

function renderPage(page: React.ReactNode) {
  return render(
    <QueryClientProvider client={getQueryClient()}>
      <SessionCookieProvider hasSessionCookie>
        <RenderedAccountSeed accountId="user-1">{page}</RenderedAccountSeed>
      </SessionCookieProvider>
    </QueryClientProvider>,
  )
}

async function holdProfileRequest() {
  await retireHeldAccount()
  getQueryClient().clear()
  let answer!: (profile: Profile) => void
  const pending = new Promise<Profile>((resolve) => { answer = resolve })
  fetchJson.mockReturnValue(pending)
  return answer
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
  fetchJson.mockReset()
})
afterEach(() => {
  getQueryClient().clear()
  vi.unstubAllGlobals()
})

describe('pages with a profile request held across the first account check', () => {
  it('lets ProfilePage leave loading when its request answers', async () => {
    const answer = await holdProfileRequest()
    renderPage(<ProfilePage />)
    expect(fetchJson.mock.calls.filter(([url]) => url === API.profile.get)).toHaveLength(1)
    expect(screen.getByRole('progressbar', { name: 'profile.loading' })).toBeInTheDocument()

    respondWithAccount('user-1')
    await act(async () => { await useAuthStore.getState().checkSession() })
    await waitFor(() => expect(fetchJson).toHaveBeenCalledWith(API.profile.get))
    const profile = createMockProfile()
    await act(async () => answer(profile))

    await waitFor(() => expect(screen.queryByRole('progressbar', { name: 'profile.loading' })).toBeNull())
    expect(document.body).toHaveTextContent(profile.name)
  })

  it('lets CalendarPage leave its profile grid skeleton when the request answers', async () => {
    const answer = await holdProfileRequest()
    renderPage(<CalendarPage />)
    await waitFor(() => expect(fetchJson).toHaveBeenCalled())
    const skeleton = screen.getByRole('progressbar', { name: 'calendar.loading' })
    expect(skeleton).toHaveAttribute('aria-busy', 'true')
    expect(skeleton.closest('[data-page-skeleton]')).toHaveAttribute('data-page-skeleton', 'month')
    expect(screen.queryByTestId('calendar-grid')).toBeNull()

    respondWithAccount('user-1')
    await act(async () => { await useAuthStore.getState().checkSession() })
    await act(async () => answer(createMockProfile()))

    await waitFor(() => expect(screen.getByTestId('calendar-grid')).toHaveTextContent('calendar.ready'))
    expect(screen.queryByRole('progressbar', { name: 'calendar.loading' })).toBeNull()
  })
})
