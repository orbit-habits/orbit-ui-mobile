'use client'

import { IconButton } from '@/components/ui/icon-button'
import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { API } from '@orbit/shared/api'
import { recordListCardSchema, type RecordListCard as RecordListCardData } from '@orbit/shared/types/chat'
import { formatReadWindow } from '@orbit/shared/chat/read-block-core'
import { createUseRecordListController } from '@orbit/shared/chat'
import type { BlockFrameItem } from '@orbit/shared/contracts/blocks'
import { BlockFrame } from './read-block-frame'
import { Check, ChevronDown, X } from '@/components/ui/icons'
import { fetchJson } from '@/lib/api-fetch'
import { useMarkNotificationRead } from '@/hooks/use-notifications'
import { getAccountGeneration, subscribeToAccountGeneration } from '@/lib/session-epoch'

const useRecordListController = createUseRecordListController({
  useState,
  useEffect,
  getAccountGeneration,
  subscribeToAccountGeneration,
  fetchPage: (kind, cursor) => fetchJson(`${API.chat.records}/${kind}?cursor=${encodeURIComponent(cursor)}`, recordListCardSchema),
})

function RecordTitle({ item, unread, locale }: Readonly<{ item: RecordListCardData['items'][number]; unread: boolean; locale: string }>) {
  const typography = { weight: unread ? 600 : 400, tone: unread ? 'fg1' : 'fg2' } as const
  if (item.logDate) return <PersonalText {...typography}>{formatReadWindow({ from: item.logDate, to: item.logDate }, locale)}</PersonalText>
  return <PersonalTextDetails outset typography={typography}>{item.title}</PersonalTextDetails>
}

export function RecordListCard({ recordList }: Readonly<{ recordList: RecordListCardData }>) {
  const t = useTranslations()
  const locale = useLocale()
  const markRead = useMarkNotificationRead()
  const state = useRecordListController({ recordList, locale, markRead: markRead.mutateAsync, t })
  const rows: BlockFrameItem[] = state.rowsData.map(({ item, unread, meta, markReadLabel }) => ({
    id: item.id,
    label: <RecordTitle item={item} unread={unread} locale={locale} />,
    wrapLabel: true,
    meta,
    wrapMeta: true,
    control: unread ? <button type="button" aria-label={markReadLabel} className="grid size-[var(--touch-min)] place-items-center rounded-full text-[var(--fg-2)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)]" onClick={() => void state.markNotification(item.id)}><Check size={20} strokeWidth={2} aria-hidden="true" /></button> : undefined,
  }))
  return <div className="w-full">
    <BlockFrame state={state.failure ? 'partiallyFailed' : 'resting'} title={t(`chat.recordList.title.${recordList.kind}`)}
      count={t('chat.recordList.count', { shown: state.displayedItems.length, total: recordList.totalCount })} items={rows}
      body={<div className="flex flex-col gap-2">{recordList.totalCount > 20 ? <label data-record-filter="" className="flex flex-col gap-2 text-sm text-[var(--fg-2)]">{t('chat.recordList.filter')}<input type="search" name="record-filter" data-focus-perimeter="" autoComplete="off" value={state.query} onChange={(event) => state.setQuery(event.target.value)} className="min-h-[var(--touch-min)] w-full rounded-[8px] border-0 bg-[var(--bg-field)] px-3 text-base text-[var(--fg-1)] shadow-[inset_0_0_0_1px_var(--border-control)] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--primary)] forced-colors:border-2 forced-colors:border-[CanvasText] forced-colors:focus-visible:border-[Highlight] sm:text-sm" /></label> : null}{state.displayedItems.length === 0 ? <p className="text-sm text-[var(--fg-3)]">{t('chat.recordList.empty')}</p> : null}{state.displayedItems.length > 0 && state.visibleItems.length === 0 ? <div className="flex flex-wrap items-center gap-2"><p className="text-sm text-[var(--fg-3)]">{t('chat.recordList.noMatches', { query: state.query.trim() })}</p><IconButton label={t('chat.recordList.clearFilter')} onClick={() => state.setQuery('')}><X size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton></div> : null}{state.hasTemplateOverLimit ? <p className="text-sm text-[var(--fg-3)]">{t('chat.recordList.templateLimit')}</p> : null}<p role="status" className="text-sm text-[var(--status-bad-text)]">{state.failure ?? ''}</p></div>}
      actions={<>{!recordList.read && state.nextCursor ? <IconButton label={t('chat.recordList.more')} loading={state.loadingMore} onClick={() => void state.showMore()}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton> : null}</>} />
  </div>
}
