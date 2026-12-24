import { NextIntlClientProvider } from 'next-intl'
import { render } from '@testing-library/react'
import { Command } from 'cmdk'
import { describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { buildSearchSections } from '@orbit/shared/utils'
import { SearchResults } from '@/components/search/search-results'

describe('search page result row press', () => {
  it('is a plain kit row, so the kit draws its press on both kinds of input', () => {
    const habit = createMockHabit({ id: 'walk', title: 'Walk' })
    render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <Command shouldFilter={false} disablePointerSelection><Command.List>
        <SearchResults sections={buildSearchSections([{ habit, parentTitle: null }])} today="2026-11-13" totalCount={1} query="Walk" onOpen={vi.fn()} />
      </Command.List></Command>
    </NextIntlClientProvider>)
    const row = document.querySelector('[data-command-result]')!
    expect(row, 'a result is a plain kit row that opens, and the kit paints its press').toHaveClass('k-row', 'k-open')
    expect([...row.classList].filter((name) => /(?:^|:)(hover|active):(bg|scale)-/.test(name)), 'the row paints no fill and no scale of its own').toEqual([])
  })
})
