'use client'

import { IconButton } from '@/components/ui/icon-button'

import { PersonalText } from '@/components/ui/personal-text'
import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { CommandGroup, CommandItem } from 'cmdk'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildSearchHabitStatus, habitInitial, type SearchSection } from '@orbit/shared/utils'
import { ChevronRight, X, Plus } from '@/components/ui/icons'

import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { Skeleton } from '@/components/ui/skeleton'
import { HabitMatchLine } from './habit-match-line'
import { SearchHabitStatusLine } from './search-habit-status'

const SEARCH_SKELETON_ROWS = ['first', 'second', 'third'] as const

/** A search that waits holds the place of its results with skeleton rows shaped like `SearchResultRow`. */
export function Searching() {
  const t = useTranslations()
  return <output aria-live="polite" aria-busy="true" aria-label={t('habits.search.searching')} data-search-skeleton="" className="flex flex-col gap-2">
    {SEARCH_SKELETON_ROWS.map((row) => <span key={row} data-search-skeleton-row="" className="flex min-h-[var(--touch-min)] items-center gap-3 rounded-[var(--r-well)] bg-[var(--bg-card)] p-3 shadow-[inset_0_0_0_1px_var(--hairline-ghost)]">
      <span className="size-10 shrink-0"><Skeleton variant="fill" grouped /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="block h-4 w-2/3"><Skeleton variant="fill" grouped /></span>
        <span className="block h-3 w-1/3"><Skeleton variant="fill" grouped /></span>
      </span>
      <span className="size-5 shrink-0" />
    </span>)}
  </output>
}

function renderQueryText(chunks: ReactNode) { return <span>{chunks}</span> }

export function SearchEmpty({ query, onCreate, onClearSearch, createRefusal = false, showTitle = true }: Readonly<{
  query: string; onCreate?: () => void; onClearSearch?: () => void; createRefusal?: boolean
  showTitle?: boolean
}>) {
  const t = useTranslations()
  return <div className="flex flex-col items-start gap-3 p-3">
    {showTitle ? <p className="text-[length:var(--fs-md)]">{t.rich('habits.search.emptyTitle', { query, queryText: renderQueryText })}</p> : null}
    <p className="text-[length:var(--fs-sm)] text-[var(--fg-3)]">{t('habits.search.emptyBody')}</p>
    <IconButton edge="start" label={t(onClearSearch ? 'common.clear' : 'habits.search.create')} onClick={onClearSearch ?? onCreate}>{onClearSearch ? <X size={20} aria-hidden="true" /> : <Plus size={20} aria-hidden="true" />}</IconButton>
    <div aria-live="polite" aria-atomic="true" className="w-full">
      {createRefusal ? <OfflineRefusal icon="create" title={t('offline.create.title')} reason={t('offline.create.reason')} /> : null}
    </div>
  </div>
}

export function SearchResults({ sections, today, query, onOpen, totalCount }: Readonly<{
  sections: readonly SearchSection[]; today: string; query: string; onOpen: (id: string) => void
  totalCount?: number
}>) {
  const t = useTranslations()
  return <div className="flex flex-col gap-4">
    {totalCount === undefined ? null : <p className="px-1 font-mono text-[length:var(--fs-xs)] text-[var(--fg-3)]">{t('habits.search.count', { count: totalCount })}</p>}
    {sections.map((section) => <CommandGroup key={section.id} heading={section.id === 'completed' ? t(section.headingKey) : undefined} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-3 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[length:var(--fs-xs)] [&_[cmdk-group-heading]]:text-[var(--fg-3)]">
      <div className="flex flex-col gap-2">{section.entries.map(({ habit }) => <SearchResultRow key={habit.id} habit={habit} today={today} query={query} onOpen={onOpen} />)}</div>
    </CommandGroup>)}
  </div>
}

function SearchResultRow({ habit, today, query, onOpen }: Readonly<{ habit: NormalizedHabit; today: string; query: string; onOpen: (id: string) => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const status = buildSearchHabitStatus(habit, t, locale, today)
  return <CommandItem asChild value={habit.id} onSelect={() => onOpen(habit.id)}><button type="button" data-command-result="" className="group/habit-result flex-1 min-w-0 flex min-h-[var(--touch-min)] items-center gap-3 rounded-[var(--r-well)] bg-[var(--bg-card)] p-3 text-left shadow-[inset_0_0_0_1px_var(--hairline-ghost)] transition-[background-color] duration-[var(--dur-hover)] ease-[var(--ease-standard)] group-data-[input-modality=keyboard]/search:transition-none data-[selected=false]:hover:bg-[var(--bg-hover)] data-[selected=false]:active:bg-[var(--bg-hover)] data-[selected=true]:bg-[var(--primary-dim)] data-[selected=true]:shadow-[inset_0_0_0_1.5px_var(--primary)] focus-visible:outline-2">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[var(--r-well)] bg-[var(--bg-well)] text-xl">{habit.emoji || <span className="text-[16px] font-medium text-[var(--fg-2)]">{habitInitial(habit.title)}</span>}</span>
      <span className="min-w-0 flex-1"><span className="sr-only">{t('habits.search.open', { name: habit.title })}</span>{' '}<PersonalText aria-hidden size="md" tone="fg1">{habit.title}</PersonalText><SearchHabitStatusLine status={status} /><HabitMatchLine habit={habit} query={query} /></span>
      <ChevronRight size={20} className="shrink-0 text-[var(--fg-3)]" aria-hidden />
    </button></CommandItem>
}
