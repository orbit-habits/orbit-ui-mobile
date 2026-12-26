import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { useChatNavigation } from '@/hooks/use-chat-navigation'
import { Text, View } from 'react-native'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { liveBlockState, calendarBlockErrorKey } from '@orbit/shared/chat/live-block-state'
import type { CalendarCard as CalendarCardData } from '@orbit/shared/types/chat'
import type { BlockFrameItem } from '@orbit/shared/contracts/blocks'
import { EventRow } from '@/components/dates/event-row'
import { BlockFrame } from './read-block-frame'
import { ReadBlockError } from './read-block-error'
import { IconButton } from '@/components/ui/icon-button'
import { Plus, RefreshCw } from '@/components/ui/icons'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useProfile } from '@/hooks/use-profile'
import { useCalendars } from '@/hooks/use-calendars'
import { useCalendarEvents } from '@/hooks/use-calendar-events'

function CalendarBlockError({ errorKey, ...read }: Readonly<{ errorKey: string | null }> & ComponentProps<typeof ReadBlockError>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  if (errorKey === null) return null
  if (errorKey === 'chat.liveBlock.error') return <ReadBlockError {...read} />
  return <Text accessibilityRole="alert" style={{ color: tokens.statusBadText, fontSize: 14 }}>{t(errorKey)}</Text>
}

export function CalendarCard({ calendarCard }: Readonly<{ calendarCard: CalendarCardData }>) {
  const { t } = useTranslation()
  const { displayClock } = useTimeFormat()
  const navigate = useChatNavigation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { profile } = useProfile()
  const hasProAccess = profile?.hasProAccess ?? false
  const calendars = useCalendars({ enabled: hasProAccess })
  const eventsQuery = useCalendarEvents({ enabled: hasProAccess, timeZone: profile?.timeZone ?? null })
  const liveEvents = eventsQuery.data?.status === 'connected' ? eventsQuery.data.events : undefined
  const notConnected = eventsQuery.data?.status === 'not-connected'
  const syncFailed = calendarCard.sync?.enabled === true && calendarCard.sync.status !== 'Idle'
  const missing = liveEvents != null && calendarCard.events.some((event) => event.id != null && !liveEvents.some((live) => live.id === event.id))
  const errorKey = calendarBlockErrorKey(eventsQuery.isError, notConnected, calendarCard.sync)
  const reconnectRequired = errorKey === 'chat.calendarCard.syncState.ReconnectRequired'
  const frameState = liveBlockState(eventsQuery, { failed: errorKey !== null, stale: missing, staleMessage: t('chat.liveBlock.stale'), onRefresh: () => { void eventsQuery.refetch() } })
  const items: BlockFrameItem[] = calendarCard.events.map((event, index) => {
    const eventId = event.id
    const title = event.title
    const allDay = event.isAllDay
    const source = (calendars.data?.length ?? 0) > 1 ? event.calendarName ?? undefined : undefined
    const timing = allDay ? { allDayLabel: t('chat.calendarCard.allDay') } : { time: displayClock(event.start) }
    return { id: eventId ?? `event-${index}`, wrapLabel: true, label: <EventRow title={title} {...timing} source={source}
      action={eventId ? <IconButton label={t('chat.calendarCard.makeHabit', { title })} disabled={reconnectRequired || eventsQuery.isError || missing} onClick={() => navigate({ pathname: '/calendar', params: { import: '1', event: eventId } })}><Plus size={20}  /></IconButton> : null} /> }
  })
  if (calendarCard.sync) {
    const failed = syncFailed
    items.push({ id: 'sync', label: t('chat.calendarCard.sync'),
      meta: failed ? undefined : t(calendarCard.sync.enabled ? `chat.calendarCard.syncState.${calendarCard.sync.status}` : 'chat.calendarCard.syncState.disabled'),
      ...(failed ? { status: 'failed' as const, statusLabel: t(`chat.calendarCard.syncState.${calendarCard.sync.status}`) } : {}),
    })
  }
  if (!hasProAccess) return null
  return <View style={{ width: '100%' }}>
    <BlockFrame {...frameState} title={t('chat.calendarCard.title')} count={calendarCard.events.length} items={items}
      body={calendarCard.events.length === 0 ? <Text style={{ color: tokens.fg3, fontSize: 14 }}>{t('chat.calendarCard.empty')}</Text> : undefined}
      actions={<>{reconnectRequired ? <IconButton label={t('chat.calendarCard.open')} onClick={() => navigate({ pathname: '/calendar', params: { import: '1' } })}><RefreshCw size={20} accessible={false} /></IconButton> : null}<CalendarBlockError errorKey={errorKey} query={eventsQuery} state={frameState.state} /></>} />
  </View>
}
