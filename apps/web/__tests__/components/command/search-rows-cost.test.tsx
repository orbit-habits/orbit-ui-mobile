import { Profiler, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { buildSearchSections, type SearchSection } from '@orbit/shared/utils'
import { Command, CommandList } from 'cmdk'
import { CommandHabitSections } from '@/components/command/command-habit-items'
import { SearchResults } from '@/components/search/search-results'
import { DRAWN_ROWS } from '@orbit/shared/hooks/drawn-rows-core'

function sectionsOf(count: number): SearchSection[] {
  return buildSearchSections(Array.from({ length: count }, (_, index) => ({ habit: createMockHabit({ id: `habit-${index}`, title: `Read ${index}` }), parentTitle: null })))
}

const palette = (sections: SearchSection[], onSelect = () => {}) => <CommandHabitSections sections={sections} today="2026-12-25" disclose={false} query="read" onSelectHabit={onSelect} />
const page = (sections: SearchSection[]) => <SearchResults sections={sections} today="2026-12-25" query="read" onOpen={() => {}} />

let drawn: number[] = []
function tree(rows: ReactNode) {
  return <NextIntlClientProvider locale="en" messages={en}>
    <Command shouldFilter={false}><CommandList>
      <Profiler id="rows" onRender={() => { drawn.push(document.querySelectorAll('[role="option"]').length) }}>{rows}</Profiler>
    </CommandList></Command>
  </NextIntlClientProvider>
}

beforeEach(() => { drawn = []; Element.prototype.scrollIntoView = vi.fn() })
afterEach(cleanup)

it.each([['palette', palette], ['search page', page]] as const)('draws 50 results of the %s in pieces, and all of them arrive', (_name, rows) => {
  render(tree(rows(sectionsOf(50))))
  expect(drawn[0]).toBe(DRAWN_ROWS)
  const steps = drawn.map((count, index) => count - (drawn[index - 1] ?? 0))
  expect(Math.max(...steps)).toBeLessThanOrEqual(DRAWN_ROWS)
  expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual(Array.from({ length: 50 }, (_, index) => expect.stringContaining(`Read ${index}`)))
})

it('opens the habit with the newest handler after a new selection', () => {
  const sections = sectionsOf(3)
  const first = vi.fn()
  const second = vi.fn()
  const view = render(tree(palette(sections, first)))
  act(() => view.rerender(tree(palette(sections, second))))
  fireEvent.click(screen.getByRole('option', { name: /Read 1/ }))
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledWith(sections[0]!.entries[1]!.habit)
})
