'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Command, CommandInput, CommandList } from 'cmdk'
import { buildHabitCreateHref, buildSearchEntries, buildSearchSections, countSearchResults } from '@orbit/shared/utils'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { IconButton } from '@/components/ui/icon-button'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { ChevronLeft, ChevronRight, X } from '@/components/ui/icons'
import { SearchResults } from '@/components/search/search-results'
import { SearchEmpty, Searching } from '@/components/search/search-states'
import { useFlowAnnouncement } from '@/hooks/use-flow-announcement'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useHabitSearch } from '@/hooks/use-habit-search'
import { useOffline } from '@/hooks/use-offline'
import { useOverlayEscape } from '@/hooks/use-overlay-escape'
import { useAccountScopedState } from '@/hooks/use-session-reset'

const SKY = { target: 'sky', size: 1.6 } as const

function useKeyboardSelection() {
  const [selected, setSelected] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const holdPointer = useCallback(() => {
    const node = root.current
    if (!node) return
    node.dataset.inputModality = 'keyboard'
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => { frame.current = requestAnimationFrame(() => { node.dataset.inputModality = 'pointer' }) })
  }, [])
  useEffect(() => {
    holdPointer()
    return () => cancelAnimationFrame(frame.current)
  }, [holdPointer])
  const select = useCallback((value: string) => { holdPointer(); setSelected(value) }, [holdPointer])
  return [root, selected, select] as const
}

function SearchOutcome({ search, sections, hasQuery, found, miss, onOpen, onCreate, createRefusal }: Readonly<{
  search: ReturnType<typeof useHabitSearch>; sections: ReturnType<typeof buildSearchSections>; hasQuery: boolean; found: boolean; miss: boolean
  onOpen: (id: string) => void; onCreate: () => void; createRefusal: boolean
}>) {
  const t = useTranslations()
  return <CommandList hidden={!hasQuery} label={t('habits.search.title')} aria-busy={search.busy} className="k-scroll k-bare k-search-list">
    {hasQuery ? <>
    {search.showLoading ? <Searching /> : null}
    {search.isError ? <InlineLoadError message={t('habits.search.loadError')} onRetry={() => void search.refetch()} /> : null}
    {found ? <SearchResults key={`${search.page} ${search.query}`} today={search.today} sections={sections} query={search.query} onOpen={onOpen} /> : null}
    {miss ? <SearchEmpty query={search.query} onCreate={onCreate} createRefusal={createRefusal} showTitle={false} /> : null}
    <div className="flex gap-3">
      {search.page > 1 ? <IconButton label={t('habits.search.previous')} disabled={search.busy} onClick={() => search.setPage(search.page - 1)}><ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton> : null}
      {(search.data?.totalPages ?? 0) > search.page ? <IconButton label={t('habits.search.next')} disabled={search.busy} onClick={() => search.setPage(search.page + 1)}><ChevronRight size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton> : null}
    </div>
    </> : null}
  </CommandList>
}

/** The search: Orbit above, the habits that match as plain rows, and the words of the person near the thumb. */
export default function SearchPage() {
  const t = useTranslations()
  const router = useRouter()
  const goBack = useGoBackOrFallback()
  const search = useHabitSearch({ remember: true })
  const [root, selected, select] = useKeyboardSelection()
  const { isOnline } = useOffline()
  const [createRefusal, setCreateRefusal] = useAccountScopedState(false)
  useOverlayEscape({ open: true, onDismiss: () => goBack('/', { dismissFirst: false }), restoreFocus: false })
  const { data, query, today } = search
  const entries = useMemo(() => buildSearchEntries(data, query, null, today), [data, query, today])
  const sections = useMemo(() => buildSearchSections(entries), [entries])
  const open = useCallback((id: string) => router.push(`/habits/${id}`), [router])
  const hasQuery = search.text.trim().length > 0
  const settled = hasQuery && !search.busy && !search.isError
  const found = settled && entries.length > 0
  const miss = settled && entries.length === 0
  const count = t('habits.search.line.count', { count: countSearchResults(entries, search.data) })
  const spoken = found ? count : miss ? t.markup('habits.search.emptyTitle', { query: search.query, queryText: (chunks) => chunks }) : null
  const announcement = useFlowAnnouncement(spoken, 'search')
  const scene: SceneSpec = { act: found ? 'guide' : 'search', options: SKY }
  const createHabit = () => {
    if (!isOnline) { setCreateRefusal(true); return }
    router.push(buildHabitCreateHref({ title: search.query, from: '/search' }))
  }
  const clear = hasQuery
    ? <button type="button" className="k-ib" aria-label={t('common.clear')} onClick={() => search.changeText('')}><X size={20} strokeWidth={2} aria-hidden="true" /></button>
    : undefined

  return (
    <PageScreen fill scene={scene} top={<TopBar onBack={() => goBack('/', { dismissFirst: false })} backLabel={t('common.back')} tools={clear} />}>
      <Command shouldFilter={false} disablePointerSelection ref={root} value={selected} onValueChange={select} label={t('habits.search.question')} data-search-page className="flex min-h-0 flex-1 flex-col">
        <h1 className="sr-only" tabIndex={-1}>{t('habits.search.title')}</h1>
        <div data-scene="sky" className="k-sky k-search-sky" />
        <p role="status" className="sr-only">{announcement}</p>
        <SearchOutcome search={search} sections={sections} hasQuery={hasQuery} found={found} miss={miss} onOpen={open} onCreate={createHabit} createRefusal={!isOnline && createRefusal} />
        <div className="k-body k-search-field">
          <CommandInput value={search.text} onValueChange={search.changeText} autoFocus data-scene="word" placeholder={t('habits.search.title')}
            className="w-full border-0 bg-transparent p-0 font-display text-[27px] font-medium leading-[44px] tracking-[-0.035em] text-[var(--fg-1)] caret-[var(--primary)] outline-none focus-visible:shadow-none placeholder:text-[var(--fg-3)]" />
        </div>
      </Command>
    </PageScreen>
  )
}
