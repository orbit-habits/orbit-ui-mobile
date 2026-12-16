'use client'

import { IconButton } from '@/components/ui/icon-button'

import { SPACING } from '@orbit/shared/theme'

import { PersonalText } from '@/components/ui/personal-text'

import { CalendarSyncBoundary } from '@/components/calendar/calendar-sync-boundary'

import { ActionRow } from '@/components/ui/action-row'

import { useEffect, useMemo, useImperativeHandle, type ComponentProps, type Ref } from 'react'
import {
  Check,
  Link as LinkIcon,
  AlertTriangle,
  ChevronLeft,
  ChevronDown,
  RefreshCw,
} from '@/components/ui/icons'
import { useQueryClient } from '@tanstack/react-query'
import { PillButton } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import { ListRow } from '@/components/ui/list-row'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations } from 'next-intl'
import { plural } from '@/lib/plural'
import { useProfile, useHasProAccess } from '@/hooks/use-profile'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import { useOffline } from '@/hooks/use-offline'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { useAccountGeneration, useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import {
  useSetCalendarAutoSync,
  useRunCalendarSyncNow,
  useCalendarAutoSyncState,
  useCalendarSyncSuggestions,
  useDismissCalendarSuggestion,
} from '@/hooks/use-calendar-auto-sync'
import { useCalendarEvents, type CalendarEventsResult } from '@/hooks/use-calendar-events'
import {
  resolveCalendarSyncStep,
  resolveDisplayedErrorMessage,
  type WizardStage,
} from '@/lib/calendar-sync-state'
import { CalendarPickerSection } from './calendar-picker-section'
import { CalendarSyncEventRow } from './calendar-sync-event-row'
import { SelectAllToggle } from './select-all-toggle'
import { connectGoogle } from './connect-google'
import type { CalendarSyncEvent, CalendarSyncSuggestion } from '@orbit/shared'
import { calendarKeys } from '@orbit/shared/query'
import {
  buildCalendarAutoSyncImportRequest,
  buildCalendarSyncImportRequest,
  calendarImportEventsKey,
  calendarImportVisibleCount,
  getFriendlyErrorMessage,
  isCalendarSyncEventImportable,
  isCalendarImportConnected,
  resolveCalendarImportConnectionStep,
  resolveCalendarImportEvents,
  resolveCalendarImportSelection,
} from '@orbit/shared/utils'

interface ImportResult {
  imported: number
  habits: { id: string; title: string }[]
}

const EVENTS_PAGE_SIZE = 20

export interface CalendarImportActionHandle {
  importSelected: () => void
}

export interface CalendarImportActionState {
  count: number
  disabled: boolean
}

type CalendarEvent = CalendarSyncEvent

export function CalendarImportContent({ reviewMode, initialEventId, onClose, onGoToHabits, actionRef, onActionStateChange, onImported }: Readonly<{ reviewMode: boolean; initialEventId: string | null; onClose: () => void; onGoToHabits: () => void; actionRef: Ref<CalendarImportActionHandle>; onActionStateChange: (state: CalendarImportActionState | null) => void
  onImported?: (count: number) => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { profile } = useProfile()
  const hasProAccess = useHasProAccess()
  const bulkCreateHabits = useBulkCreateHabits()
  const queryClient = useQueryClient()
  const { isOnline } = useOffline()
  const accountGeneration = useAccountGeneration()

  const isReviewMode = reviewMode
  const isProUser = hasProAccess
  const weekStartDay = profile?.weekStartDay ?? 1

  const [wizardStage, setWizardStage] = useAccountScopedState<WizardStage>('browse')
  const [events, setEvents] = useAccountScopedState<CalendarEvent[]>([])
  const [selectedIds, setSelectedIds] = useAccountScopedState<Set<string>>(() => new Set())
  const [actionError, setActionError] = useAccountScopedState<string | null>(null)
  const [errorMessage, setErrorMessage] = useAccountScopedState('')
  const [importResult, setImportResult] = useAccountScopedState<ImportResult | null>(null)
  const [isConnecting, setIsConnecting] = useAccountScopedState(false)
  const [previousEventsKey, setPreviousEventsKey] = useAccountScopedState<string | null>(null)
  const [visibleCount, setVisibleCount] = useAccountScopedState(EVENTS_PAGE_SIZE)

  const eventsQuery = useCalendarEvents({
    enabled: isProUser && !isReviewMode,
    timeZone: profile?.timeZone ?? null,
  })
  const setCalendarAutoSync = useSetCalendarAutoSync()
  const runCalendarSyncNow = useRunCalendarSyncNow()
  const autoSyncStateQuery = useCalendarAutoSyncState({ enabled: isProUser })
  const googleConnected = isCalendarImportConnected(isReviewMode, eventsQuery.data?.status, autoSyncStateQuery.data)
  const suggestionsQuery = useCalendarSyncSuggestions({ enabled: isProUser && isReviewMode })
  const dismissSuggestion = useDismissCalendarSuggestion()
  const suggestions: CalendarSyncSuggestion[] = useMemo(
    () => suggestionsQuery.data ?? [],
    [suggestionsQuery.data],
  )

  const incomingEvents: CalendarEvent[] = useMemo(() => {
    return resolveCalendarImportEvents(isReviewMode, suggestions, eventsQuery.data)
  }, [isReviewMode, suggestions, eventsQuery.data])

  const eventsKey = calendarImportEventsKey(isReviewMode, weekStartDay, incomingEvents)
  if (eventsKey !== previousEventsKey) {
    setPreviousEventsKey(eventsKey)
    setEvents(incomingEvents)
    setVisibleCount(calendarImportVisibleCount(incomingEvents, initialEventId, EVENTS_PAGE_SIZE))
    setSelectedIds(resolveCalendarImportSelection(
      initialEventId, isReviewMode, incomingEvents, weekStartDay, selectedIds, previousEventsKey,
    ))
  }

  const importableEvents = useMemo(
    () => events.filter((event) => isCalendarSyncEventImportable(event, weekStartDay)),
    [events, weekStartDay],
  )
  const allSelected =
    importableEvents.length > 0 && selectedIds.size === importableEvents.length

  const activeQuery = isReviewMode ? suggestionsQuery : eventsQuery
  const resolvedStep = resolveCalendarSyncStep({
    wizardStage,
    isOnline,
    isReviewMode,
    isQueryLoading: activeQuery.isLoading,
    isQueryError: activeQuery.isError,
    eventsStatus: eventsQuery.data?.status,
    hasLoadedEvents: events.length > 0,
  })
  const step = resolveCalendarImportConnectionStep(
    resolvedStep, autoSyncStateQuery.isLoading, autoSyncStateQuery.isError,
    googleConnected, isOnline, wizardStage === 'browse',
  )

  const displayedErrorMessage = resolveDisplayedErrorMessage({
    wizardStage,
    errorMessage,
    isQueryError: activeQuery.isError,
    queryError: activeQuery.error,
    translate: t,
  })

  const importedCount = importResult?.imported ?? 0

  function toggleAll() {
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(importableEvents.map((event) => event.id)))
    }
  }

  function toggleEvent(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  async function handleDismissSuggestion(suggestionId: string) {
    if (!isOnline) return
    const requestAccount = getAccountGeneration()
    setActionError(null)
    try {
      await dismissSuggestion.mutateAsync({ id: suggestionId })
    } catch (err: unknown) {
      if (getAccountGeneration() !== requestAccount) return
      setActionError(getFriendlyErrorMessage(err, t, 'calendar.autoSync.syncFailed', 'textless'))
    }
  }

  async function handleConnect() {
    if (!isOnline || isConnecting) return
    const requestAccount = getAccountGeneration()
    setActionError(null)
    setIsConnecting(true)
    try {
      await connectGoogle(isReviewMode)
    } catch {
      if (getAccountGeneration() !== requestAccount) return
      setActionError(t('auth.googleError'))
    } finally {
      if (getAccountGeneration() === requestAccount) setIsConnecting(false)
    }
  }

  function importSelected() {
    if (!isProUser || !isOnline) return
    if (selectedIds.size === 0) return
    const importAccount = getAccountGeneration()
    setActionError(null)
    setWizardStage('importing')

    try {
      const habits = isReviewMode
        ? buildCalendarAutoSyncImportRequest(
            suggestions.filter((s) => selectedIds.has(s.event.id)),
            weekStartDay,
          ).habits
        : buildCalendarSyncImportRequest(events.filter((e) => selectedIds.has(e.id)), weekStartDay).habits

      bulkCreateHabits.mutate(
        { habits },
        {
          onSuccess: (result) => {
            if (getAccountGeneration() !== importAccount) return
            const successCount = result.results.filter((r) => r.status === 'Success').length
            const failedItems = result.results.filter((r) => r.status !== 'Success')
            if (failedItems.length > 0 && successCount === 0) {
              setErrorMessage(failedItems.map((f) => `${f.title ?? t('common.unknown')}: ${f.error ?? t('common.failed')}`).join(', '))
              setWizardStage('error')
              return
            }
            if (failedItems.length > 0) {
              setActionError(
                plural(
                  t('calendar.importPartialFailure', { count: failedItems.length }),
                  failedItems.length,
                ),
              )
            }
            void queryClient.invalidateQueries({ queryKey: [...calendarKeys.all, 'manual-fetch'] })
            if (isReviewMode) void queryClient.invalidateQueries({ queryKey: calendarKeys.syncSuggestions() })
            if (failedItems.length === 0 && onImported) {
              onImported(successCount)
              return
            }
            setImportResult({
              imported: successCount,
              habits: result.results.reduce<{ id: string; title: string }[]>((accumulator, item) => {
                if (item.status === 'Success' && item.habitId && item.title) {
                  accumulator.push({ id: item.habitId, title: item.title })
                }
                return accumulator
              }, []),
            })
            setWizardStage('done')
          },
          onError: (err: unknown) => {
            if (getAccountGeneration() !== importAccount) return
            setErrorMessage(getFriendlyErrorMessage(err, t, 'calendar.importError', 'generic'))
            setWizardStage('error')
          },
        },
      )
    } catch (err: unknown) {
      if (getAccountGeneration() !== importAccount) return
      setErrorMessage(getFriendlyErrorMessage(err, t, 'calendar.importError', 'generic'))
      setWizardStage('error')
    }
  }

  useImperativeHandle(actionRef, () => ({ importSelected }))
  useEffect(() => {
    onActionStateChange(isProUser && step === 'select' && events.length > 0
      ? { count: selectedIds.size, disabled: selectedIds.size === 0 || !isOnline }
      : null)
  }, [isProUser, step, events.length, selectedIds.size, isOnline, accountGeneration, onActionStateChange])
  useEffect(() => () => onActionStateChange(null), [onActionStateChange])

  function handleRetry() {
    setWizardStage('browse')
    if (autoSyncStateQuery.isError) {
      void autoSyncStateQuery.refetch()
      return
    }
    if (isReviewMode) {
      void suggestionsQuery.refetch()
    } else {
      void eventsQuery.refetch()
    }
  }

  function findSuggestionIdForEvent(eventId: string): string | null {
    const match = suggestions.find((s) => s.event.id === eventId)
    return match?.id ?? null
  }

  if (profile && !isProUser) return <p role="status" className="m-0 text-sm text-[var(--fg-2)]">{t('calendar.autoSync.proRequired')}</p>

  return (
    <div className="flex flex-col">
      <div className="flex min-h-0 flex-col gap-6">
        <CalendarImportSyncBoundary enabled={Boolean(profile)} hasProAccess={isProUser} isConnected={googleConnected} locale={locale} timeZone={profile?.timeZone} uses24HourClock={profile?.uses24HourClock} autoSyncState={autoSyncStateQuery.data}
          onAutoSyncChange={async (enabled) => { await setCalendarAutoSync.mutateAsync({ enabled }) }}
          onSyncNow={async () => { await runCalendarSyncNow.mutateAsync() }}
        />
      <p role="alert" hidden={!actionError} className="m-0 text-sm text-[var(--status-bad-text)]">{actionError ?? ''}</p>
      <OpenedCalendarEventTitle eventId={initialEventId} eventsResult={eventsQuery.data} reviewMode={isReviewMode} enabled={isProUser} />
        <CalendarPickerSection enabled={hasProAccess && googleConnected && isOnline} />
        <div>
      {step === 'loading' && (
        <div className="flex flex-col items-center justify-center gap-4 pt-12" role="status" aria-live="polite">
          <Skeleton variant="settings" rows={2} label={t('calendar.fetchingEvents')} />
        </div>
      )}

      {step === 'offline' && (
        <div className="pt-6">
          <OfflineRefusal icon="calendar" title={t('offline.calendar.title')} reason={t('offline.calendar.reason')} />
        </div>
      )}

      {step === 'not-connected' && (
        <div className="flex flex-col items-center justify-center gap-4 pt-12" role="status" aria-live="polite">
          <div
            className="flex items-center justify-center rounded-full"
            style={{
              width: 64,
              height: 64,
              background: 'var(--bg-well)',
            }}
          >
            <LinkIcon className="size-7 text-[var(--fg-1)]" strokeWidth={2} />
          </div>
          <div className="text-center">
            <h2
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 17,
                fontWeight: 500,
                color: 'var(--fg-1)',
                marginBottom: SPACING.s4,
              }}
            >
              {t('calendar.notConnectedTitle')}
            </h2>
            <p
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 14,
                lineHeight: 1.5,
                color: 'var(--fg-3)',
              }}
            >
              {t('calendar.notConnectedDesc')}
            </p>
          </div>
          {/* eslint-disable-next-line local/max-button-words -- Google's approved sign-in wording is required. */}
          <PillButton
            onClick={() => {
              void handleConnect()
            }}
            disabled={isConnecting}
          >
            {t('auth.signInWithGoogle')}
          </PillButton>
        </div>
      )}

      {step === 'select' && (
        <div>
          {events.length === 0 ? (
            <EmptyState
              title={
                isReviewMode ? t('calendar.autoSync.reviewModeEmpty') : t('calendar.noEvents')
              }
              action={
                <IconButton label={t('common.goBack')} onClick={onClose}><ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
              }
            />
          ) : (
            <>
              <div
                data-testid="section-heading-row"
                className="flex items-start gap-2 pb-3 font-sans text-[20px] leading-[1.2]"
              >
                <h2 className="min-w-0 flex-1 font-medium tabular-nums text-balance tracking-[-0.01em] text-[var(--fg-1)]">
                  {plural(t('calendar.eventsFound', { count: events.length }), events.length)}
                </h2>
                {importableEvents.length > 0 && (
                  <div className="flex h-[1lh] shrink-0 items-center">
                    <SelectAllToggle
                      allSelected={allSelected}
                      onToggle={toggleAll}
                      selectAllLabel={t('calendar.selectAll')}
                      deselectAllLabel={t('calendar.deselectAll')}
                    />
                  </div>
                )}
              </div>

              <div>
                {events.slice(0, visibleCount).map((event) => (
                  <CalendarSyncEventRow
                    key={event.id}
                    event={event}
                    weekStartDay={weekStartDay}
                    selected={selectedIds.has(event.id)}
                    initiallyExpanded={initialEventId === event.id}
                    isReviewMode={isReviewMode}
                    suggestionId={isReviewMode ? findSuggestionIdForEvent(event.id) : null}
                    dismissPending={dismissSuggestion.isPending || !isOnline}
                    onToggle={toggleEvent}
                    onDismiss={(suggestionId) => void handleDismissSuggestion(suggestionId)}
                    t={t}
                  />
                ))}
              </div>

              {events.length > visibleCount && (
                <div
                  className="flex flex-col items-center"
                  style={{ gap: 8, paddingTop: SPACING.s12 }}
                >
                  <IconButton label={t('calendar.showMore')} onClick={() =>
                      setVisibleCount((count) =>
                        Math.min(count + EVENTS_PAGE_SIZE, events.length),
                      )
                    }><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 12,
                      color: 'var(--fg-3)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {t('calendar.showingCount', {
                      shown: Math.min(visibleCount, events.length),
                      total: events.length,
                    })}
                  </span>
                </div>
              )}

              <div role="status" style={{ paddingTop: !isOnline ? SPACING.s16 : undefined }}>
                {!isOnline ? <OfflineRefusal icon="calendar" title={t('offline.calendar.title')} reason={t('offline.calendar.reason')} /> : null}
              </div>
            </>
          )}
        </div>
      )}

      {step === 'importing' && (
        <div className="flex flex-col items-center justify-center gap-4 pt-12" role="status" aria-live="polite">
          <Skeleton variant="settings" rows={2} label={t('calendar.importing')} />
        </div>
      )}

      {step === 'done' && (
        <div className="flex flex-col items-center justify-center gap-6 pt-12" role="status" aria-live="polite">
          <div
            className="flex items-center justify-center rounded-full"
            style={{
              width: 64,
              height: 64,
              background: 'var(--bg-well)',
            }}
          >
            <Check className="size-8 text-[var(--fg-1)]" strokeWidth={2} />
          </div>
          <div className="text-center">
            <h2
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 17,
                fontWeight: 500,
                color: 'var(--fg-1)',
                marginBottom: SPACING.s4,
              }}
            >
              {t('calendar.importDone')}
            </h2>
            <p
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 14,
                color: 'var(--fg-2)',
              }}
            >
              {plural(t('calendar.importedCount', { count: importedCount }), importedCount)}
            </p>
          </div>
          {importResult && importResult.habits.length > 0 && (
            <div className="w-full">
              <SettingsGroup>{importResult.habits.map((habit) => (
                <ListRow key={habit.id} title={habit.title} textMode="personal" chevron={false} />
              ))}</SettingsGroup>
            </div>
          )}
          <PillButton onClick={onGoToHabits}>
            {t('calendar.goToHabits')}
          </PillButton>
        </div>
      )}

      {step === 'error' && (
        <div className="flex flex-col items-center justify-center gap-6 pt-12" role="alert" aria-live="assertive">
          <div
            className="flex items-center justify-center rounded-full"
            style={{
              width: 64,
              height: 64,
              background: 'color-mix(in srgb, var(--status-bad) 15%, transparent)',
            }}
          >
            <AlertTriangle className="size-8 text-[var(--status-bad)]" strokeWidth={2} />
          </div>
          <div className="text-center">
            <h2
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 17,
                fontWeight: 500,
                color: 'var(--fg-1)',
                marginBottom: SPACING.s4,
              }}
            >
              {t('calendar.errorTitle')}
            </h2>
            <p
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 14,
                lineHeight: 1.5,
                color: 'var(--fg-2)',
              }}
            >
              {autoSyncStateQuery.isError ? t('calendar.fetchError') : displayedErrorMessage}
            </p>
          </div>
          <div className="flex gap-3"><ActionRow>
            <IconButton label={t('common.goBack')} onClick={onClose}><ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
            <IconButton label={t('calendar.retry')} onClick={handleRetry}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
          </ActionRow></div>
        </div>
      )}
        </div>
      </div>
    </div>
  )
}

function CalendarImportSyncBoundary({ enabled, ...props }: Readonly<ComponentProps<typeof CalendarSyncBoundary> & { enabled: boolean }>) {
  return enabled ? <CalendarSyncBoundary {...props} /> : null
}

function OpenedCalendarEventTitle({ eventId, eventsResult, reviewMode, enabled }: Readonly<{ eventId: string | null; eventsResult: CalendarEventsResult | undefined; reviewMode: boolean; enabled: boolean }>) {
  if (!enabled || reviewMode || eventsResult?.status !== 'connected') return null
  const event = eventsResult.events.find((candidate) => candidate.id === eventId)
  if (!event?.isImported) return null
  return <div className="flex min-w-0 flex-col gap-2 py-6"><PersonalText expanded size="base" tone="fg1">{event.title}</PersonalText>{event.calendarName ? <PersonalText expanded size="sm" tone="fg3">{event.calendarName}</PersonalText> : null}</div>
}
