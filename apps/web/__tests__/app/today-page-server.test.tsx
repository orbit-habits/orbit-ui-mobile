import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { holdAccount, resetAuthStore } from '@/__tests__/support/account-change'
import { TodayProvider } from '@/app/(app)/today-provider'
import { sessionToken } from '@/__tests__/support/session-token'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(path: string) => unknown>(),
  fetch: vi.fn(),
  cookies: {} as Record<string, string>,
}))

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-account-id': 'user-1' }),
  cookies: async () => ({ get: (name: string) => name in mocks.cookies ? { value: mocks.cookies[name] } : undefined }),
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

const { default: TodayPage } = await import('@/app/(app)/(today)/page')
const { TodayPageClient } = await import('@/app/(app)/today-page-client')

const SESSION_SECONDS = 365 * 24 * 60 * 60

const habitsPage = (titles: string[]) => ({
  items: titles.map((title, index) => createMockHabitScheduleItem({ id: `habit-${index}`, title, dueDate: '2026-08-29', scheduledDates: ['2026-08-29'] })),
  page: 1,
  pageSize: 50,
  totalCount: titles.length,
  totalPages: 1,
})

const habitRowTitles = () => [...document.querySelectorAll('[data-habit-id] .k-txt > b')].map((row) => row.textContent)

const apiReads = () => mocks.api.mock.calls.map(([path]) => path)
const apiHabitReads = () => apiReads().filter((path) => path.startsWith(API.habits.list))

async function answerServerRead(url: string): Promise<Response> {
  const { pathname, search } = new URL(url)
  return Response.json(await mocks.api(pathname + search))
}

const initialTodayOf = (page: React.ReactNode) => (page as React.ReactElement<{ initialToday: string }>).props.initialToday

const initialHabitTitlesOf = (page: React.ReactNode) =>
  (page as React.ReactElement<{ initialHabits: { items: { title: string }[] } | null }>).props.initialHabits?.items.map((item) => item.title)

const habitReads = () => mocks.fetch.mock.calls.filter(([url]) => String(url).includes(API.habits.list))
const profileReads = () => mocks.fetch.mock.calls.filter(([url]) => String(url).includes(API.profile.get))

function renderPage(page: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient()}><TodayProvider>{page}</TodayProvider></QueryClientProvider>)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-08-29T12:00:00Z'))
  mocks.api.mockReset()
  mocks.cookies = { auth_token: sessionToken(SESSION_SECONDS) }
  mocks.fetch.mockReset()
  mocks.fetch.mockImplementation((url: string) => URL.canParse(url) ? answerServerRead(url) : new Promise(() => undefined))
  vi.stubGlobal('fetch', mocks.fetch)
  holdAccount('user-1')
})

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  await resetAuthStore()
  vi.unstubAllGlobals()
})

