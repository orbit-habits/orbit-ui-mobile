'use client'

import { useMemo } from 'react'
import { useProfile, useHasProAccess } from '@/hooks/use-profile'
import { useOffline } from '@/hooks/use-offline'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import {
  useCalendarAutoSyncState,
  useCalendarSyncSuggestions,
} from '@/hooks/use-calendar-auto-sync'
import { useCalendarEvents } from '@/hooks/use-calendar-events'
import { resolveCalendarSyncStep, type WizardStage } from '@/lib/calendar-sync-state'
import type { CalendarSyncEvent, CalendarSyncSuggestion } from '@orbit/shared'
import {
  calendarImportEventsKey,
  calendarImportVisibleCount,
  isCalendarImportConnected,
  isCalendarSyncEventImportable,
  resolveCalendarImportConnectionStep,
  resolveCalendarImportEvents,
  resolveCalendarImportSelection,
} from '@orbit/shared/utils'

export const EVENTS_PAGE_SIZE = 20

export interface CalendarImportOptions {
  start: 'list' | 'pick'
  reviewMode: boolean
  initialEventId: string | null
}

/** The queries, the events and the selection of the import flow. */
export function useCalendarImportData({ start, reviewMode, initialEventId }: Readonly<CalendarImportOptions>) {
  const { profile } = useProfile()
  const isProUser = useHasProAccess()
  const { isOnline } = useOffline()
  const weekStartDay = profile?.weekStartDay ?? 1
  const startsOnPick = reviewMode || start === 'pick'

  const [wizardStage, setWizardStage] = useAccountScopedState<WizardStage>('browse')
  const [events, setEvents] = useAccountScopedState<CalendarSyncEvent[]>([])
  const [selectedIds, setSelectedIds] = useAccountScopedState<Set<string>>(() => new Set())
  const [previousEventsKey, setPreviousEventsKey] = useAccountScopedState<string | null>(null)
  const [visibleCount, setVisibleCount] = useAccountScopedState(EVENTS_PAGE_SIZE)
  const [pane, setPane] = useAccountScopedState<'list' | 'pick'>(startsOnPick ? 'pick' : 'list')

  const eventsQuery = useCalendarEvents({ enabled: isProUser && !reviewMode, timeZone: profile?.timeZone ?? null })
  const autoSyncStateQuery = useCalendarAutoSyncState({ enabled: isProUser })
  const suggestionsQuery = useCalendarSyncSuggestions({ enabled: isProUser && reviewMode })
  const suggestions: CalendarSyncSuggestion[] = useMemo(() => suggestionsQuery.data ?? [], [suggestionsQuery.data])
  const googleConnected = isCalendarImportConnected(reviewMode, eventsQuery.data?.status, autoSyncStateQuery.data)

  const incomingEvents = useMemo(
    () => resolveCalendarImportEvents(reviewMode, suggestions, eventsQuery.data),
    [reviewMode, suggestions, eventsQuery.data],
  )
  const eventsKey = calendarImportEventsKey(reviewMode, weekStartDay, incomingEvents)
  if (eventsKey !== previousEventsKey) {
    setPreviousEventsKey(eventsKey)
    setEvents(incomingEvents)
    setVisibleCount(calendarImportVisibleCount(incomingEvents, initialEventId, EVENTS_PAGE_SIZE))
    setSelectedIds(resolveCalendarImportSelection(initialEventId, reviewMode, incomingEvents, weekStartDay, selectedIds, previousEventsKey))
  }

  const importableEvents = useMemo(() => events.filter((event) => isCalendarSyncEventImportable(event, weekStartDay)), [events, weekStartDay])
  const allSelected = importableEvents.length > 0 && selectedIds.size === importableEvents.length
  const activeQuery = reviewMode ? suggestionsQuery : eventsQuery
  const resolvedStep = resolveCalendarSyncStep({
    wizardStage, isOnline, isReviewMode: reviewMode,
    isQueryLoading: activeQuery.isLoading, isQueryError: activeQuery.isError,
    eventsStatus: eventsQuery.data?.status, hasLoadedEvents: events.length > 0,
  })
  const step = resolveCalendarImportConnectionStep(
    resolvedStep, autoSyncStateQuery.isLoading, autoSyncStateQuery.isError,
    googleConnected, isOnline, wizardStage === 'browse',
  )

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
    profile, isProUser, isOnline, weekStartDay, startsOnPick,
    wizardStage, setWizardStage, events, selectedIds, visibleCount, setVisibleCount, pane, setPane,
    eventsQuery, autoSyncStateQuery, suggestionsQuery, suggestions, googleConnected, activeQuery,
    importableEvents, allSelected, step, toggleAll, toggleEvent,
  }
}

export type CalendarImportData = ReturnType<typeof useCalendarImportData>
