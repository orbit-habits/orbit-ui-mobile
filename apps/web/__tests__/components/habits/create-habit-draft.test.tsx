import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { TodayProvider } from '@/app/(app)/today-provider'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { holdAccount, resetAuthStore } from '@/__tests__/support/account-change'

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined), set: vi.fn() }),
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/habits/new',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}))

let queryClient: QueryClient

beforeEach(() => {
  localStorage.clear()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const page = { items: [], totalCount: 0, totalPages: 1, page: 1, pageSize: 200 }
    if (path === API.habits.list || path === API.goals.list) return Response.json(page)
    if (path === API.tags.list || path === API.checklistTemplates.list) return Response.json([])
    if (path === API.profile.get) return Response.json({ name: 'Ada', timeZone: 'UTC', uses24HourClock: true, weekStartDay: 1, aiMessagesUsed: 0, aiMessagesLimit: 5, hasProAccess: true, language: 'en' })
    return Response.json({ expiresAt: null })
  }))
})

afterEach(async () => {
  cleanup()
  await resetAuthStore()
  await queryClient.cancelQueries()
  queryClient.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
})

function Providers({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <TodayProvider>{children}</TodayProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>
  )
}

describe('creation draft persistence across remount on web', () => {
  it('keeps typed habit text across unmount and remount for the account, and skips the draft when opened with its own content', async () => {
    holdAccount('account-1')

    const firstMount = render(
      <Providers>
        <CreateHabitModal open presentation="screen" onOpenChange={vi.fn()} />
      </Providers>,
    )
    const firstInput = await screen.findByRole('textbox', { name: en.habits.flow.what.label })
    fireEvent.change(firstInput, { target: { value: 'Morning walk' } })
    await waitFor(() => expect(firstInput).toHaveValue('Morning walk'))
    firstMount.unmount()

    const secondMount = render(
      <Providers>
        <CreateHabitModal open presentation="screen" onOpenChange={vi.fn()} />
      </Providers>,
    )
    await screen.findByRole('textbox', { name: en.habits.flow.what.label })
    await waitFor(() => expect(screen.getByRole('textbox', { name: en.habits.flow.what.label })).toHaveValue('Morning walk'))
    secondMount.unmount()

    const withOwnTitle = render(
      <Providers>
        <CreateHabitModal open presentation="screen" initialTitle="From search" onOpenChange={vi.fn()} />
      </Providers>,
    )
    const ownTitleInput = await screen.findByRole('textbox', { name: en.habits.flow.what.label })
    await waitFor(() => expect(ownTitleInput).toHaveValue('From search'))
    withOwnTitle.unmount()
  })

  it('keeps typed goal text across unmount and remount for the account', async () => {
    holdAccount('account-1')

    const firstMount = render(
      <Providers>
        <CreateGoalSheet open onClose={vi.fn()} />
      </Providers>,
    )
    const firstInput = await screen.findByRole('textbox', { name: en.goals.form.title })
    fireEvent.change(firstInput, { target: { value: 'Read 12 books' } })
    await waitFor(() => expect(firstInput).toHaveValue('Read 12 books'))
    firstMount.unmount()

    const secondMount = render(
      <Providers>
        <CreateGoalSheet open onClose={vi.fn()} />
      </Providers>,
    )
    await screen.findByRole('textbox', { name: en.goals.form.title })
    await waitFor(() => expect(screen.getByRole('textbox', { name: en.goals.form.title })).toHaveValue('Read 12 books'))
    secondMount.unmount()
  })
})