describe('Today server page', () => {
  it('renders the selected day, habits, and account profile while the tab holds the rendering account', async () => {
    mocks.api.mockImplementation((path) =>
      path === API.profile.get ? profileFixture : habitsPage(['Take lithium']))

    renderPage(await TodayPage({ searchParams: Promise.resolve({}) }))

    await waitFor(() => expect(habitRowTitles()).toEqual([expect.stringContaining('Take lithium')]))
    expect(screen.queryByRole('progressbar', { name: 'common.loading' })).not.toBeInTheDocument()
    expect(apiReads()).toEqual([API.profile.get, '/api/habits?dateFrom=2026-08-29&dateTo=2026-08-29&includeOverdue=true&pageSize=200'])
  })

  it('reads the first requested day for the habits preload', async () => {
    mocks.api.mockImplementation((path) => path === API.profile.get ? profileFixture : habitsPage([]))

    const page = await TodayPage({ searchParams: Promise.resolve({ date: ['2026-08-20', '2026-08-21'] }) })

    expect(initialTodayOf(page)).toBe('2026-08-29')
    expect(apiHabitReads()).toEqual(['/api/habits?dateFrom=2026-08-20&dateTo=2026-08-20&pageSize=200'])
  })

  it('renders the profile loading status and no habits when the tab holds another account than the one that rendered the payload', async () => {
    mocks.api.mockImplementation((path) =>
      path === API.profile.get ? profileFixture : habitsPage(['Take lithium']))
    const page = await TodayPage({ searchParams: Promise.resolve({}) })
    await resetAuthStore()
    vi.stubGlobal('fetch', mocks.fetch)
    holdAccount('user-2')

    renderPage(page)

    expect(screen.getByRole('progressbar', { name: 'common.loading' })).toBeInTheDocument()
    expect(habitRowTitles()).toEqual([])
    expect(screen.queryByText('Take lithium', { exact: false })).not.toBeInTheDocument()
  })

  it('preloads the account day while the server is on the next UTC day', async () => {
    vi.setSystemTime(new Date('2026-10-28T01:30:00Z'))
    mocks.api.mockImplementation((path) => path === API.profile.get
      ? { ...profileFixture, timeZone: 'America/Sao_Paulo' }
      : habitsPage([]))

    const page = await TodayPage({ searchParams: Promise.resolve({}) })

    expect(initialTodayOf(page)).toBe('2026-10-27')
    expect(apiHabitReads()).toEqual(['/api/habits?dateFrom=2026-10-27&dateTo=2026-10-27&includeOverdue=true&pageSize=200'])
  })

  it('keeps the habits preload when the profile request fails', async () => {
    mocks.api.mockImplementation((path) => {
      if (path === API.profile.get) throw new Error('Profile unavailable')
      return habitsPage(['Take lithium'])
    })

    const page = await TodayPage({ searchParams: Promise.resolve({}) })
    renderPage(page)

    expect(screen.getByRole('progressbar', { name: 'common.loading' })).toBeInTheDocument()
    expect((page as React.ReactElement<{ initialHabits: { items: unknown[] } | null; initialProfile: unknown }>).props).toMatchObject({
      initialToday: '2026-08-29',
      initialHabits: { items: [expect.objectContaining({ title: 'Take lithium' })] },
      initialProfile: null,
    })
  })

  it('starts the habits read before the profile answers when the browser has the time zone of the account', async () => {
    vi.setSystemTime(new Date('2026-10-28T01:30:00Z'))
    mocks.cookies.orbit_time_zone = 'America/Sao_Paulo'
    let answerProfile!: (profile: unknown) => void
    const profileAnswer = new Promise((resolve) => { answerProfile = resolve })
    mocks.api.mockImplementation((path) => path === API.profile.get ? profileAnswer : habitsPage(['Take lithium']))

    const rendering = TodayPage({ searchParams: Promise.resolve({}) })
    await waitFor(() => expect(apiHabitReads()).toEqual(['/api/habits?dateFrom=2026-10-27&dateTo=2026-10-27&includeOverdue=true&pageSize=200']))
    answerProfile({ ...profileFixture, timeZone: 'America/Sao_Paulo' })
    const page = await rendering

    expect(initialTodayOf(page)).toBe('2026-10-27')
    expect(initialHabitTitlesOf(page)).toEqual(['Take lithium'])
    expect(apiHabitReads()).toHaveLength(1)
  })

  it.each([
    { saved: 'Pacific/Kiritimati', savedDay: '2026-10-28' },
    { saved: 'not a time zone', savedDay: '2026-10-28' },
  ])('shows the habits of the account day after one more read when the saved time zone is $saved', async ({ saved, savedDay }) => {
    vi.setSystemTime(new Date('2026-10-28T01:30:00Z'))
    mocks.cookies.orbit_time_zone = saved
    mocks.api.mockImplementation((path) => {
      if (path === API.profile.get) return { ...profileFixture, timeZone: 'America/Sao_Paulo' }
      return habitsPage([path.includes('dateFrom=2026-10-27') ? 'Habit of the account day' : 'Habit of the saved day'])
    })

    const page = await TodayPage({ searchParams: Promise.resolve({}) })

    expect(initialTodayOf(page)).toBe('2026-10-27')
    expect(initialHabitTitlesOf(page)).toEqual(['Habit of the account day'])
    expect(apiHabitReads()).toEqual([
      `/api/habits?dateFrom=${savedDay}&dateTo=${savedDay}&includeOverdue=true&pageSize=200`,
      '/api/habits?dateFrom=2026-10-27&dateTo=2026-10-27&includeOverdue=true&pageSize=200',
    ])
  })
})

describe('Today client seed', () => {
  const seeded = (seedAccountId: string | null) => (
    <TodayPageClient initialToday="2026-08-29" initialHabits={null} initialProfile={profileFixture} seedAccountId={seedAccountId} />
  )

  it('drops a seed that another account rendered', async () => {
    await resetAuthStore()
    vi.stubGlobal('fetch', mocks.fetch)
    holdAccount('user-2')

    renderPage(seeded('user-1'))

    expect(screen.getByRole('progressbar', { name: 'common.loading' })).toBeInTheDocument()
    expect(habitReads()).toHaveLength(0)
  })

  it('reads the profile once after a client mount that took the seed', async () => {
    renderPage(seeded('user-1'))

    await waitFor(() => expect(habitReads()).not.toHaveLength(0))
    await waitFor(() => expect(profileReads()).toHaveLength(1))
  })
})
