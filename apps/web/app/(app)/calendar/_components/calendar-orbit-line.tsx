'use client'

import { useLocale, useTranslations } from 'next-intl'
import { getOrbitRest } from '@orbit/shared/chat'
import { prepareChatRequest } from '@orbit/shared/stores'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { buildCalendarOrbitRequest, formatAPIDate, formatCalendarOrbitLine, resolveCalendarOrbitLine, type CalendarMonthDisplayState, type CalendarOrbitLine as CalendarOrbitLineModel } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

export interface CalendarOrbitLineProps {
  view: CalendarView
  currentMonth: Date
  monthDisplayState: CalendarMonthDisplayState
  selectedDay: string
  todayKey: string
  displayMonthDayMap: Map<string, CalendarDayEntry[]>
  displayRangeDayMap: Map<string, CalendarDayEntry[]>
  rangeLoading: boolean
  weekStart: Date
  weekEnd: Date
  agendaStart: Date
  agendaEnd: Date
  rangeModel: { start: Date; end: Date }
  isOnline: boolean
}

function shownSpan({ view, weekStart, weekEnd, agendaStart, agendaEnd, rangeModel }: CalendarOrbitLineProps): { from: string; to: string } | null {
  if (view === 'month') return null
  const [from, to] = view === 'week' ? [weekStart, weekEnd] : view === 'agenda' ? [agendaStart, agendaEnd] : [rangeModel.start, rangeModel.end]
  return { from: formatAPIDate(from), to: formatAPIDate(to) }
}

function useCalendarOrbitModel(props: CalendarOrbitLineProps): { line: CalendarOrbitLineModel | null; page: string } {
  const { view, currentMonth, monthDisplayState, selectedDay, todayKey, displayMonthDayMap, displayRangeDayMap, rangeLoading } = props
  const span = shownSpan(props)
  const entries = (view === 'month' ? displayMonthDayMap : displayRangeDayMap).get(selectedDay) ?? []
  const monthStart = formatAPIDate(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1))
  const line = resolveCalendarOrbitLine({ view, monthState: monthDisplayState, monthStart, rangeLoading, span, selectedDay, todayKey, entries })
  return { line, page: span?.from ?? monthStart }
}

function useOrbitRest(isOnline: boolean) {
  const t = useTranslations()
  const { profile } = useProfile()
  const rest = getOrbitRest({ isOnline, profile })
  return { reason: rest ? t(rest) : undefined, mascotState: rest ? 'descansando' as const : 'parado' as const }
}

/** The line of Orbit under the name of the period: one fact about the chosen day or the shown month. A press opens the conversation with that period offered above the composer. */
export function CalendarOrbitLine(props: Readonly<CalendarOrbitLineProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const { line } = useCalendarOrbitModel(props)
  const { reason } = useOrbitRest(props.isOnline)
  if (!line || line.kind === 'loading') return null
  const openConversation = () => {
    prepareChatRequest(useChatStore.getState(), buildCalendarOrbitRequest(line, locale, t))
    useUIStore.getState().setAstraConversationOpen(true)
  }
  return <div data-testid="calendar-orbit-line" className="sr-only focus-within:not-sr-only" style={{ padding: '0 var(--screen-margin)' }}>
    <button type="button" className="k-cap" style={{ margin: 0, textAlign: 'start' }} disabled={Boolean(reason)} title={reason ?? t('todayAstra.openConversation')} onClick={openConversation}>{formatCalendarOrbitLine(line, locale, t)}</button>
  </div>
}
