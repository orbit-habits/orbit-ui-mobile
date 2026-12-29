import { measureClampedPersonalText } from '@/__tests__/support/personal-text'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import type { NormalizedHabit, HabitsFilter } from '@orbit/shared/types/habit'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { normalizeHabitQueryData } from '@orbit/shared/utils'
import { CommandMenu } from '@/components/command/command-menu'
import SearchPage from '@/app/(app)/search/page'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'

const mocks = vi.hoisted(() => ({ timeZone: 'UTC', showError: vi.fn(), pending: false, back: vi.fn(), push: vi.fn(), log: vi.fn(), skip: vi.fn((_input: { habitId: string; date: string }) => Promise.resolve()), query: vi.fn(), retry: vi.fn(), wide: false }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, back: mocks.back }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => mocks.wide }))
vi.mock('@/hooks/use-habit-queries', () => ({ useSearchHabits: (filters: HabitsFilter) => mocks.query(filters) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: mocks.timeZone } }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: mocks.showError }) }))
vi.mock('@/hooks/use-habits', () => ({ useLogHabit: () => ({ mutate: mocks.log, isPending: mocks.pending }), useSkipHabit: () => ({ mutateAsync: mocks.skip, isPending: mocks.pending }) }))

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: mocks.log, isPending: mocks.pending }),
  useSkipHabit: () => ({ mutateAsync: mocks.skip, isPending: mocks.pending }) }
})

function result(habits: NormalizedHabit[], pending = false, error = false) {
  return { data: { topLevelHabits: habits, habitsById: new Map(habits.map((habit) => [habit.id, habit])), childrenByParent: new Map(), totalCount: habits.length, totalPages: habits.length === 20 ? 2 : 1, currentPage: 1 }, isPending: pending, isFetching: pending, isSuccess: !pending && !error, isError: error, refetch: mocks.retry }
}

function mount(searchPage = false, locale = 'en', onCreate = vi.fn()) {
  return render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}>{searchPage ? <SearchPage /> : <CommandMenu navItems={[]} onCreateHabit={onCreate} onClose={vi.fn()} />}</NextIntlClientProvider>)
}

function descendantResult(depth: number) {
  const target = { ...createMockHabit({ id: 'child', title: 'Walk to the shop', searchMatches: [{ field: 'title', value: null }] }), children: [] }
  const branch = depth === 1 ? target : {
    ...createMockHabit({ id: 'middle', title: 'Errands', hasSubHabits: true, searchMatches: [{ field: 'child', value: target.title }] }), children: [target],
  }
  const response = createPaginatedSchema(habitScheduleItemSchema).parse({
    items: [{
      ...createMockHabit({ id: 'parent', title: 'House routine', hasSubHabits: true, searchMatches: depth === 1 ? [{ field: 'child', value: target.title }] : null }),
      linkedGoals: [], children: [{ ...createMockHabit({ id: 'sibling', title: 'Wash dishes' }), children: [] }, branch],
    }],
    page: 1, pageSize: 20, totalCount: 1, totalPages: 1,
  })
  return { ...result([]), data: normalizeHabitQueryData(response.items, response) }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.pending = false
  mocks.wide = false
  mocks.timeZone = 'UTC'
  Element.prototype.scrollIntoView = vi.fn()
  mocks.query.mockReturnValue(result([]))
})
afterEach(() => { Reflect.deleteProperty(navigator, 'onLine'); sessionStorage.clear() })

beforeEach(() => measureClampedPersonalText())

const heard = (text: string) => screen.findByText(text, {}, { timeout: 4000 })
const counted = (locale: string, count: number) => (locale === 'en' ? `I found ${count} habit${count === 1 ? '' : 's'}.` : `Achei ${count} hábito${count === 1 ? '' : 's'}.`)
const missed = (query: string) => `Nothing found for “${query}”`

