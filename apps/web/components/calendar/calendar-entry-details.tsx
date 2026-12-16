'use client'

import { IconButton } from '@/components/ui/icon-button'
import { X, ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { SPACING } from '@orbit/shared/theme'

import { PersonalText } from '@/components/ui/personal-text'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { calendarEntryOutcome } from '@orbit/shared/utils'
import { Sheet } from '@/components/ui/sheet'
import { Input } from '@/components/ui/input'

import { ActionRow } from '@/components/ui/action-row'

export function CalendarEntryDetails({ entries, title, displayTime, onClose }: Readonly<{
  entries: readonly CalendarDayEntry[]
  title: string
  displayTime: (time: string) => string
  onClose: () => void
}>) {
  const t = useTranslations()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const matching = entries.filter((entry) => entry.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const visible = matching.slice(page * 20, (page + 1) * 20)

  return <Sheet title={title} onClose={onClose}>
    <div className="flex min-w-0 flex-col" style={{ gap: 24 }}>
      {entries.length >= 8 ? <Input label={t('calendar.entrySearch')} value={query} onChange={(value) => { setQuery(value); setPage(0) }} autoComplete="off" /> : null}
      {visible.map((entry) => <div key={entry.habitId} className="flex min-w-0 flex-col" style={{ gap: 4 }}>
        <PersonalText expanded size="md" leading="readable" tone="fg1">{entry.title}</PersonalText>
        <p style={{ margin: SPACING.s0, color: 'var(--fg-2)', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', lineHeight: 1.4 }}>{t('calendar.entryMeta', { time: entry.dueTime ? displayTime(entry.dueTime) : t('calendar.timeGrid.noSetTime'), status: t(calendarEntryOutcome(entry).labelKey) })}</p>
      </div>)}
      {matching.length === 0 ? <div className="flex flex-col items-start" style={{ gap: 12 }}><p style={{ margin: SPACING.s0, color: 'var(--fg-2)', fontSize: '1rem', lineHeight: 1.55 }}>{t('calendar.entrySearchEmpty', { query: query.trim() })}</p><IconButton edge="start" label={t('calendar.dayDetail.clearEventSearch')} onClick={() => { setQuery(''); setPage(0) }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton></div> : null}
      {entries.length >= 8 ? <p role="status" aria-live="polite" aria-atomic="true" style={{ margin: SPACING.s0, color: 'var(--fg-2)', fontSize: '0.75rem', lineHeight: 1.4 }}>{t('calendar.showingCount', { shown: visible.length, total: matching.length })}</p> : null}
      {matching.length > 20 ? <ActionRow>
        <IconButton label={t('common.previous')} disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
        <IconButton label={t('common.next')} disabled={(page + 1) * 20 >= matching.length} onClick={() => setPage(page + 1)}><ChevronRight size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
      </ActionRow> : null}
    </div>
  </Sheet>
}
