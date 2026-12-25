import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import type { HabitsFilter, NormalizedHabit } from '@orbit/shared/types/habit'
import SearchPage from '@/app/(app)/search/page'
import { measureClampedPersonalText } from '@/__tests__/support/personal-text'

const mocks = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn(), query: vi.fn(), retry: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, back: mocks.back, replace: mocks.replace }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => false }))
vi.mock('@/hooks/use-habit-queries', () => ({ useSearchHabits: (filters: HabitsFilter) => mocks.query(filters) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))

function result(habits: NormalizedHabit[], { pending = false, error = false, totalPages = 1 } = {}) {
  return {
    data: { topLevelHabits: habits, habitsById: new Map(habits.map((habit) => [habit.id, habit])), childrenByParent: new Map(), totalCount: habits.length, totalPages, currentPage: 1 },
    isPending: pending, isFetching: pending, isSuccess: !pending && !error, isError: error, refetch: mocks.retry,
  }
}

const habit = (id: string, title: string) => createMockHabit({ id, title, searchMatches: [{ field: 'title', value: null }] })

function mount(locale: 'en' | 'pt-BR' = 'en') {
  const messages = locale === 'en' ? en : ptBR
  const view = render(<NextIntlClientProvider locale={locale} messages={messages}><SearchPage /></NextIntlClientProvider>)
  return { ...view, messages, field: () => screen.getByRole('combobox') }
}

const type = (value: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value } })
const line = (locale: string, count: number) => (locale === 'en' ? `I found ${count} habit${count === 1 ? '' : 's'}.` : `Achei ${count} hábito${count === 1 ? '' : 's'}.`)

beforeEach(() => {
  window.history.replaceState(null, '')
  vi.clearAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  mocks.query.mockReturnValue(result([]))
  measureClampedPersonalText()
})
afterEach(() => { Reflect.deleteProperty(navigator, 'onLine'); vi.useRealTimers() })

describe('the search page', () => {
  it.each(['en', 'pt-BR'] as const)('names the page and the field in %s, and draws no list before a query', (locale) => {
    const { messages, field, container } = mount(locale)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(messages.habits.search.title)
    expect(field()).toHaveAccessibleName(messages.habits.search.question)
    expect(field()).toHaveAttribute('placeholder', messages.habits.search.title)
    expect(container.querySelector('[data-scene="sky"]')).not.toBeNull()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each(['en', 'pt-BR'] as const)('says the count in the one polite status line after a pause in %s, and draws no count', async (locale) => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk'), habit('run', 'Run')]))
    vi.useFakeTimers()
    const { container } = mount(locale)
    type('a')
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    const status = container.querySelector('p[role="status"]')!
    expect(status).toHaveTextContent('')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(status).toHaveTextContent(line(locale, 2))
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })

  it('keeps the field mounted with its focus and text while the results change', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    const { field } = mount()
    const before = field()
    before.focus()
    type('w')
    await screen.findByRole('option', { name: 'Open Walk in the name' })
    expect(field()).toBe(before)
    expect(document.activeElement).toBe(before)
    expect(before).toHaveValue('w')
  })

  it.each(['en', 'pt-BR'] as const)('names a miss in the status line in %s and keeps the create action', async (locale) => {
    const { messages } = mount(locale)
    type('yoga')
    const create = await screen.findByRole('button', { name: messages.habits.search.create })
    expect(screen.getByText(messages.habits.search.emptyBody)).toBeInTheDocument()
    expect(await screen.findByText(locale === 'en' ? 'Nothing found for “yoga”' : 'Nada encontrado para “yoga”', {}, { timeout: 4000 })).toBeInTheDocument()
    fireEvent.click(create)
    expect(mocks.push).toHaveBeenCalledWith('/habits/new?title=yoga&from=%2Fsearch')
  })

  it('refuses create while offline and says why', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    mount()
    type('new habit')
    fireEvent.click(await screen.findByRole('button', { name: en.habits.search.create }))
    expect(screen.getByText(en.offline.create.reason)).toBeVisible()
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it('shows the load error with a retry that runs the search again', async () => {
    mocks.query.mockReturnValue(result([], { error: true }))
    mount()
    type('walk')
    expect(await screen.findByRole('alert')).toHaveTextContent(en.habits.search.loadError)
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    expect(mocks.retry).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('combobox')).toHaveValue('walk')
  })

  it('holds the place of the results with three rows of the same shape while the search runs', async () => {
    mocks.query.mockReturnValue(result([], { pending: true }))
    const { field } = mount()
    expect(screen.queryByRole('status', { name: 'Searching' })).toBeNull()
    type('walk')
    const status = await screen.findByRole('status', { name: 'Searching' })
    expect(status).toHaveAttribute('aria-busy', 'true')
    expect(status.querySelectorAll('[data-search-skeleton-row]')).toHaveLength(3)
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'true')
    expect(field()).toHaveValue('walk')
  })

  it('opens the habit on a row press and on Enter, with the first row selected by default', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk'), habit('run', 'Run')]))
    const { field } = mount()
    type('a')
    const first = await screen.findByRole('option', { name: 'Open Walk in the name' })
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(within(first).getByText('in the name')).toBeInTheDocument()
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/walk')
    fireEvent.click(screen.getByRole('option', { name: 'Open Run in the name' }))
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/run')
  })

  it('keeps the pointer from moving the keyboard selection', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk'), habit('run', 'Run')]))
    const { field } = mount()
    type('a')
    const first = await screen.findByRole('option', { name: 'Open Walk in the name' })
    const second = screen.getByRole('option', { name: 'Open Run in the name' })
    fireEvent.pointerMove(second)
    expect(first).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(second).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/run')
  })

  it('pages the results with the previous and the next control', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')], { totalPages: 2 }))
    mount()
    type('walk')
    await screen.findByRole('option', { name: 'Open Walk in the name' })
    expect(screen.queryByRole('button', { name: en.habits.search.previous })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.habits.search.next }))
    expect(mocks.query).toHaveBeenLastCalledWith({ search: 'walk', page: 2, pageSize: 20 })
    expect(screen.queryByRole('button', { name: en.habits.search.next })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.habits.search.previous }))
    expect(mocks.query).toHaveBeenLastCalledWith({ search: 'walk', page: 1, pageSize: 20 })
  })

  it('clears the query from the top line and goes back through the same line', () => {
    const { field } = mount()
    expect(screen.queryByRole('button', { name: en.common.clear })).toBeNull()
    type('walk')
    fireEvent.click(screen.getByRole('button', { name: en.common.clear }))
    expect(field()).toHaveValue('')
    sessionStorage.setItem('orbit-app-navigation-history', JSON.stringify({ entries: ['/calendar', location.pathname], index: 1 }))
    fireEvent.click(screen.getByRole('button', { name: en.common.back }))
    expect(mocks.back).toHaveBeenCalledTimes(1)
  })

  it('goes to Hoje, and never out of Orbit, when the search was the first page', () => {
    sessionStorage.removeItem('orbit-app-navigation-history')
    mocks.back.mockClear()
    mount()
    fireEvent.click(screen.getByRole('button', { name: en.common.back }))
    expect(mocks.back).not.toHaveBeenCalled()
    expect(mocks.replace).toHaveBeenCalledWith('/')
  })
})