describe('habit search', () => {
  it.each([false, true].flatMap((searchPage) => ['en', 'pt-BR'].map((locale) => ({ searchPage, locale }))))('keeps logged bad tasks findable as slips outside completed results on searchPage=$searchPage in $locale', async ({ searchPage, locale }) => {
    vi.useFakeTimers()
    try {
      const messages = locale === 'en' ? en : ptBR
      mocks.query.mockReturnValue(result([
        createMockHabit({ id: 'slip', title: 'Coders slip', frequencyUnit: null, isBadHabit: true, isCompleted: true, completedOn: '2026-09-30' }),
        createMockHabit({ id: 'logged-slip', title: 'Coders logged slip', frequencyUnit: null, isBadHabit: true, isLoggedInRange: true }),
        createMockHabit({ id: 'done', title: 'Coders done', frequencyUnit: null, isCompleted: true }),
      ]))
      mount(searchPage, locale)
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'coders' } })
      await act(async () => { vi.advanceTimersByTime(301) })
      const section = screen.getByRole('group', { name: messages.charts.bar.completed })
      expect(within(section).getAllByRole('option')).toHaveLength(1)
      expect(within(section).getByRole('option')).toHaveTextContent('Coders done')
      for (const title of ['Coders slip', 'Coders logged slip']) {
        const row = screen.getByRole('option', { name: new RegExp(title) })
        expect(row).toHaveTextContent(messages.habits.statusDot.bad)
        expect(row).not.toHaveTextContent(messages.habits.statusDot.done)
        expect(row.querySelector('[data-habit-check][data-status="done"]')).toBeNull()
        fireEvent.click(row)
      }
      expect(mocks.push).toHaveBeenLastCalledWith('/habits/logged-slip')
    } finally { vi.useRealTimers() }
  })

  it.each([false, true].flatMap((searchPage) => ['en', 'pt-BR'].map((locale) => ({ searchPage, locale }))))('shows completion sections and states on searchPage=$searchPage in $locale', async ({ searchPage, locale }) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-31T01:00:00Z'))
    mocks.timeZone = 'America/Los_Angeles'
    try {
      const messages = locale === 'en' ? en : ptBR
      const response = createPaginatedSchema(habitScheduleItemSchema).parse({
        items: [
          { ...createMockHabit({ id: 'logged', title: 'Read coders', isLoggedInRange: true, instances: [{ date: '2026-10-30', status: 'Completed', logId: 'positive-log' }] }), children: [], linkedGoals: [] },
          { ...createMockHabit({ id: 'skipped', title: 'Skip coders', isSkippedOnDate: true }), children: [], linkedGoals: [] },
          { ...createMockHabit({ id: 'weekly', title: 'Weekly check coders board', dueDate: '2026-11-01', scheduledDates: ['2026-11-01'] }), children: [], linkedGoals: [] },
          { ...createMockHabit({ id: 'profile', title: 'Profile linkedin', frequencyUnit: null, isCompleted: true, completedOn: '2026-09-30', position: 9 }), children: [], linkedGoals: [] },
          { ...createMockHabit({ id: 'unknown', title: 'Older profile', frequencyUnit: null, isCompleted: true, completedOn: null, position: 0 }), children: [], linkedGoals: [] },
        ], page: 1, pageSize: 20, totalCount: 22, totalPages: 2,
      })
      const firstPage = { ...result([]), data: normalizeHabitQueryData(response.items, response, 'response') }
      const lastPage = { ...result([]), data: normalizeHabitQueryData(response.items.slice(-1), { ...response, page: 2 }, 'response') }
      mocks.query.mockImplementation((filters: HabitsFilter) => filters.page === 2 ? lastPage : firstPage)
      mount(searchPage, locale)
      const input = screen.getByRole('combobox')
      fireEvent.change(input, { target: { value: 'coders' } })
      await act(async () => { vi.advanceTimersByTime(301) })
      const options = screen.getAllByRole('option')
      expect(options.map((option) => option.textContent)).toEqual([
        expect.stringContaining('Weekly check coders board'), expect.stringContaining('Read coders'), expect.stringContaining('Skip coders'), expect.stringContaining('Profile linkedin'), expect.stringContaining('Older profile'),
      ])
      const section = screen.getByRole('group', { name: messages.charts.bar.completed })
      expect(within(section).getAllByRole('option')).toEqual(options.slice(3))
      expect(options[3]).toHaveTextContent(locale === 'en' ? 'Done 1 month ago' : 'Feito há 1 mês')
      expect(options[3]!.querySelector('[data-habit-check][data-status="done"]')).not.toBeNull()
      expect(options[2]).toHaveTextContent(messages.habits.statusDot.skip)
      expect(options[1]).toHaveTextContent(locale === 'en' ? 'Done today' : 'Feito hoje')
      expect(options[4]).toHaveTextContent(messages.habits.statusDot.done)
      expect(options[4]).not.toHaveTextContent(/month|mês/)
      for (let index = 0; index < 3; index++) fireEvent.keyDown(input, { key: 'ArrowDown' })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(mocks.push).toHaveBeenLastCalledWith('/habits/profile')
      fireEvent.click(screen.getByRole('button', { name: messages.habits.search.next }))
      const completedOnly = screen.getByRole('group', { name: messages.charts.bar.completed })
      expect(within(completedOnly).getAllByRole('option')).toHaveLength(1)
      fireEvent.click(within(completedOnly).getByRole('option'))
      expect(mocks.push).toHaveBeenLastCalledWith('/habits/unknown')
      expect(screen.getByRole('button', { name: messages.habits.search.previous })).toBeInTheDocument()
    } finally { vi.useRealTimers() }
  })

  it.each([412, 500, 840, 1440].flatMap((width) => ['en', 'pt-BR'].map((locale) => ({ width, locale }))))('shows only habit search at $width in $locale', async ({ width, locale }) => {
    mocks.wide = width >= 1024
    const messages = locale === 'en' ? en : ptBR
    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'walk', title: 'Walk', searchMatches: [{ field: 'title', value: null }] }),
      createMockHabit({ id: 'run', title: 'Run', searchMatches: [{ field: 'description', value: null }] }),
    ]))
    const page = render(<NextIntlClientProvider locale={locale} messages={messages}><SearchPage /></NextIntlClientProvider>)
    const input = screen.getByRole('combobox', { name: messages.habits.search.question })
    expect(input).toHaveAttribute('placeholder', messages.habits.search.title)
    expect(page.container.querySelectorAll('[data-command-group]')).toHaveLength(0)
    expect(page.container.querySelectorAll('kbd')).toHaveLength(0)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText(messages.command.groups.create)).toBeNull()
    expect(screen.queryByText(messages.command.groups.actions)).toBeNull()
    expect(screen.queryByText(messages.command.groups.destinations)).toBeNull()
    expect(screen.queryByText(counted('en', 2))).toBeNull()
    fireEvent.change(input, { target: { value: 'walk' } })
    expect(await heard(counted(locale, 2))).toBeInTheDocument()
    expect(screen.getByRole('option', { name: locale === 'en' ? 'Open Walk in the name' : 'Abrir Walk no nome' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: locale === 'en' ? 'Open Run in the description' : 'Abrir Run na descrição' })).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Walk' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.push).toHaveBeenCalledWith('/habits/walk')
    mocks.query.mockReturnValue(result([]))
    fireEvent.change(input, { target: { value: 'yoga' } })
    expect(await screen.findByText(messages.habits.search.emptyBody)).toBeInTheDocument()
    expect(await heard(locale === 'en' ? missed('yoga') : `Nada encontrado para “yoga”`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: messages.habits.search.create })).toBeInTheDocument()
  })

  it('keeps the focused query and caret when the page crosses the wide breakpoint', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'walk', title: 'Walk', searchMatches: [{ field: 'title', value: null }] })]))
    const page = render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    const compactInput = screen.getByRole<HTMLInputElement>('combobox')
    fireEvent.change(compactInput, { target: { value: 'walk' } })
    compactInput.focus()
    compactInput.setSelectionRange(1, 3, 'backward')
    expect(await heard(counted('en', 1))).toBeInTheDocument()
    mocks.wide = true
    page.rerender(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    const wideInput = screen.getByRole<HTMLInputElement>('combobox', { name: en.habits.search.question })
    expect(wideInput).toHaveValue('walk')
    expect(wideInput).toHaveFocus()
    expect([wideInput.selectionStart, wideInput.selectionEnd]).toEqual([1, 3])
    expect(wideInput.selectionDirection).toBe('backward')
    expect(screen.getByText(counted('en', 1))).toBeInTheDocument()
    wideInput.setSelectionRange(2, 4)
    mocks.wide = false
    page.rerender(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    const restoredCompactInput = screen.getByRole<HTMLInputElement>('combobox')
    expect(restoredCompactInput).toHaveValue('walk')
    expect(restoredCompactInput).toHaveFocus()
    expect([restoredCompactInput.selectionStart, restoredCompactInput.selectionEnd]).toEqual([2, 4])
    expect(screen.getByText(counted('en', 1))).toBeInTheDocument()
  })

  it('does not move focus to search when another control is focused across the breakpoint', () => {
    const page = render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    screen.getByRole('combobox').focus()
    const backButton = screen.getByRole('button', { name: en.common.back })
    backButton.focus()
    mocks.wide = true
    page.rerender(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    expect(backButton).toHaveFocus()
    expect(screen.getByRole('combobox', { name: en.habits.search.question })).not.toHaveFocus()
  })

  it.each([['', true], ['walk', false]] as const)('shows one loading indicator for query "%s"', (query, skeleton) => {
    vi.useFakeTimers()
    try {
      mocks.query.mockReturnValue(result([], true))
      const palette = mount()
      if (query) fireEvent.change(screen.getByRole('combobox'), { target: { value: query } })
      act(() => { vi.advanceTimersByTime(301) })
      expect(palette.container.querySelectorAll('.k-load-part, .k-bone')).toHaveLength(skeleton ? 0 : 6)
      expect(palette.container.querySelectorAll('[data-search-skeleton-row]')).toHaveLength(skeleton ? 0 : 3)
      expect(screen.queryByRole('status')).toBe(skeleton ? null : screen.getByRole('status'))
    } finally { vi.useRealTimers() }
  })

  it.each([false, true])('shows only the result row skeleton for a pending query with wide=%s', (wide) => {
    vi.useFakeTimers()
    try {
      mocks.wide = wide
      mocks.query.mockReturnValue(result([], true))
      const page = render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
      fireEvent.change(screen.getByRole('combobox', { name: en.habits.search.question }), { target: { value: 'walk' } })
      act(() => { vi.advanceTimersByTime(301) })
      const status = screen.getByRole('status', { name: 'Searching' })
      expect(status).toHaveAttribute('aria-busy', 'true')
      expect(status).toHaveTextContent(/^$/)
      const rows = [...status.querySelectorAll('[data-search-skeleton-row]')]
      expect(rows).toHaveLength(3)
      for (const row of rows) {
        expect(row).toHaveClass('k-row')
        expect(row.querySelectorAll('.k-bone')).toHaveLength(2)
      }
      expect(page.container.querySelectorAll('.k-bone')).toHaveLength(6)
      expect(page.container.querySelector('.search-dot, .animate-spin, [role="progressbar"] svg')).toBeNull()
    } finally { vi.useRealTimers() }
  })

  it('keeps create in the palette and explains offline refusal', () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    const onCreate = vi.fn()
    mount(false, 'en', onCreate)
    fireEvent.click(screen.getByRole('option', { name: 'Create habit' }))
    expect(screen.getByText(en.offline.create.reason)).toBeVisible()
    expect(onCreate).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: 'Create habit' })).toBeNull()
  })

  it.each([false, true])('explains offline refusal beside empty results with wide=%s', async (wide) => {
    mocks.wide = wide
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'new habit' } })
    fireEvent.click(await screen.findByRole('button', { name: en.habits.search.create }))
    expect(screen.getByText(en.offline.create.reason)).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Create habit' })).toBeNull()
  })
  it('selects the first habit when palette results load', async () => {
    mocks.query.mockReturnValue(result([], true))
    const view = mount()
    expect(screen.getByRole('option', { name: 'Log a habit' })).toHaveAttribute('data-selected', 'true')
    fireEvent.click(screen.getByRole('option', { name: 'Log a habit' }))
    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'walk', title: 'Walk' }),
      createMockHabit({ id: 'run', title: 'Run' }),
    ]))
    view.rerender(<NextIntlClientProvider locale="en" messages={en}><CommandMenu navItems={[]} onCreateHabit={vi.fn()} onClose={vi.fn()} /></NextIntlClientProvider>)
    await waitFor(() => expect(screen.getByRole('option', { name: /^Walk/ })).toHaveAttribute('data-selected', 'true'))
  })

  it.each([
    { keys: [], label: 'Log a habit', page: en.command.page.log },
    { keys: ['ArrowDown'], label: 'Skip a habit', page: en.command.page.skip },
  ])('retains Down on the focused palette input when pending habits arrive for $label', async ({ keys, label, page }) => {
    mocks.query.mockReturnValue(result([], true))
    const view = mount()
    const input = screen.getByRole('combobox')
    input.focus()
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'true')
    for (const key of keys) fireEvent.keyDown(input, { key, code: key })
    const selected = screen.getByRole('option', { name: label })
    expect(input).toHaveFocus()
    expect(selected).toHaveAttribute('aria-selected', 'true')

    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'walk', title: 'Walk' }),
      createMockHabit({ id: 'run', title: 'Run' }),
      createMockHabit({ id: 'read', title: 'Read' }),
    ]))
    view.rerender(<NextIntlClientProvider locale="en" messages={en}><CommandMenu navItems={[]} onCreateHabit={vi.fn()} onClose={vi.fn()} /></NextIntlClientProvider>)

    await waitFor(() => expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'false'))
    expect(input).toHaveFocus()
    expect(selected).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('option', { name: /^Walk/ })).toBeNull()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText(page)).toBeInTheDocument()
    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.log).not.toHaveBeenCalled()
    expect(mocks.skip).not.toHaveBeenCalled()
    expect(screen.getByRole('option', { name: /^Walk/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('keeps pointer movement separate from keyboard selection when search results load', async () => {
    mocks.query.mockReturnValue(result([], true))
    const view = render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    const input = screen.getByRole('combobox', { name: en.habits.search.question })
    fireEvent.change(input, { target: { value: 'walk' } })
    expect(screen.queryByRole('option')).toBeNull()
    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'walk', title: 'Walk', searchMatches: [{ field: 'title', value: null }] }),
      createMockHabit({ id: 'run', title: 'Run', searchMatches: [{ field: 'description', value: null }] }),
    ]))
    view.rerender(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    const first = await screen.findByRole('option', { name: 'Open Walk in the name' })
    const second = screen.getByRole('option', { name: 'Open Run in the description' })
    await waitFor(() => expect(first).toHaveAttribute('aria-selected', 'true'))
    fireEvent.pointerMove(second)
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(second).toHaveAttribute('aria-selected', 'false')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/walk')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(first).toHaveAttribute('aria-selected', 'false')
    expect(second).toHaveAttribute('aria-selected', 'true')
    fireEvent.pointerMove(first)
    expect(second).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/run')
    fireEvent.click(first)
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/walk')
  })

  it.each([false, true])('releases keyboard hover suppression after the selection paint before pointer entry with prior pointer movement=%s', async (priorPointerMovement) => {
    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'walk', title: 'Walk', searchMatches: [{ field: 'title', value: null }] }),
      createMockHabit({ id: 'run', title: 'Run', searchMatches: [{ field: 'title', value: null }] }),
    ]))
    const view = mount(true)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'walk' } })
    const first = await screen.findByRole('option', { name: 'Open Walk in the name' })
    const second = screen.getByRole('option', { name: 'Open Run in the name' })
    const root = view.container.querySelector('[cmdk-root]')
    await waitFor(() => expect(first).toHaveAttribute('aria-selected', 'true'))
    if (priorPointerMovement) fireEvent.pointerMove(second)
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
    expect(root).toHaveAttribute('data-input-modality', 'pointer')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(first).toHaveAttribute('aria-selected', 'false')
    expect(second).toHaveAttribute('aria-selected', 'true')
    expect(root).toHaveAttribute('data-input-modality', 'keyboard')
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
    expect(root).toHaveAttribute('data-input-modality', 'keyboard')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(second).toHaveAttribute('aria-selected', 'false')
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
    expect(root).toHaveAttribute('data-input-modality', 'keyboard')
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
    expect(root).toHaveAttribute('data-input-modality', 'pointer')
    fireEvent.pointerEnter(second)
    expect(root).toHaveAttribute('data-input-modality', 'pointer')
    expect(first).toHaveAttribute('aria-selected', 'true')
  })

  it('paints a query-driven selection reset immediately after hover suppression expires', async () => {
    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'walk', title: 'Walk', searchMatches: [{ field: 'title', value: null }] }),
      createMockHabit({ id: 'run', title: 'Run', searchMatches: [{ field: 'title', value: null }] }),
    ]))
    const view = mount(true)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'walk' } })
    const first = await screen.findByRole('option', { name: 'Open Walk in the name' })
    const second = screen.getByRole('option', { name: 'Open Run in the name' })
    const root = view.container.querySelector('[cmdk-root]')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(second).toHaveAttribute('aria-selected', 'true')
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
    expect(root).toHaveAttribute('data-input-modality', 'pointer')

    fireEvent.change(input, { target: { value: 'walk ' } })

    expect(input).toHaveValue('walk ')
    expect(screen.getAllByRole('option')).toEqual([first, second])
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'false')
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(second).toHaveAttribute('aria-selected', 'false')
    expect(root).toHaveAttribute('data-input-modality', 'keyboard')
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
    expect(root).toHaveAttribute('data-input-modality', 'pointer')
    fireEvent.pointerEnter(second)
    expect(first).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/walk')
  })

  it('does not offer destinations on the compact search page', async () => {
    render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'Today' } })
    expect(await heard(missed('Today'))).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Today' })).toBeNull()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it('uses the initial in search and palette habit rows', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'walk', title: 'Walk', emoji: null })]))
    const palette = mount()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    const paletteWell = (await screen.findByRole('option', { name: /^Walk/ })).firstElementChild
    expect(paletteWell).toHaveTextContent('W')
    expect(paletteWell?.querySelector('svg')).toBeNull()
    palette.unmount()
    mount(true)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    const option = await screen.findByRole('option', { name: /Open Walk/ })
    expect(option.firstElementChild).toHaveTextContent('W')
    expect(option.querySelectorAll('svg')).toHaveLength(0)
  })

  it.each(['en', 'pt-BR'])('renders the natural-case select copy with lowercase presentation in %s', (locale) => {
    mount(false, locale)
    const select = locale === 'en' ? en.command.hints.select : ptBR.command.hints.select
    expect(select).toBe(locale === 'en' ? 'Choose' : 'Escolher')
    expect(screen.getByText(select)).toBeVisible()
  })

  it('sizes the palette habit glyph slot and emoji as drawn', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'walk', title: 'Walk', emoji: '🚶' })]))
    mount()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    const well = (await screen.findByRole('option', { name: /^Walk/ })).querySelector('[data-slot="press-surface"]')?.firstElementChild
    expect(well).toHaveClass('size-6')
    expect(well?.firstElementChild).toHaveClass('k-mark')
    expect(well).toHaveTextContent('🚶')
  })
  it('lets the shell scroll results while the palette keeps its own list scroller', () => {
    const page = mount(true)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    expect(page.container.querySelector('[cmdk-list]')).not.toHaveClass('overflow-y-auto')
    page.unmount()
    const palette = mount(false)
    expect(palette.container.querySelector('[cmdk-list]')).toHaveClass('overflow-y-auto')
  })
  it('clears the search box when another account replaces the tab', async () => {
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    mocks.query.mockReturnValue(result([createMockHabit({ title: 'Walk', searchMatches: [{ field: 'title', value: null }] })]))
    render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    expect(screen.getByRole('combobox')).toHaveValue('walk')

    await replaceAccountWith('user-2')

    expect(screen.getByRole('combobox')).toHaveValue('')
  })

  it.each([false, true])('clears an offline create refusal when the account changes with wide=%s', async (wide) => {
    mocks.wide = wide
    vi.stubGlobal('fetch', vi.fn())
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    holdAccount('user-1')
    mount(true)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'yoga' } })
    fireEvent.click(await screen.findByRole('button', { name: en.habits.search.create }))
    expect(screen.getByText(en.offline.create.reason)).toBeVisible()

    await replaceAccountWith('user-2')

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'reading' } })
    await heard(missed('reading'))
    expect(screen.queryByText(en.offline.create.reason)).toBeNull()
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it.each(['', 'walk'])('leaves the standalone search page on Escape with query "%s"', async (query) => {
    sessionStorage.setItem('orbit-app-navigation-history', JSON.stringify({ entries: ['/calendar', location.pathname], index: 1 }))
    mocks.query.mockReturnValue(result([createMockHabit({ title: 'Walk', searchMatches: [{ field: 'title', value: null }] })]))
    render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    const input = screen.getByRole('combobox')
    if (query) {
      fireEvent.change(input, { target: { value: query } })
      expect(await heard(counted('en', 1))).toBeInTheDocument()
    }
    expect(screen.queryByText(en.command.hints.close)).toBeNull()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(mocks.back).toHaveBeenCalledTimes(1)
  })

  it('pushes creation from empty search and keeps its query and return path', async () => {
    render(<NextIntlClientProvider locale="en" messages={en}><SearchPage /></NextIntlClientProvider>)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'yoga' } })
    fireEvent.click(await screen.findByRole('button', { name: en.habits.search.create }))
    expect(mocks.push).toHaveBeenCalledWith('/habits/new?title=yoga&from=%2Fsearch')
    expect(mocks.back).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each(['en', 'pt-BR'])('renders all four match fields and opens the parent in %s', async (locale) => {
    const habits = [
      createMockHabit({ id: 'name', title: 'Walk', searchMatches: [{ field: 'title', value: null }] }),
      createMockHabit({ id: 'description', title: 'Park run', searchMatches: [{ field: 'description', value: null }] }),
      createMockHabit({ id: 'tag', title: 'Stretch', searchMatches: [{ field: 'tag', value: 'walking' }] }),
      createMockHabit({ id: 'parent', title: 'House routine', searchMatches: [{ field: 'child', value: 'Walk to the shop' }] }),
    ]
    mocks.query.mockReturnValue(result(habits))
    mount(true, locale)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    expect(await screen.findByText(locale === 'en' ? 'in the name' : 'no nome')).toBeInTheDocument()
    expect(screen.getByText(locale === 'en' ? 'in the description' : 'na descrição')).toBeInTheDocument()
    expect(screen.getByText('“walking”')).toBeInTheDocument()
    expect(screen.getByLabelText('“Walk to the shop”')).toHaveTextContent('“Walk to the shop”')
    expect(await heard(counted(locale, 4))).toBeInTheDocument()
    const expectedNames = locale === 'en'
      ? ['Open Walk in the name', 'Open Park run in the description', 'Open Stretch in the tag “walking”', 'Open House routine inside “Walk to the shop”']
      : ['Abrir Walk no nome', 'Abrir Park run na descrição', 'Abrir Stretch na tag “walking”', 'Abrir House routine dentro de “Walk to the shop”']
    screen.getAllByRole('option').forEach((option, index) => expect(option).toHaveAccessibleName(expectedNames[index]))
    fireEvent.click(screen.getByRole('option', { name: expectedNames[3] }))
    expect(mocks.push).toHaveBeenCalledWith('/habits/parent')
    expect(mocks.query).toHaveBeenCalledWith({ search: 'walk', page: 1, pageSize: 20 })
  })

  it('renders one result with the singular count', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ title: 'Walk', searchMatches: [{ field: 'title', value: null }] })]))
    mount(true)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    expect(await heard(counted('en', 1))).toBeInTheDocument()
  })

  it('names an empty query and passes its name to the create action', async () => {
    const create = vi.fn()
    mount(true, 'en', create)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'yoga' } })
    const button = await screen.findByRole('button', { name: 'Create habit' })
    expect(await heard(missed('yoga'))).toBeInTheDocument()
    expect(screen.getByText('No habit with that name, that description or that tag.')).toBeInTheDocument()
    fireEvent.click(button)
    expect(mocks.push).toHaveBeenCalledWith('/habits/new?title=yoga&from=%2Fsearch')
    expect(create).not.toHaveBeenCalled()
  })

  it('keeps typing usable and withholds loading feedback for 300ms', async () => {
    mocks.query.mockReturnValue(result([], true))
    mount()
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    expect(await screen.findByRole('status')).toHaveAccessibleName('Searching')
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('combobox')).toHaveValue('walk')
    expect(screen.queryByText('Nothing by that name.')).toBeNull()
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'true')
  })

  it('distinguishes a total no match from absent command groups', async () => {
    mount()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz' } })
    expect(await screen.findByText('Nothing by that name.')).toBeInTheDocument()
    expect(screen.queryByText('Create')).toBeNull()
    expect(screen.queryByText('Actions')).toBeNull()
  })

  it('leaves a rejected log to the mutation error toast and lets the person retry', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title: 'Walk' })]))
    mocks.log.mockImplementation((_input, options: { onError?: (error: Error) => void }) => options.onError?.(new Error('Rejected')))
    mount()
    fireEvent.click(screen.getByRole('option', { name: 'Log a habit' }))
    fireEvent.click(screen.getByRole('option', { name: /^Walk/ }))
    expect(mocks.log).toHaveBeenCalledWith({ habitId: 'habit', intent: 'log' }, { onSuccess: expect.any(Function) })
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(screen.getByRole('option', { name: /^Walk/ })).not.toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('option', { name: /^Walk/ }))
    expect(mocks.log).toHaveBeenCalledTimes(2)
  })

  it('leaves the reason of a rejected skip to the skip hook and lets the person retry', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title: 'Walk' })]))
    mocks.skip.mockImplementation(() => Promise.reject(new Error('Rejected')))
    mount()
    fireEvent.click(screen.getByRole('option', { name: 'Skip a habit' }))
    fireEvent.click(screen.getByRole('option', { name: /^Walk/ }))
    expect(mocks.skip).toHaveBeenCalledOnce()
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(screen.queryByText('Create habit')).toBeNull()
    expect(screen.getByRole('option', { name: /^Walk/ })).not.toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('option', { name: /^Walk/ }))
    expect(mocks.skip).toHaveBeenCalledTimes(2)
  })

  it('opens a full habit title from the palette without a separate disclosure button', async () => {
    const title = 'Walk ' + 'unbrokentoken'.repeat(8) + ' every morning'
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title })]))
    mount()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    expect(screen.queryByRole('button', { name: title })).toBeNull()
    fireEvent.click(await screen.findByRole('option', { name: new RegExp('^' + title) }))
    expect(mocks.push).toHaveBeenCalledWith('/habits/habit')
    expect(mocks.log).not.toHaveBeenCalled()
    expect(mocks.skip).not.toHaveBeenCalled()
  })

  it.each(['log', 'skip'] as const)('discloses a full title by keyboard on the %s page without mutating', async (page) => {
    const title = 'Walk ' + 'unbrokentoken'.repeat(12) + ' every morning'
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title, isOverdue: true, searchMatches: [{ field: 'title', value: null }] })]))
    mount()
    fireEvent.click(screen.getByRole('option', { name: page === 'log' ? 'Log a habit' : 'Skip a habit' }))
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveFocus())
    const disclosure = screen.getByRole('button', { name: en.common.showFullText.replace('{name}', title) })
    disclosure.focus()
    expect(disclosure).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitForLazyContent()
    expect(mocks[page]).not.toHaveBeenCalled()
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
    expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    expect(mocks.log).not.toHaveBeenCalled()
    expect(mocks.skip).not.toHaveBeenCalled()
  })

  it.each(['log', 'skip'] as const)('selects a habit only after opening the %s page', async (page) => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title: 'Walk', isOverdue: true, searchMatches: [{ field: 'title', value: null }] })]))
    mount()
    fireEvent.click(screen.getByRole('option', { name: page === 'log' ? 'Log a habit' : 'Skip a habit' }))
    expect(mocks[page]).not.toHaveBeenCalled()
    expect(screen.queryByText('Create habit')).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: /^Walk/ }))
    if (page === 'skip') expect(mocks.skip).toHaveBeenCalledWith({ habitId: 'habit', date: expect.any(String) })
    else expect(mocks.log).toHaveBeenCalledWith({ habitId: 'habit', intent: 'log' }, expect.objectContaining({ onSuccess: expect.any(Function) }))
    mocks.pending = true
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    const pendingOption = await screen.findByRole('option', { name: /^Walk/ })
    expect(pendingOption).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(pendingOption)
    expect(mocks[page]).toHaveBeenCalledTimes(1)
  })

  it.each([{ page: 'log', depth: 1 }, { page: 'skip', depth: 1 }, { page: 'log', depth: 2 }, { page: 'skip', depth: 2 }] as const)('targets the descendant on the $page page at depth $depth', async ({ page, depth }) => {
    mocks.query.mockReturnValue(descendantResult(depth))
    mount()
    fireEvent.click(screen.getByRole('option', { name: page === 'log' ? 'Log a habit' : 'Skip a habit' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    await waitFor(() => expect(mocks.query).toHaveBeenLastCalledWith({ search: 'walk', page: 1, pageSize: 20 }))
    await waitFor(() => expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'false'))
    fireEvent.click(screen.getAllByRole('option')[0]!)
    if (page === 'skip') expect(mocks.skip).toHaveBeenCalledWith({ habitId: 'child', date: expect.any(String) })
    else expect(mocks.log).toHaveBeenCalledWith({ habitId: 'child', intent: 'log' }, expect.objectContaining({ onSuccess: expect.any(Function) }))
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option')).toHaveTextContent('Walk to the shop')
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it('keeps server matches selectable without moving input focus', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'stretch', title: 'Stretch', searchMatches: [{ field: 'tag', value: 'walking' }] }), createMockHabit({ id: 'walk', title: 'Walk', searchMatches: [{ field: 'title', value: null }] })]))
    mount(true)
    const input = screen.getByRole('combobox')
    input.focus()
    fireEvent.change(input, { target: { value: 'walking' } })
    expect(await screen.findByText('“walking”')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('Open Stretch in the tag “walking”'))
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    await waitFor(() => expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('Open Walk in the name'))
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    await waitFor(() => expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('Open Stretch in the tag “walking”'))
    expect(input).toHaveFocus()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.push).toHaveBeenCalledWith('/habits/stretch')
  })

  it.each([false, true])('pages search results and resets for a different query with wide=%s', async (wide) => {
    mocks.wide = wide
    mocks.query.mockReturnValue(result(Array.from({ length: 20 }, (_, index) => createMockHabit({ id: String(index), title: `Walk ${index}`, searchMatches: [{ field: 'title', value: null }] }))))
    mount(true)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    await screen.findByRole('option', { name: 'Open Walk 0 in the name' })
    const next = screen.getByRole('button', { name: 'Next' })
    await waitFor(() => expect(next).toBeEnabled())
    fireEvent.click(next)
    expect(mocks.query).toHaveBeenLastCalledWith({ search: 'walk', page: 2, pageSize: 20 })
    expect(screen.getByRole('button', { name: 'Previous' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'run' } })
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    expect(screen.getByRole('option', { name: 'Open Walk 0 in the name' })).toBeInTheDocument()
    await waitFor(() => expect(mocks.query).toHaveBeenLastCalledWith({ search: 'run', page: 1, pageSize: 20 }))
    expect(screen.queryByRole('button', { name: 'Previous' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  it('does not offer another page when the last page contains twenty results', () => {
    const response = result(Array.from({ length: 20 }, (_, index) => createMockHabit({ id: String(index) })))
    response.data.totalPages = 1
    mocks.query.mockReturnValue(response)
    mount()
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
  })

  it.each([false, true])('draws the create action of an empty search as the one primary pill with wide=%s', async (wide) => {
    mocks.wide = wide
    mount(true)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'yoga' } })
    expect(await screen.findByRole('button', { name: 'Create habit' })).toHaveAttribute('data-variant', 'primary')
  })

  it.each([false, true])('offers retry on the search page while preserving the query with wide=%s', async (wide) => {
    mocks.wide = wide
    mocks.query.mockReturnValue(result([], false, true))
    mount(true)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'walk' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(mocks.retry).toHaveBeenCalled()
    expect(screen.getByRole('combobox')).toHaveValue('walk')
  })
})
