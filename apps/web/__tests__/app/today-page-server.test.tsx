import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { holdAccount, resetAuthStore } from '@/__tests__/support/account-change'
import type { TodayInitialHabits } from '@/app/(app)/today-initial-data'

const mocks = vi.hoisted(() => ({ serverAuthFetch: vi.fn(), fetchJson: vi.fn(() => new Promise(() => undefined)) }))

vi.mock('@/lib/server-fetch', () => ({ serverAuthFetch: mocks.serverAuthFetch }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-account-id': 'user-1' }) }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
vi.mock('@/lib/api-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-fetch')>()),
  fetchJson: mocks.fetchJson,
}))
vi.mock('@/app/(app)/use-today-page', () => ({
  useTodayPage: (initialToday: string, initialHabits: TodayInitialHabits | null) => ({
    activeView: 'today',
    isSelectMode: false,
    showCreateModal: false,
    listSurfaceOpen: false,
    data: { filters: {}, habitsById: new Map(), childrenByParent: new Map(), hasFetched: true, showLoadError: false },
    nav: { today: initialToday, dateStr: initialToday },
    seededTitles: initialHabits?.items.map((item) => item.title) ?? [],
  }),
}))
vi.mock('@/app/(app)/today-page-view', () => ({
  TodayHeaderRegion: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  TodayOverlays: () => null,
  TodayHabitsPanel: ({ view }: { view: { nav: { today: string }; seededTitles: string[] } }) => (
    <div data-testid="today-habit-list">{`${view.nav.today}:${view.seededTitles.join(',') || 'none'}`}</div>
  ),
}))
vi.mock('@/components/today/today-astra', () => ({ TodayAstra: () => null }))
vi.mock('@/components/today/setup-checklist-card', () => ({ SetupChecklistCard: () => null }))

const { default: TodayPage } = await import('@/app/(app)/page')
const { TodayPageClient } = await import('@/app/(app)/today-page-client')

const habitsPage = (titles: string[]) => ({
  items: titles.map((title, index) => createMockHabitScheduleItem({ id: `habit-${index}`, title })),
  page: 1,
  pageSize: 50,
  totalCount: titles.length,
  totalPages: 1,
})

function renderPage(page: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>)
}

describe('Today server page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-29T12:00:00Z'))
    mocks.serverAuthFetch.mockReset()
    mocks.fetchJson.mockClear()
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
  })

  afterEach(async () => {
    cleanup()
    vi.useRealTimers()
    await resetAuthStore()
    vi.unstubAllGlobals()
  })

  it('renders the selected day, habits, and account profile while the tab holds the rendering account', async () => {
    mocks.serverAuthFetch.mockImplementation(async (url: string) =>
      url === API.profile.get ? profileFixture : habitsPage(['Take lithium']))

    renderPage(await TodayPage({ searchParams: Promise.resolve({ date: ['2026-08-20', '2026-08-21'] }) }))

    expect(screen.getByTestId('today-habit-list')).toHaveTextContent('2026-08-29:Take lithium')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(mocks.serverAuthFetch).toHaveBeenCalledWith(
      '/api/habits?dateFrom=2026-08-20&dateTo=2026-08-20',
      { cache: 'no-store' },
      expect.anything(),
    )
    expect(mocks.serverAuthFetch).toHaveBeenCalledWith(API.profile.get, { cache: 'no-store' }, expect.anything())
  })

  it('renders the profile loading status and no habits when the tab holds another account than the one that rendered the payload', async () => {
    mocks.serverAuthFetch.mockImplementation(async (url: string) =>
      url === API.profile.get ? profileFixture : habitsPage(['Take lithium']))
    const page = await TodayPage({ searchParams: Promise.resolve({}) })
    await resetAuthStore()
    holdAccount('user-2')

    renderPage(page)

    expect(screen.getByRole('status', { name: 'profile.loading' })).toBeInTheDocument()
    expect(screen.queryByTestId('today-habit-list')).not.toBeInTheDocument()
    expect(screen.queryByText('Take lithium', { exact: false })).not.toBeInTheDocument()
  })

  it('preloads the account day while the server is on the next UTC day', async () => {
    vi.setSystemTime(new Date('2026-10-28T01:30:00Z'))
    mocks.serverAuthFetch.mockImplementation(async (url: string) => url === API.profile.get
      ? { ...profileFixture, timeZone: 'America/Sao_Paulo' }
      : habitsPage([]))

    renderPage(await TodayPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByTestId('today-habit-list')).toHaveTextContent('2026-10-27:none')
    expect(mocks.serverAuthFetch).toHaveBeenCalledWith(
      '/api/habits?dateFrom=2026-10-27&dateTo=2026-10-27&includeOverdue=true',
      { cache: 'no-store' }, expect.anything(),
    )
  })

  it('keeps the habits preload when the profile request fails', async () => {
    mocks.serverAuthFetch.mockImplementation(async (url: string) => {
      if (url === API.profile.get) throw new Error('Profile unavailable')
      return habitsPage(['Take lithium'])
    })

    const page = await TodayPage({ searchParams: Promise.resolve({}) })
    renderPage(page)

    expect(screen.getByRole('status', { name: 'profile.loading' })).toBeInTheDocument()
    expect((page as React.ReactElement<{ initialHabits: { items: unknown[] } | null; initialProfile: unknown }>).props).toMatchObject({
      initialHabits: { items: [expect.objectContaining({ title: 'Take lithium' })] },
      initialProfile: null,
    })
  })
})

describe('Today client seed', () => {
  const seeded = (seedAccountId: string | null) => (
    <TodayPageClient initialToday="2026-08-29" initialHabits={null} initialProfile={profileFixture} seedAccountId={seedAccountId} />
  )
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); mocks.fetchJson.mockClear(); holdAccount('user-1') })
  afterEach(async () => { cleanup(); await resetAuthStore(); vi.unstubAllGlobals() })

  it('drops a seed that another account rendered', async () => {
    await resetAuthStore()
    holdAccount('user-2')
    renderPage(seeded('user-1'))
    expect(screen.getByRole('status', { name: 'profile.loading' })).toBeInTheDocument()
  })

  it('reads the profile once after a client mount that took the seed', async () => {
    renderPage(seeded('user-1'))
    expect(screen.getByTestId('today-habit-list')).toBeInTheDocument()
    await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith(API.profile.get))
    expect(mocks.fetchJson).toHaveBeenCalledTimes(1)
  })
})
