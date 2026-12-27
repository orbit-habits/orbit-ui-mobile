'use client'



import { useDateFormat } from '@/hooks/use-date-format'
import { useTimeFormat } from '@/hooks/use-time-format'

import { useId, useState } from 'react'
import { Bell, Check, ChevronDown, X } from '@/components/ui/icons'
import { useLocale, useTranslations } from 'next-intl'
import { plural } from '@orbit/shared/utils/plural'
import {
  formatCalendarSyncRecurrenceWords,
  getCalendarSyncImportIssue,
  getCalendarSyncImportIssueMessageKey,
} from '@orbit/shared/utils'
import type { CalendarSyncEvent } from '@orbit/shared'

interface CalendarSyncEventRowProps {
  event: CalendarSyncEvent
  weekStartDay: 0 | 1
  selected: boolean
  initiallyExpanded?: boolean
  isReviewMode: boolean
  suggestionId: string | null
  dismissPending: boolean
  onToggle: (id: string) => void
  onDismiss: (suggestionId: string) => void
  t: ReturnType<typeof useTranslations>
}

export function CalendarSyncEventRow({
  event,
  weekStartDay,
  selected,
  initiallyExpanded = false,
  isReviewMode,
  suggestionId,
  dismissPending,
  onToggle,
  onDismiss,
  t,
}: Readonly<CalendarSyncEventRowProps>) {
  const [expanded, setExpanded] = useState(initiallyExpanded)
  const titleId = useId()
  const calendarNameId = `${titleId}-calendar`
  const descriptionIds = [titleId, event.calendarName ? calendarNameId : null].filter(Boolean).join(' ')
  const locale = useLocale()
  const { displayTime } = useTimeFormat()
  const { displayDate } = useDateFormat()
  const importIssue = getCalendarSyncImportIssue(
    event.recurrenceRule,
    event.startDate,
    event.startTime,
    event.startUtc,
    event.recurrenceTimeZone,
    weekStartDay,
  )
  const importIssueLabel = importIssue
    ? t(getCalendarSyncImportIssueMessageKey(importIssue))
    : null
  const importIssueId = importIssue ? `calendar-import-issue-${event.id}` : undefined

  const dateLabel = event.startDate ? displayDate(event.startDate, { weekday: 'short', day: 'numeric', month: 'short' }) : ''
  const timeLabel = event.startTime ? `${displayTime(event.startTime)}${event.endTime ? ` - ${displayTime(event.endTime)}` : ''}` : ''
  const recurrenceLabel = event.isRecurring ? formatCalendarSyncRecurrenceWords(event.recurrenceRule, {
    locale,
    translate: (key, values) => t(key as never, values as never),
    pluralize: plural,
  }) || t('calendar.recurring') : ''
  const accessibleLabel = [event.title, dateLabel, timeLabel, recurrenceLabel, event.reminders.length ? String(event.reminders.length) : '', event.calendarName, importIssueLabel].filter(Boolean).join(' ')

  const meta = [dateLabel, timeLabel, recurrenceLabel, event.calendarName].filter(Boolean).join(', ')
  return (
    <div className="k-row" data-calendar-event-row="">
      <button
        type="button"
        onClick={() => onToggle(event.id)}
        disabled={importIssue !== null}
        aria-pressed={selected}
        aria-label={accessibleLabel}
        aria-describedby={importIssueId}
        className="k-open text-start"
      >
        <span className="k-txt" id={`${titleId}-details`}>
          <b id={titleId}>{event.title}</b>
          <small>{meta}</small>
          {expanded && event.reminders.length > 0 ? <small><Bell size={16} aria-hidden="true" />{event.reminders.length}</small> : null}
          {importIssueLabel ? <small data-slot="calendar-import-issue" id={importIssueId} style={{ color: 'var(--status-bad-text)' }}>{importIssueLabel}</small> : null}
        </span>
        <span className={`k-dot${selected ? ' k-on' : ''}`} aria-hidden="true" style={{ opacity: importIssue ? 0.5 : 1 }}><Check size={16} strokeWidth={3.2} /></span>
      </button>
      <button type="button" className="k-ib" aria-label={t('contextMenu.viewDetails')} aria-describedby={descriptionIds} aria-expanded={expanded} aria-controls={`${titleId}-details`} onClick={() => setExpanded(!expanded)}>
        <ChevronDown size={16} strokeWidth={2} aria-hidden="true" style={{ transform: expanded ? 'rotate(180deg)' : undefined }} />
      </button>
      {isReviewMode && suggestionId && (
        <button type="button" className="k-ib" onClick={() => onDismiss(suggestionId)} disabled={dismissPending} aria-label={t('calendar.autoSync.dismissSuggestion')}>
          <X size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
