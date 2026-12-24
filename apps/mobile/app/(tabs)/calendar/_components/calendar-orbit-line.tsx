import { type RefObject } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { getOrbitRest } from '@orbit/shared/chat'
import { prepareChatRequest } from '@orbit/shared/stores'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { buildCalendarOrbitRequest, formatAPIDate, formatCalendarOrbitLine, resolveCalendarOrbitLine, type CalendarMonthDisplayState, type CalendarOrbitLine as CalendarOrbitLineModel } from '@orbit/shared/utils'
import { Press } from '@/components/kit/press'
import { kitType, type AppTokensV2 } from '@/lib/theme'
import { useFlag } from '@/hooks/use-flag'
import { useOffline } from '@/hooks/use-offline'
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
  selectedDayRef: RefObject<View | null>
  tokens: AppTokensV2
}

function shownSpan({ view, weekStart, weekEnd, agendaStart, agendaEnd, rangeModel }: CalendarOrbitLineProps): { from: string; to: string } | null {
  if (view === 'month') return null
  const [from, to] = view === 'week' ? [weekStart, weekEnd] : view === 'agenda' ? [agendaStart, agendaEnd] : [rangeModel.start, rangeModel.end]
  return { from: formatAPIDate(from), to: formatAPIDate(to) }
}

function useCalendarOrbitLine(props: CalendarOrbitLineProps): CalendarOrbitLineModel | null {
  const { view, currentMonth, monthDisplayState, selectedDay, todayKey, displayMonthDayMap, displayRangeDayMap, rangeLoading } = props
  const span = shownSpan(props)
  const entries = (view === 'month' ? displayMonthDayMap : displayRangeDayMap).get(selectedDay) ?? []
  const monthStart = formatAPIDate(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1))
  return resolveCalendarOrbitLine({ view, monthState: monthDisplayState, monthStart, rangeLoading, span, selectedDay, todayKey, entries })
}

function useOrbitRestReason(): string | undefined {
  const { t } = useTranslation()
  const { profile } = useProfile()
  const { isOnline } = useOffline()
  const rest = getOrbitRest({ isOnline, profile })
  return rest ? t(rest) : undefined
}

/** The Orbit line of Calendário: Orbit at 48 and one fact about the selected day or the shown month. A press opens the conversation with that period offered above the composer. With the guided flows off, Calendário has no line. */
export function CalendarOrbitLine(props: Readonly<CalendarOrbitLineProps>) {
  return useFlag('orbit_guided_flows') ? <CalendarOrbitLineRow {...props} /> : null
}

function CalendarOrbitLineRow(props: Readonly<CalendarOrbitLineProps>) {
  const { t, i18n } = useTranslation()
  const line = useCalendarOrbitLine(props)
  const reason = useOrbitRestReason()
  if (!line) return null
  const sentence = line.kind === 'loading' ? null : line
  const text = sentence ? formatCalendarOrbitLine(sentence, i18n.language, t) : t('calendar.loading')
  const openConversation = () => {
    if (!sentence) return
    prepareChatRequest(useChatStore.getState(), buildCalendarOrbitRequest(sentence, i18n.language, t))
    useUIStore.getState().setAstraConversationOpen(true)
  }
  return <View testID="calendar-orbit-line" style={styles.block}>
    <Press accessibilityRole="button" accessibilityLabel={text} accessibilityHint={reason ?? t('todayAstra.openConversation')} accessibilityState={{ disabled: !sentence || Boolean(reason), busy: !sentence }}
      disabled={!sentence || Boolean(reason)} onPress={openConversation} style={styles.press}>
      <Text style={[kitType.note, { color: props.tokens.fg3 }]}>{text}</Text>
    </Press>
    {reason ? <Text testID="calendar-orbit-line-reason" style={[styles.reason, { color: props.tokens.fg3 }]}>{reason}</Text> : null}
  </View>
}

const styles = StyleSheet.create({
  block: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  press: { minHeight: 32, justifyContent: 'center' },
  reason: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 16.8 },
})
