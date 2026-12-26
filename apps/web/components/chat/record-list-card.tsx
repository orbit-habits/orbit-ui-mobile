'use client'

import { IconButton } from '@/components/ui/icon-button'

import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { API } from '@orbit/shared/api'
import { recordListCardSchema, type RecordListCard as RecordListCardData } from '@orbit/shared/types/chat'
import { formatReadWindow } from '@orbit/shared/chat/read-block-core'
import { filterRecordListItems, isUnreadRecord } from '@orbit/shared/chat'
import type { BlockFrameItem } from '@orbit/shared/contracts/blocks'
import { BlockFrame } from './read-block-frame'
import { Check, X, ChevronDown } from '@/components/ui/icons'
import { fetchJson } from '@/lib/api-fetch'
import { useMarkNotificationRead } from '@/hooks/use-notifications'
import { getAccountGeneration, subscribeToAccountGeneration } from '@/lib/session-epoch'
import { getDateTimeFormat, getNumberFormat } from '@orbit/shared/utils'

function RecordTitle({ item, unread, locale }: Readonly<{ item: RecordListCardData['items'][number]; unread: boolean; locale: string }>) {
  const typography = { weight: unread ? 600 : 400, tone: unread ? 'fg1' : 'fg2' } as const
  if (item.logDate) return <PersonalText {...typography}>{formatReadWindow({ from: item.logDate, to: item.logDate }, locale)}</PersonalText>
  return <PersonalTextDetails outset typography={typography}>{item.title}</PersonalTextDetails>
}

export function RecordListCard({ recordList }: Readonly<{ recordList: RecordListCardData }>) {
  const t = useTranslations()
  const locale = useLocale()
  const markRead = useMarkNotificationRead()
  const [items, setItems] = useState(recordList.items)
  const [nextCursor, setNextCursor] = useState(recordList.nextCursor)
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [failure, setFailure] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [query, setQuery] = useState('')
  useEffect(() => subscribeToAccountGeneration(() => {
    setItems(recordList.items)
    setNextCursor(recordList.nextCursor)
    setReadIds(new Set())
    setFailure(null)
    setLoadingMore(false)
    setQuery('')
  }), [recordList])

  async function markNotification(id: string) {
    const generation = getAccountGeneration()
    setReadIds((current) => new Set(current).add(id))
    setFailure(null)
    try {
      await markRead.mutateAsync(id)
    } catch {
      if (generation !== getAccountGeneration()) return
      setReadIds((current) => { const next = new Set(current); next.delete(id); return next })
      setFailure(t('chat.recordList.markReadError'))
    }
  }

  async function showMore() {
    if (!nextCursor || loadingMore) return
    const generation = getAccountGeneration()
    setLoadingMore(true)
    setFailure(null)
    try {
      const page = await fetchJson(`${API.chat.records}/${recordList.kind}?cursor=${encodeURIComponent(nextCursor)}`, recordListCardSchema)
      if (generation !== getAccountGeneration()) return
      setItems((current) => [...current, ...page.items])
      setNextCursor(page.nextCursor)
    } catch {
      if (generation === getAccountGeneration()) setFailure(t('chat.recordList.moreError'))
    } finally {
      if (generation === getAccountGeneration()) setLoadingMore(false)
    }
  }

  const displayedItems = recordList.read ? recordList.items : items
  const date = getDateTimeFormat(locale, { dateStyle: 'medium' })
  const visibleItems = filterRecordListItems(displayedItems, query, locale)
  const rows: BlockFrameItem[] = visibleItems.map((item) => {
    const unread = isUnreadRecord(recordList.kind, item, readIds)
    const keyState = recordList.kind === 'keys' && item.state ? t(`chat.recordList.keyState.${item.state}`) : null
    const itemCount = recordList.kind === 'templates' && item.count != null
      ? t('chat.recordList.templateCount', { count: item.count }) : null
    const details = [unread ? t('chat.recordList.unread') : null, item.detail, item.value == null ? null : getNumberFormat(locale).format(item.value), item.date ? date.format(new Date(item.date)) : null, itemCount, keyState].filter(Boolean)
    return {
      id: item.id,
      label: <RecordTitle item={item} unread={unread} locale={locale} />,
      wrapLabel: true,
      meta: details.join(' · '),
      wrapMeta: true,
      control: unread ? <button type="button" aria-label={t('notifications.markRead', { title: item.title })} className="grid size-[var(--touch-min)] place-items-center rounded-full text-[var(--fg-2)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)]" onClick={() => void markNotification(item.id)}><Check size={20} strokeWidth={2} aria-hidden="true" /></button> : undefined,
    }
  })
  return <div className="w-full">
    <BlockFrame state={failure ? 'partiallyFailed' : 'resting'} title={t(`chat.recordList.title.${recordList.kind}`)}
      count={t('chat.recordList.count', { shown: displayedItems.length, total: recordList.totalCount })} items={rows}
      body={<div className="flex flex-col gap-2">{recordList.totalCount > 20 ? <label data-record-filter="" className="flex flex-col gap-2 text-sm text-[var(--fg-2)]">{t('chat.recordList.filter')}<input type="search" name="record-filter" data-focus-perimeter="" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} className="min-h-[var(--touch-min)] w-full rounded-[8px] border-0 bg-[var(--bg-field)] px-3 text-base text-[var(--fg-1)] shadow-[inset_0_0_0_1px_var(--border-control)] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--primary)] forced-colors:border-2 forced-colors:border-[CanvasText] forced-colors:focus-visible:border-[Highlight] sm:text-sm" /></label> : null}{displayedItems.length === 0 ? <p className="text-sm text-[var(--fg-3)]">{t('chat.recordList.empty')}</p> : null}{displayedItems.length > 0 && visibleItems.length === 0 ? <div className="flex flex-wrap items-center gap-2"><p className="text-sm text-[var(--fg-3)]">{t('chat.recordList.noMatches', { query: query.trim() })}</p><IconButton label={t('chat.recordList.clearFilter')} onClick={() => setQuery('')}><X size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton></div> : null}{recordList.kind === 'templates' && items.some((item) => (item.count ?? 0) > 20) ? <p className="text-sm text-[var(--fg-3)]">{t('chat.recordList.templateLimit')}</p> : null}<p role="status" className="text-sm text-[var(--status-bad-text)]">{failure ?? ''}</p></div>}
      actions={<>{!recordList.read && nextCursor ? <IconButton label={t('chat.recordList.more')} loading={loadingMore} onClick={() => void showMore()}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton> : null}</>} />
  </div>
}
