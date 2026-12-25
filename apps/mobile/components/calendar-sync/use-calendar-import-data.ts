import { useCallback, useMemo } from 'react'
import { useFocusEffect } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { calendarKeys } from '@orbit/shared/query'
import {
  calendarImportEventsKey,
  calendarImportVisibleCount,
  isCalendarImportConnected,
  isCalendarSyncEventImportable,
  resolveCalendarImportConnectionStep,
  resolveCalendarImportEvents,
  resolveCalendarImportSelection,
  type CalendarSyncEvent,
} from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'
import { useOffline } from '@/hooks/use-offline'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useCalendarAutoSyncState, useCalendarSyncSuggestions } from '@/hooks/use-calendar-auto-sync'
import { useCalendarEvents } from '@/hooks/use-calendar-events'
import { resolveCalendarSyncStep, type WizardStage } from '@/lib/calendar-sync-state'

export const EVENTS_PAGE_SIZE = 20

export interface CalendarImportOptions {
  start: 'list' | 'pick'
  reviewMode: boolean
  initialEventId: string | null
}

/** The queries, the events and the selection of the import flow. */
export function useCalendarImportData({ start, reviewMode, initialEventId }: Readonly<CalendarImportOptions>) {
  const { profile, isLoading: isProfileLoading } = useProfile()
  const { isOnline } = useOffline()
  const queryClient = useQueryClient()
  const hasProAccess = profile?.hasProAccess ?? false
  const weekStartDay = profile?.weekStartDay ?? 1
  const startsOnPick = reviewMode || start === 'pick'

  const autoSyncStateQuery = useCalendarAutoSyncState({ enabled: hasProAccess })
  const suggestionsQuery = useCalendarSyncSuggestions({ enabled: hasProAccess && reviewMode })
  const suggestions = useMemo(() => suggestionsQuery.data ?? [], [suggestionsQuery.data])
  const eventsQuery = useCalendarEvents({ enabled: hasProAccess && !reviewMode && isOnline, timeZone: profile?.timeZone ?? null })
  const { refetch: refetchEvents } = eventsQuery

  const [wizardStage, setWizardStage] = useAccountScopedState<WizardStage>('browse')
  const [events, setEvents] = useAccountScopedState<CalendarSyncEvent[]>([])
  const [selectedIds, setSelectedIds] = useAccountScopedState<Set<string>>(() => (initialEventId ? new Set([initialEventId]) : new Set()))
  const [previousEventsKey, setPreviousEventsKey] = useAccountScopedState<string | null>(null)
  const [visibleCount, setVisibleCount] = useAccountScopedState(EVENTS_PAGE_SIZE)
  const [pane, setPane] = useAccountScopedState<'list' | 'pick'>(startsOnPick ? 'pick' : 'list')

  const incomingEvents = useMemo(() => resolveCalendarImportEvents(reviewMode, suggestions, eventsQuery.data), [reviewMode, suggestions, eventsQuery.data])
  const eventsKey = calendarImportEventsKey(reviewMode, weekStartDay, incomingEvents)
  if (eventsKey !== previousEventsKey) {
    setPreviousEventsKey(eventsKey)
    setEvents(incomingEvents)
    setVisibleCount(calendarImportVisibleCount(incomingEvents, initialEventId, EVENTS_PAGE_SIZE))
    setSelectedIds(resolveCalendarImportSelection(initialEventId, reviewMode, incomingEvents, weekStartDay, selectedIds, previousEventsKey))
  }

  const importableEvents = useMemo(() => events.filter((event) => isCalendarSyncEventImportable(event, weekStartDay)), [events, weekStartDay])
  const allSelected = importableEvents.length > 0 && selectedIds.size === importableEvents.length
  const selectedEvents = useMemo(() => events.filter((event) => selectedIds.has(event.id)), [events, selectedIds])

  const { refetch: refetchEvents } = eventsQuery
  useFocusEffect(
    useCallback(() => {
      if (!hasProAccess || !isOnline) return
      void queryClient.invalidateQueries({ queryKey: calendarKeys.autoSyncState() })
      if (reviewMode) void queryClient.invalidateQueries({ queryKey: calendarKeys.syncSuggestions() })
      else void refetchEvents()
    }, [hasProAccess, isOnline, queryClient, refetchEvents, reviewMode]),
  )

  const activeQuery = reviewMode ? suggestionsQuery : eventsQuery
  const googleConnected = isCalendarImportConnected(reviewMode, eventsQuery.data?.status, autoSyncStateQuery.data)
  const resolvedStep = resolveCalendarSyncStep({
    wizardStage, isProfileLoading, isOnline, isReviewMode: reviewMode,
    isQueryLoading: activeQuery.isLoading, isQueryError: activeQuery.isError, eventsStatus: eventsQuery.data?.status,
  })
  const step = resolveCalendarImportConnectionStep(resolvedStep, autoSyncStateQuery.isLoading, autoSyncStateQuery.isError, googleConnected, isOnline, wizardStage === 'browse')

  function toggleAll() {
    setSelectedIds(allSelected ? new Set() : new Set(importableEvents.map((event) => event.id)))
  }

  function toggleEvent(id: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return {
    profile, isProfileLoading, hasProAccess, isOnline, weekStartDay, startsOnPick,
    wizardStage, setWizardStage, events, selectedIds, selectedEvents, visibleCount, setVisibleCount, pane, setPane,
    eventsQuery, autoSyncStateQuery, suggestionsQuery, suggestions, googleConnected, activeQuery,
    importableEvents, allSelected, step, toggleAll, toggleEvent,
  }
}

export type CalendarImportData = ReturnType<typeof useCalendarImportData>
