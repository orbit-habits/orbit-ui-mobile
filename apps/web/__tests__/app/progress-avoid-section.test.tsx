import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { ProgressContent } from '@/app/(app)/progress/_components/progress-content'

vi.mock('next/navigation', () => ({ usePathname: () => '/progress', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

const catalogs = { en, 'pt-BR': ptBR } as const
const sugar = createMockHabitScheduleItem({ id: 'sugar', title: 'Sugar', isBadHabit: true, cleanDays: 10 })
const api = { items: [sugar], status: 200, requests: [] as string[] }
const BODIES: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile(),
  [API.notifications.list]: () => ({ items: [], unreadCount: 0 }),
  [API.habits.retrospective]: () => ({ period: 'month', metrics: createMockRetrospectiveMetrics(), narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false }),
}
let queryClient: QueryClient

beforeEach(() => {
  Object.assign(api, { items: [sugar], status: 200, requests: [] })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost')
    const body = BODIES[url.pathname]
    if (url.pathname !== API.habits.list) return Promise.resolve(body ? Response.json(body()) : Response.json({ error: 'Not stubbed' }, { status: 404 }))
    api.requests.push(url.pathname + url.search)
    return Promise.resolve(api.status === 200
      ? Response.json({ items: api.items, page: 1, pageSize: 200, totalCount: api.items.length, totalPages: 1 })
      : Response.json({ error: 'Server' }, { status: api.status }))
  })
})
afterEach(() => { queryClient.clear(); vi.unstubAllGlobals() })

function renderIn(locale: keyof typeof catalogs) {
  return render(<QueryClientProvider client={queryClient}><NextIntlClientProvider locale={locale} messages={catalogs[locale]} timeZone="UTC"><ProgressContent /></NextIntlClientProvider></QueryClientProvider>)
}

const heading = (locale: keyof typeof catalogs) => screen.findByRole('heading', { level: 2, name: catalogs[locale].progressScreen.sections.avoid })

describe('Progresso root habits to avoid', () => {
  it.each([['en', true, '10 days without a slip'], ['pt-BR', false, '10 dias sem deslize']] as const)('lists each one with its clean days and its route in %s, guided %s', async (locale, guided, value) => {
    if (guided) enableTestFlags('orbit_guided_flows')
    renderIn(locale)
    const section = (await heading(locale)).closest('section')!
    expect((await screen.findByTestId('progress-top-habit')).compareDocumentPosition(section)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(within(section).getByRole('link', { name: `Sugar, ${value}` })).toHaveAttribute('href', '/habits/sugar')
    expect(api.requests).toEqual(['/api/habits?pageSize=200'])
  })

  it('shows no heading with no habit to avoid', async () => {
    api.items = [createMockHabitScheduleItem()]
    renderIn('en')
    await waitFor(() => expect(api.requests).toHaveLength(1))
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect(screen.queryByRole('heading', { name: en.progressScreen.sections.avoid })).toBeNull()
  })

  it('keeps the heading with a retry when the read fails, and the retry reads again', async () => {
    api.status = 500
    renderIn('en')
    const section = (await heading('en')).closest('section')!
    api.status = 200
    fireEvent.click(within(section).getByRole('button', { name: en.progressScreen.retry }))
    expect(await screen.findByRole('link', { name: 'Sugar, 10 days without a slip' })).toBeInTheDocument()
  })
})
