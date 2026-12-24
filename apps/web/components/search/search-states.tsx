'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/pill-button'
import { OfflineRefusal } from '@/components/ui/offline-refusal'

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
