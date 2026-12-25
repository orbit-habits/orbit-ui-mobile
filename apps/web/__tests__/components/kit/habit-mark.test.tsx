import { NextIntlClientProvider } from 'next-intl'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { Command } from 'cmdk'
import { describe, expect, it, vi } from 'vitest'
import type { DialHabit } from '@orbit/shared/contracts/kit'
import en from '@orbit/shared/i18n/en.json'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { buildSearchSections } from '@orbit/shared/utils'
import { HabitRow } from '@/components/habits/habit-row'
import { DayDial } from '@/components/kit/day-dial'
import { HabitMark } from '@/components/kit/habit-mark'
import { SearchResults } from '@/components/search/search-results'

const markOf = (place: ParentNode | null) => place?.querySelector('.k-mark') ?? null
const moonOf = (id: string) => document.querySelector(`.k-moon[data-habit-id="${id}"]`)
const day: DialHabit[] = [
  { id: 'home', emoji: '🏠', title: 'House', done: false, expanded: true, parts: { done: 0, total: 2, label: '0 of 2' } },
  { id: 'dishes', emoji: '🍽️', title: 'Dishes', done: false, child: true },
  { id: 'lunch', emoji: '', title: 'Lunch', done: false, child: true },
  { id: 'charger', emoji: '', title: 'charger', done: false },
  { id: 'step', emoji: '', title: 'First step', done: false, step: true },
]
const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
client.setQueryData(profileKeys.detail(), createMockProfile())
const App = ({ children }: Readonly<{ children: ReactNode }>) => <NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><QueryClientProvider client={client}>{children}</QueryClientProvider></NextIntlClientProvider>
const dial = (front: string) => <DayDial habits={day} habitOf={(id) => day.find((habit) => habit.id === id)} front={front} onFront={vi.fn()} onOpen={vi.fn()} onToggleParts={vi.fn()} onCheck={vi.fn()} checkLabel={(id) => `log ${id}`} label="Today" />

describe('the mark of a habit with no emoji', () => {
  it.each([0, 1])('is the first letter of its name in a row at depth %s', (depth) => {
    render(<HabitRow habit={createMockHabit({ title: 'charger', emoji: null })} depth={depth} />, { wrapper: App })
    const mark = markOf(screen.getByTestId('habit-row'))
    expect(mark).toHaveTextContent(/^C$/)
    expect(mark).toHaveAttribute('aria-hidden', 'true')
  })

  it('is the first letter of its name in a search result', () => {
    render(<Command shouldFilter={false}><Command.List>
      <SearchResults sections={buildSearchSections([{ habit: createMockHabit({ title: 'charger', emoji: null }), parentTitle: null }])} today="2026-11-13" query="charger" onOpen={vi.fn()} />
    </Command.List></Command>, { wrapper: App })
    expect(markOf(document.querySelector('[data-command-result]'))).toHaveTextContent(/^C$/)
  })

  it('is the first letter of its name on the dial, in front and away from the front', () => {
    const { rerender } = render(dial('home'))
    expect(markOf(moonOf('charger'))).toHaveTextContent(/^C$/)
    rerender(dial('charger'))
    expect(markOf(moonOf('charger'))).toHaveTextContent(/^C$/)
  })

  it.each(['   ', '!!!'])('is still a circle for the name "%s"', (title) => {
    const { container } = render(<HabitMark title={title} />)
    expect(markOf(container)).toBeEmptyDOMElement()
    expect(markOf(container)).toHaveAttribute('data-letter')
  })
})

describe('a sub-habit on the dial', () => {
  it('is a point until it stands in front, and there it shows its emoji or its letter', () => {
    const { rerender } = render(dial('home'))
    for (const id of ['dishes', 'lunch']) expect(markOf(moonOf(id)), `${id} away from the front`).toBeNull()
    rerender(dial('dishes'))
    expect(markOf(moonOf('dishes'))).toHaveTextContent('🍽️')
    expect(moonOf('dishes')).not.toHaveClass('k-point')
    rerender(dial('lunch'))
    expect(markOf(moonOf('lunch'))).toHaveTextContent(/^L$/)
  })

  it('leaves a first step as a point in front too', () => {
    render(dial('step'))
    expect(markOf(moonOf('step'))).toBeNull()
    expect(moonOf('step')).toHaveClass('k-point')
  })
})
