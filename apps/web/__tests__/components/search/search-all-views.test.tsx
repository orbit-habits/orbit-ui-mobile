import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import SearchPage from '@/app/(app)/search/page'
import { measureClampedPersonalText } from '@/__tests__/support/personal-text'

const boundary = vi.hoisted(() => ({ fetch: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: boundary.push, back: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))
vi.mock('@/lib/api-fetch', () => ({ fetchJson: (...args: unknown[]) => boundary.fetch(...args) }))

const item = (habit: ReturnType<typeof createMockHabit>) => ({ ...habit, children: [], linkedGoals: [] })

function answer(search: string) {
  const items = [
    item(createMockHabit({ id: 'today', title: `${search} today`, dueDate: '2026-09-04', searchMatches: [{ field: 'title', value: null }] })),
    item(createMockHabit({ id: 'later', title: 'Water the garden', dueDate: '2026-12-01', searchMatches: [{ field: 'description', value: null }] })),
    item(createMockHabit({ id: 'loose', title: 'Stretch', frequencyUnit: null, isGeneral: true, searchMatches: [{ field: 'tag', value: search }] })),
    { ...item(createMockHabit({ id: 'parent', title: 'House routine', hasSubHabits: true, searchMatches: [{ field: 'child', value: `${search} the shop` }] })),
      children: [item(createMockHabit({ id: 'kid', title: `${search} the shop`, parentId: 'parent', searchMatches: [{ field: 'title', value: null }] }))] },
  ]
  return createPaginatedSchema(habitScheduleItemSchema).parse({ items, page: 1, pageSize: 20, totalCount: items.length, totalPages: 1 })
}

beforeEach(() => {
  window.history.replaceState(null, '')
  vi.clearAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  boundary.fetch.mockImplementation((url: string) => Promise.resolve(answer(new URL(url, 'https://fixture.invalid').searchParams.get('search') ?? '')))
})
afterEach(() => { vi.useRealTimers() })

describe('the search page finds what the lists of Today found', () => {
  it('asks the API for the habits of every view and shows where each word matched: name, description, tag and sub-habit', async () => {
    measureClampedPersonalText()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    render(<QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider></QueryClientProvider>)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'shop' } })
    expect(await screen.findByRole('option', { name: 'Open shop today in the name' }, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Open shop today in the name' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Open Water the garden in the description' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Open Stretch in the tag “shop”' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Open shop the shop Part of House routine in the name' })).toBeInTheDocument()
    const searched = boundary.fetch.mock.calls.map(([url]) => new URL(String(url), 'https://fixture.invalid').searchParams).filter((parameters) => parameters.get('search') === 'shop')
    expect(searched.length).toBeGreaterThan(0)
    for (const parameters of searched) {
      for (const scope of ['dateFrom', 'dateTo', 'isGeneral', 'includeGeneral', 'includeOverdue', 'frequencyUnit']) expect(parameters.has(scope), `no ${scope} narrows the search`).toBe(false)
    }
    fireEvent.click(screen.getByRole('option', { name: 'Open Stretch in the tag “shop”' }))
    expect(boundary.push).toHaveBeenCalledWith('/habits/loose')
    fireEvent.click(screen.getByRole('option', { name: 'Open shop the shop Part of House routine in the name' }))
    expect(boundary.push).toHaveBeenLastCalledWith('/habits/kid')
    client.clear()
  })

  it('shows the typed words and their results again when the person comes back from a habit', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    const page = <QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider></QueryClientProvider>
    const first = render(page)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'shop' } })
    await screen.findByRole('option', { name: 'Open shop today in the name' }, { timeout: 4000 })
    first.unmount()
    render(page)
    expect(screen.getByRole('combobox')).toHaveValue('shop')
    expect(await screen.findByRole('option', { name: 'Open shop today in the name' })).toBeInTheDocument()
    expect(window.location.search).toBe('')
    client.clear()
  })
})
