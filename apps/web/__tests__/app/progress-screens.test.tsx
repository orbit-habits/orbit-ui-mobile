import { fireEvent, render, screen } from '@testing-library/react'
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
const api = { items: [createMockHabitScheduleItem()], status: 200, requests: [] as string[], window: 200 }
const BODIES: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile(),
  [API.notifications.list]: () => ({ items: [], unreadCount: 0 }),
  [API.habits.retrospective]: () => api.window === 200 ? ({ period: 'month', metrics: createMockRetrospectiveMetrics(), narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false }) : { error: 'Pro', errorCode: 'PAY_GATE' },
}
let queryClient: QueryClient

beforeEach(() => {
  Object.assign(api, { items: [createMockHabitScheduleItem()], status: 200, requests: [], window: 200 })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost')
    const body = BODIES[url.pathname]
    if (url.pathname === API.habits.retrospective && api.window !== 200) return Promise.resolve(Response.json(body!(), { status: api.window }))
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


describe('Progresso root', () => {
  it.each(['en', 'pt-BR'] as const)('shows the figures of the window and the three places that open from it, in %s', async (locale) => {
    renderIn(locale)
    const messages = catalogs[locale].progressScreen
    expect(await screen.findByText(messages.window.completionRate)).toBeInTheDocument()
    const routes = Object.fromEntries(['streak', 'goals', 'achievements'].map((name) => [name, screen.getByRole('link', { name: new RegExp(`^${messages.sections[name as 'streak']}`) }).getAttribute('href')]))
    expect(routes).toEqual({ streak: '/progress/streak', goals: '/progress/goals', achievements: '/progress/achievements' })
  })

  it('states the error with its retry, and the retry reads the window again', async () => {
    api.window = 500
    renderIn('en')
    const retry = await screen.findByRole('button', { name: en.progressScreen.retry })
    api.window = 200
    fireEvent.click(retry)
    expect(await screen.findByText(en.progressScreen.window.completionRate)).toBeInTheDocument()
  })

  it.each([[403, 'en'], [500, 'pt-BR']] as const)('keeps the habits to avoid with their clean days when the window answers %s, in %s', async (status, locale) => {
    api.window = status
    api.items = [createMockHabitScheduleItem({ id: 'sugar', title: 'Sugar', isBadHabit: true, cleanDays: 10 })]
    renderIn(locale)
    const row = await screen.findByRole('link', { name: locale === 'en' ? /Sugar.*10 days without a slip/ : /Sugar.*10 dias sem deslize/ })
    expect(row).toHaveAttribute('href', '/habits/sugar')
  })

  it('keeps the analytics locked on the free plan, with the route to the plans', async () => {
    api.window = 403
    renderIn('en')
    expect(await screen.findByRole('link', { name: en.progressScreen.window.lockedAction })).toHaveAttribute('href', '/upgrade?from=%2Fprogress')
  })
})
