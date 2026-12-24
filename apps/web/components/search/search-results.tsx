'use client'

import { PersonalText } from '@/components/ui/personal-text'
import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { CommandGroup, CommandItem } from 'cmdk'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildSearchHabitStatus, habitInitial, type SearchSection } from '@orbit/shared/utils'
import { Button } from '@/components/ui/pill-button'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { HabitMatchLine } from './habit-match-line'
import { SearchHabitStatusLine } from './search-habit-status'

const SEARCH_SKELETON_ROWS = ['first', 'second', 'third'] as const
const BONE_WIDTHS = ['58%', '40%', '66%'] as const

/** A search that waits holds the place of its results with rows of the same shape. */
export function Searching() {
  const t = useTranslations()
  return <output aria-live="polite" aria-busy="true" aria-label={t('habits.search.searching')} data-search-skeleton="" className="k-list">
    {SEARCH_SKELETON_ROWS.map((row, index) => <span key={row} data-search-skeleton-row="" className="k-row" style={{ gap: 12 }}>
      <i className="k-bone" style={{ width: 24, height: 24, borderRadius: '50%' }} />
      <i className="k-bone" style={{ width: BONE_WIDTHS[index], height: 14 }} />
    </span>)}
  </output>
}

function renderQueryText(chunks: ReactNode) { return <span>{chunks}</span> }

/** The words for a search with no result, and the way to create the habit. */
export function SearchEmpty({ query, onCreate, onClearSearch, createRefusal = false, showTitle = true }: Readonly<{
  query: string; onCreate?: () => void; onClearSearch?: () => void; createRefusal?: boolean
  showTitle?: boolean
}>) {
  const t = useTranslations()
  return <div data-search-empty="" className="k-body flex flex-col items-start gap-4" style={{ padding: 0 }}>
    {showTitle ? <p className="k-lead">{t.rich('habits.search.emptyTitle', { query, queryText: renderQueryText })}</p> : null}
    <p className="k-lead" style={{ fontSize: 13, color: 'var(--fg-3)' }}>{t('habits.search.emptyBody')}</p>
    <Button variant={onClearSearch ? 'ghost' : 'primary'} onClick={onClearSearch ?? onCreate}>{t(onClearSearch ? 'common.clear' : 'habits.search.create')}</Button>
    <div aria-live="polite" aria-atomic="true" className="w-full">
      {createRefusal ? <OfflineRefusal icon="create" title={t('offline.create.title')} reason={t('offline.create.reason')} /> : null}
    </div>
  </div>
}

/** The habits that match, as plain rows. Each row says where the words matched. */
export function SearchResults({ sections, today, query, onOpen }: Readonly<{
  sections: readonly SearchSection[]; today: string; query: string; onOpen: (id: string) => void
  totalCount?: number
}>) {
  const t = useTranslations()
  return <div className="flex flex-col">
    {sections.map((section) => <CommandGroup key={section.id} heading={section.id === 'completed' ? t(section.headingKey) : undefined} className="[&_[cmdk-group-heading]]:pt-4 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:text-[var(--fg-3)]">
      <div className="k-list">{section.entries.map(({ habit }) => <SearchResultRow key={habit.id} habit={habit} today={today} query={query} onOpen={onOpen} />)}</div>
    </CommandGroup>)}
  </div>
}

function SearchResultRow({ habit, today, query, onOpen }: Readonly<{ habit: NormalizedHabit; today: string; query: string; onOpen: (id: string) => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const status = buildSearchHabitStatus(habit, t, locale, today)
  return <CommandItem asChild value={habit.id} onSelect={() => onOpen(habit.id)}><button type="button" data-command-result="" data-scene="row" className="k-row k-open group/habit-result w-full text-start" style={{ flex: 'none' }}>
    <span aria-hidden className="k-emo">{habit.emoji || <span className="text-[16px] font-medium text-[var(--fg-2)]">{habitInitial(habit.title)}</span>}</span>
    <span className="k-txt min-w-0 flex-1"><span className="sr-only">{t('habits.search.open', { name: habit.title })}</span>{' '}<b aria-hidden><PersonalText size="md" tone="fg1">{habit.title}</PersonalText></b><SearchHabitStatusLine status={status} /><HabitMatchLine habit={habit} query={query} /></span>
  </button></CommandItem>
}
