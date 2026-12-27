import { useState } from 'react'
import { SPACING } from '@orbit/shared/theme'
import { Text, View } from 'react-native'
import type { TFunction } from 'i18next'
import { PersonalText } from '@/components/ui/personal-text'
import { Press } from '@/components/kit/press'
import { usePaperTokens } from '@/components/kit/paper'
import { Bell, Check, ChevronDown, X } from '@/components/ui/icons'
import { useDateFormat } from '@/hooks/use-date-format'
import { useTimeFormat } from '@/hooks/use-time-format'
import { plural } from '@orbit/shared/utils/plural'
import {
  formatCalendarSyncRecurrenceWords,
  getCalendarSyncImportIssue,
  getCalendarSyncImportIssueMessageKey,
  type CalendarSyncEvent,
} from '@orbit/shared/utils'

interface CalendarSyncEventRowProps {
  event: CalendarSyncEvent
  weekStartDay: 0 | 1
  selected: boolean
  initiallyExpanded?: boolean
  isReviewMode: boolean
  suggestionId: string | null
  dismissPending: boolean
  t: TFunction
  locale?: string
  onToggle: (id: string) => void
  onDismiss: (suggestionId: string) => void
}

function rowTexts(event: CalendarSyncEvent, weekStartDay: 0 | 1, t: CalendarSyncEventRowProps['t'], locale: string, displayTime: (time: string) => string, displayDate: ReturnType<typeof useDateFormat>['displayDate']) {
  const importIssue = getCalendarSyncImportIssue(event.recurrenceRule, event.startDate, event.startTime, event.startUtc, event.recurrenceTimeZone, weekStartDay)
  const importIssueLabel = importIssue ? t(getCalendarSyncImportIssueMessageKey(importIssue)) : null
  const dateLabel = event.startDate ? displayDate(event.startDate, { weekday: 'short', day: 'numeric', month: 'short' }) : ''
  const timeLabel = event.startTime ? `${displayTime(event.startTime)}${event.endTime ? ` - ${displayTime(event.endTime)}` : ''}` : ''
  const recurrenceLabel = event.isRecurring ? formatCalendarSyncRecurrenceWords(event.recurrenceRule, { locale, translate: (key, values) => t(key, values), pluralize: plural }) || t('calendar.recurring') : ''
  const accessibleLabel = [event.title, dateLabel, timeLabel, recurrenceLabel, event.reminders.length ? String(event.reminders.length) : '', event.calendarName, importIssueLabel].filter(Boolean).join(', ')
  const meta = [dateLabel, timeLabel, recurrenceLabel, event.calendarName].filter(Boolean).join(', ')
  return { importIssue, importIssueLabel, accessibleLabel, meta }
}

/** One event of Google Agenda: its name and when it happens, a point that shows the choice, and a way to open its details. */
export function CalendarSyncEventRow({ event, weekStartDay, selected, initiallyExpanded = false, isReviewMode, suggestionId, dismissPending, t, locale = 'en', onToggle, onDismiss }: Readonly<CalendarSyncEventRowProps>) {
  const paper = usePaperTokens()
  const [expanded, setExpanded] = useState(initiallyExpanded)
  const { displayTime } = useTimeFormat()
  const { displayDate } = useDateFormat()
  const { importIssue, importIssueLabel, accessibleLabel, meta } = rowTexts(event, weekStartDay, t, locale, displayTime, displayDate)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50 }}>
      <Press accessibilityRole="checkbox" accessibilityLabel={accessibleLabel} accessibilityHint={importIssueLabel ?? undefined} accessibilityState={{ checked: selected, disabled: importIssue !== null }}
        disabled={importIssue !== null} onPress={() => onToggle(event.id)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: SPACING.s8 }}>
        <View style={{ flex: 1, minWidth: 0, gap: SPACING.s0 }}>
          <PersonalText size="md" weight={500} tone="fg1" expanded={expanded}>{event.title}</PersonalText>
          <Text style={{ fontFamily: 'Geist_400Regular', fontSize: 13, lineHeight: 18, color: paper.fg3 }}>{meta}</Text>
          {expanded && event.reminders.length > 0 ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Bell size={16} color={paper.fg3} /><Text style={{ fontFamily: 'Geist_400Regular', fontSize: 13, color: paper.fg3 }}>{event.reminders.length}</Text></View> : null}
          {importIssueLabel ? <Text data-slot="calendar-import-issue" style={{ fontFamily: 'Geist_400Regular', fontSize: 13, lineHeight: 18, color: paper.statusBadText }}>{importIssueLabel}</Text> : null}
        </View>
        <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', opacity: importIssue ? 0.5 : 1, borderWidth: selected ? 0 : 1.5, borderColor: paper.fg3, backgroundColor: selected ? paper.primary : 'transparent' }}>
          {selected ? <Check size={16} strokeWidth={3.2} color={paper.fgOnPrimary} /> : null}
        </View>
      </Press>
      {isReviewMode && suggestionId ? <Press accessibilityRole="button" accessibilityLabel={t('calendar.autoSync.dismissSuggestion')} disabled={dismissPending} onPress={() => onDismiss(suggestionId)} style={{ minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' }}><X size={20} color={paper.fg3} strokeWidth={2} /></Press> : null}
      <Press accessibilityRole="button" accessibilityLabel={t('contextMenu.viewDetails')} accessibilityHint={event.title} accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={{ minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' }}>
        <ChevronDown size={16} strokeWidth={2} color={paper.fg3} accessible={false} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />
      </Press>
    </View>
  )
}
