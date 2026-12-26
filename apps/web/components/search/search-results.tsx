'use client'

import { memo } from 'react'
import { PersonalText } from '@/components/ui/personal-text'
import { useLocale, useTranslations } from 'next-intl'
import { CommandGroup, CommandItem } from 'cmdk'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildSearchHabitStatus, type CommandHabitEntry, type SearchSection } from '@orbit/shared/utils'
import { HabitMark } from '@/components/kit/habit-mark'
import { useDrawnRows } from '@/hooks/use-drawn-rows'
import { HabitMatchLine } from './habit-match-line'
import { SearchHabitStatusLine } from './search-habit-status'

/** The habits that match, as plain rows. Each row says where the words matched. */
export function SearchResults({ sections, today, query, onOpen }: Readonly<{
  sections: readonly SearchSection[]; today: string; query: string; onOpen: (id: string) => void
  totalCount?: number
}>) {
  const t = useTranslations()
  const drawn = useDrawnRows(sections)
  return <div className="flex flex-col">
    {drawn.map((section) => <CommandGroup key={section.id} heading={section.id === 'completed' ? t(section.headingKey) : undefined} className="[&_[cmdk-group-heading]]:pt-4 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:text-[var(--fg-3)]">
      <div className="k-list">{section.pieces.map((entries) => <SearchResultRows key={entries[0]!.habit.id} entries={entries} today={today} query={query} onOpen={onOpen} />)}</div>
    </CommandGroup>)}
  </div>
}

const SearchResultRows = memo(function SearchResultRows({ entries, today, query, onOpen }: Readonly<{ entries: readonly CommandHabitEntry[]; today: string; query: string; onOpen: (id: string) => void }>) {
  return entries.map(({ habit, parentTitle }) => <SearchResultRow key={habit.id} habit={habit} parentTitle={parentTitle} today={today} query={query} onOpen={onOpen} />)
})

function SearchResultRow({ habit, parentTitle, today, query, onOpen }: Readonly<{ habit: NormalizedHabit; parentTitle: string | null; today: string; query: string; onOpen: (id: string) => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const status = buildSearchHabitStatus(habit, t, locale, today)
  return <CommandItem asChild value={habit.id} onSelect={() => onOpen(habit.id)}><button type="button" data-command-result="" data-scene="row" className="k-row k-open group/habit-result w-full text-start" style={{ flex: 'none' }}>
    <HabitMark emoji={habit.emoji} title={habit.title} />
    <span className="k-txt min-w-0 flex-1"><span className="sr-only">{t('habits.search.open', { name: habit.title })}</span>{' '}<b aria-hidden><PersonalText size="md" tone="fg1">{habit.title}</PersonalText></b>{parentTitle === null ? null : <small className="block min-w-0 text-[13px] text-[var(--fg-3)]"><PersonalText>{t('habits.search.partOf', { parent: parentTitle })}</PersonalText></small>}<SearchHabitStatusLine status={status} /><HabitMatchLine habit={habit} query={query} /></span>
  </button></CommandItem>
}
