import { IconButton } from '@/components/ui/icon-button'
import { PersonalText } from '@/components/ui/personal-text'

import { CalendarSyncBoundary } from '@/app/(tabs)/calendar/_components/calendar-sync-boundary'

import { ActionRow } from '@/components/ui/action-row'
import { useCallback, useEffect, useImperativeHandle, useMemo, useState, type ComponentProps, type Ref } from 'react'
import { Platform, Text, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  Check,
  Link as LinkIcon,
  WifiOff,
  ChevronLeft,
  RefreshCw,
  ChevronDown,
} from '@/components/ui/icons'
import { calendarKeys } from '@orbit/shared/query'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import {
  buildCalendarAutoSyncImportRequest,
  buildCalendarSyncImportRequest,
  calendarImportEventsKey,
  calendarImportVisibleCount,
  createHabitsInChunks,
  isCalendarSyncEventImportable,
  isCalendarImportConnected,
  resolveCalendarImportConnectionStep,
  resolveCalendarImportEvents,
  resolveCalendarImportSelection,
  getFriendlyErrorMessage,
  type CalendarSyncEvent,
} from '@orbit/shared/utils'
import { useQueryClient } from '@tanstack/react-query'
import { useProfile } from '@/hooks/use-profile'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import {
  useSetCalendarAutoSync,
  useRunCalendarSyncNow,
  useCalendarAutoSyncState,
  useCalendarSyncSuggestions,
  useDismissCalendarSuggestion,
} from '@/hooks/use-calendar-auto-sync'
import { useCalendarEvents, type CalendarEventsResult } from '@/hooks/use-calendar-events'
import { plural } from '@/lib/plural'
import { startMobileGoogleAuth } from '@/lib/google-auth'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useAccountGeneration, useAccountScopedState } from '@/hooks/use-session-reset'
import { WebBrowserResultType } from 'expo-web-browser'
import { allowGoogleErrorLogin } from '@/lib/google-auth-callback'
import {
  resolveCalendarSyncStep,
  resolveDisplayedErrorMessage,
  type WizardStage,
} from '@/lib/calendar-sync-state'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { useOffline } from '@/hooks/use-offline'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { SectionLabel } from '@/components/ui/section-label'
import { SettingsGroup } from '@/components/ui/settings-group'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { CalendarPickerSection } from '@/components/calendar-sync/calendar-picker-section'
import { CalendarSyncEventRow } from '@/components/calendar-sync/calendar-sync-event-row'
import { SelectAllToggle } from '@/components/calendar-sync/calendar-sync-select-all-toggle'
import { createStyles } from './calendar-import-styles'

const EVENTS_PAGE_SIZE = 20

export interface CalendarImportActionHandle {
  importSelected: () => void
}

export interface CalendarImportActionState {
  count: number
  disabled: boolean
}

function rgbaFromHex(hex: string, alpha: number): string {
  const normalized = hex.replace('#', '')
  const r = Number.parseInt(normalized.slice(0, 2), 16)
  const g = Number.parseInt(normalized.slice(2, 4), 16)
  const b = Number.parseInt(normalized.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

type CalendarEvent = CalendarSyncEvent

interface ImportResult {
  imported: number
  habits: { id: string; title: string }[]
}

// react-doctor-disable-next-line no-giant-component -- Screen orchestration is already decomposed into calendar-sync-* section components; the remaining wizard state + JSX tree is inherently long, and further splitting is a regression-prone refactor with cross-platform parity cost. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export function CalendarImportContent({ reviewMode, initialEventId, onClose, onGoToHabits, actionRef, onActionStateChange, onImported }: Readonly<{ reviewMode: boolean; initialEventId: string | null; onClose: (afterClose?: () => void) => void; onGoToHabits: () => void; actionRef: Ref<CalendarImportActionHandle>; onActionStateChange: (state: CalendarImportActionState | null) => void
  onImported?: (count: number) => void }>) {
  const [firstLineCentre, setFirstLineCentre] = useState(12)
  const router = useRouter()
  const isReviewMode = reviewMode
  const { t, i18n } = useTranslation()
  const { profile, isLoading: isProfileLoading } = useProfile()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const { isOnline } = useOffline()
  const accountGeneration = useAccountGeneration()
  const styles = useMemo(() => createStyles(), [])
  const chipTint = useMemo(
    () => ({ backgroundColor: tokens.bgElev, borderColor: tokens.hairline }),
    [tokens],
  )
  const bulkCreateHabits = useBulkCreateHabits()
  const queryClient = useQueryClient()

  const hasProAccess = profile?.hasProAccess ?? false
  const weekStartDay = profile?.weekStartDay ?? 1

  const setCalendarAutoSync = useSetCalendarAutoSync()
  const runCalendarSyncNow = useRunCalendarSyncNow()
  const autoSyncStateQuery = useCalendarAutoSyncState({ enabled: hasProAccess })
  const suggestionsQuery = useCalendarSyncSuggestions({
    enabled: hasProAccess && isReviewMode,
  })
  const dismissSuggestion = useDismissCalendarSuggestion()

  const suggestions = useMemo(
    () => suggestionsQuery.data ?? [],
    [suggestionsQuery.data],
  )

  const [wizardStage, setWizardStage] = useAccountScopedState<WizardStage>('browse')
  const [events, setEvents] = useAccountScopedState<CalendarEvent[]>([])
  const [selectedIds, setSelectedIds] = useAccountScopedState<Set<string>>(() => initialEventId ? new Set([initialEventId]) : new Set())
  const [actionError, setActionError] = useAccountScopedState<string | null>(null)
  const [errorMessage, setErrorMessage] = useAccountScopedState('')
  const [importResult, setImportResult] = useAccountScopedState<ImportResult | null>(null)
  const [isConnecting, setIsConnecting] = useAccountScopedState(false)
  const [previousEventsKey, setPreviousEventsKey] = useAccountScopedState<string | null>(null)
  const [visibleCount, setVisibleCount] = useAccountScopedState(EVENTS_PAGE_SIZE)

  const eventsQuery = useCalendarEvents({
    enabled: hasProAccess && !isReviewMode && isOnline,
    timeZone: profile?.timeZone ?? null,
  })

  const incomingEvents = useMemo<CalendarEvent[]>(() => {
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

  const selectedEvents = useMemo(
    () => events.filter((event) => selectedIds.has(event.id)),
    [events, selectedIds],
  )

  const selectedCount = selectedIds.size

  useFocusEffect(
    useCallback(() => {
      if (!profile) return

      if (!profile.hasProAccess) return
      if (!isOnline) {
        return
      }

      void queryClient.invalidateQueries({
        queryKey: calendarKeys.autoSyncState(),
      })
      if (isReviewMode) {
        void queryClient.invalidateQueries({
          queryKey: calendarKeys.syncSuggestions(),
        })
        return
      }

      void eventsQuery.refetch()
    }, [eventsQuery, isOnline, isReviewMode, profile, queryClient]),
  )

  const activeQuery = isReviewMode ? suggestionsQuery : eventsQuery
  const resolvedStep = resolveCalendarSyncStep({
    wizardStage,
    isProfileLoading,
    isOnline,
    isReviewMode,
    isQueryLoading: activeQuery.isLoading,
    isQueryError: activeQuery.isError,
    eventsStatus: eventsQuery.data?.status,
  })
  const googleConnected = isCalendarImportConnected(isReviewMode, eventsQuery.data?.status, autoSyncStateQuery.data)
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

  const handleBack = () => onClose()

  const toggleAll = useCallback(() => {
    setSelectedIds(() => {
      if (allSelected) return new Set()
      return new Set(importableEvents.map((event) => event.id))
    })
  }, [allSelected, importableEvents, setSelectedIds])

  const toggleEvent = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }, [setSelectedIds])

  const handleConnect = useCallback(async () => {
    if (!isOnline) {
      return
    }
    if (isConnecting) return

    setActionError(null)
    setIsConnecting(true)
    setErrorMessage('')

    try {
      const result = await startMobileGoogleAuth({
        returnUrl: isReviewMode
          ? '/calendar?mode=review'
          : '/calendar?import=1',
        forceConsent: true,
      })
      if (result.type === WebBrowserResultType.CANCEL || result.type === WebBrowserResultType.DISMISS || result.type === 'denied') return
      if (result.type !== 'success') {
        allowGoogleErrorLogin()
        router.replace('/login?googleError=1')
        return
      }
      if (Platform.OS === 'ios') onClose(() => router.replace('/auth-callback'))
    } catch {
      allowGoogleErrorLogin()
      router.replace('/login?googleError=1')
    } finally {
      setIsConnecting(false)
    }
  }, [isConnecting, isOnline, isReviewMode, onClose, router, setActionError, setErrorMessage, setIsConnecting])

  const handleImportSelected = useCallback(async () => {
    if (!hasProAccess || !isOnline) {
      return
    }
    if (selectedIds.size === 0) return

    setActionError(null)
    setWizardStage('importing')
    setErrorMessage('')

    try {
      const request = isReviewMode
        ? buildCalendarAutoSyncImportRequest(
            suggestions.filter((suggestion) =>
              selectedIds.has(suggestion.event.id),
            ),
            weekStartDay,
          )
        : buildCalendarSyncImportRequest(selectedEvents, weekStartDay)
      const result = await createHabitsInChunks(request.habits, (chunk) => bulkCreateHabits.mutateAsync({ ...request, habits: chunk }))

      const successCount = result.results.filter(
        (item) => item.status === 'Success',
      ).length
      const failedItems = result.results.filter(
        (item) => item.status !== 'Success',
      )

      if (failedItems.length > 0 && successCount === 0) {
        setErrorMessage(
          failedItems
            .map(
              (item) =>
                `${item.title ?? t('common.unknown')}: ${item.error ?? t('common.failed')}`,
            )
            .join(', '),
        )
        setWizardStage('error')
        return
      }

      void queryClient.invalidateQueries({ queryKey: [...calendarKeys.all, 'manual-fetch'] })
      if (isReviewMode) void queryClient.invalidateQueries({ queryKey: calendarKeys.syncSuggestions() })
      if (failedItems.length === 0 && onImported) {
        onImported(successCount)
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

      const habits: { id: string; title: string }[] = []
      for (const item of result.results) {
        if (item.status === 'Success' && item.habitId && item.title) {
          habits.push({ id: item.habitId, title: item.title })
        }
      }
      setImportResult({ imported: successCount, habits })
      setWizardStage('done')
    } catch (err: unknown) {
      setErrorMessage(getFriendlyErrorMessage(err, t, 'calendar.importError', 'generic'))
      setWizardStage('error')
    }
  }, [
    bulkCreateHabits,
    hasProAccess,
    isOnline,
    isReviewMode,
    onImported,
    queryClient,
    selectedEvents,
    selectedIds,
    setErrorMessage,
    setImportResult,
    setWizardStage,
    setActionError,
    suggestions,
    t,
    weekStartDay,
  ])

  useImperativeHandle(actionRef, () => ({ importSelected: () => void handleImportSelected() }), [handleImportSelected])
  useEffect(() => {
    onActionStateChange(hasProAccess && step === 'select' && events.length > 0
      ? { count: selectedCount, disabled: selectedCount === 0 || !isOnline }
      : null)
  }, [hasProAccess, step, events.length, selectedCount, isOnline, accountGeneration, onActionStateChange])
  useEffect(() => () => onActionStateChange(null), [onActionStateChange])

  const handleRetry = useCallback(() => {
    if (!isOnline) {
      return
    }
    setWizardStage('browse')
    setErrorMessage('')
    if (autoSyncStateQuery.isError) {
      void autoSyncStateQuery.refetch()
      return
    }
    if (isReviewMode) {
      void queryClient.invalidateQueries({
        queryKey: calendarKeys.syncSuggestions(),
      })
      return
    }
    void eventsQuery.refetch()
  }, [autoSyncStateQuery, eventsQuery, isOnline, isReviewMode, queryClient, setErrorMessage, setWizardStage])

  const handleDismissSuggestion = useCallback(
    async (suggestionId: string) => {
      const requestAccount = getAccountGeneration()
      setActionError(null)
      try {
        await dismissSuggestion.mutateAsync({ id: suggestionId })
      } catch (err: unknown) {
        if (getAccountGeneration() !== requestAccount) return
        setActionError(getFriendlyErrorMessage(err, t, 'calendar.autoSync.syncFailed', 'textless'))
      }
    },
    [dismissSuggestion, setActionError, t],
  )

  const findSuggestionIdForEvent = useCallback(
    (eventId: string): string | null => {
      const match = suggestions.find((suggestion) => suggestion.event.id === eventId)
      return match?.id ?? null
    },
    [suggestions],
  )

  if (profile && !hasProAccess) return <Text accessibilityLiveRegion="polite" style={{ fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 19.6, color: tokens.fg2 }}>{t('calendar.autoSync.proRequired')}</Text>

  return (
    <View style={{ gap: 24 }}>
      <CalendarImportSyncBoundary enabled={Boolean(profile)} hasProAccess={hasProAccess} isConnected={googleConnected} autoSyncState={autoSyncStateQuery.data}
          onAutoSyncChange={async (enabled) => { await setCalendarAutoSync.mutateAsync({ enabled }) }}
          onSyncNow={async () => { await runCalendarSyncNow.mutateAsync() }}
          tokens={tokens} t={t} locale={i18n.language} timeZone={profile?.timeZone} uses24HourClock={profile?.uses24HourClock}
        />
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ display: actionError ? undefined : 'none', fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 19.6, color: tokens.statusBadText }}>{actionError ?? ''}</Text>
      <OpenedCalendarEventTitle eventId={initialEventId} eventsResult={eventsQuery.data} reviewMode={isReviewMode} enabled={hasProAccess} />
      <CalendarPickerSection
        styles={styles}
        tokens={tokens}
        t={t}
        enabled={hasProAccess && googleConnected && isOnline}
      />
        {(isProfileLoading || step === 'loading') && (
          <View
            style={styles.centerBlock}
            accessibilityLiveRegion="polite"
          >
            <Skeleton variant="settings" rows={2} label={t('calendar.fetchingEvents')} />
          </View>
        )}

        {step === 'not-connected' && !isProfileLoading && (
          <View
            style={styles.centerBlock}
            accessibilityLiveRegion="polite"
            accessibilityLabel={t('calendar.notConnectedTitle')}
          >
            <View
              style={[styles.stateGlyphCircle, { backgroundColor: tokens.bgWell }]}
            >
              <LinkIcon size={24} color={tokens.fg1} strokeWidth={2} />
            </View>
            <Text style={[styles.stateTitle, { color: tokens.fg1 }]}>
              {t('calendar.notConnectedTitle')}
            </Text>
            <Text style={[styles.stateText, { color: tokens.fg3 }]}>
              {t('calendar.notConnectedDesc')}
            </Text>
            {/* eslint-disable-next-line local/max-button-words -- Google's approved sign-in wording is required. */}
            <PillButton
              onClick={() => {
                void handleConnect()
              }}
              disabled={isConnecting}
            >
              {t('auth.signInWithGoogle')}
            </PillButton>
          </View>
        )}

        {step === 'offline' && !isProfileLoading && (
          <View
            style={styles.centerBlock}
            accessibilityLiveRegion="polite"
            accessibilityLabel={t('offline.title')}
          >
            <WifiOff size={24} color={tokens.fg3} strokeWidth={1.5} />
            <Text style={[styles.stateTitle, { color: tokens.fg1 }]}>
              {t('offline.title')}
            </Text>
            <Text style={[styles.stateText, { color: tokens.fg3 }]}>
              {t('offline.description')}
            </Text>
          </View>
        )}

        {step === 'select' && (
          <View>
            {events.length === 0 ? (
              <EmptyState
                title={
                  isReviewMode
                    ? t('calendar.autoSync.reviewModeEmpty')
                    : t('calendar.noEvents')
                }
                action={
                  <IconButton label={t('common.goBack')} onClick={handleBack}><ChevronLeft size={20} strokeWidth={1.5} accessible={false} /></IconButton>
                }
              />
            ) : (
              <>
                <View
                  testID="section-heading-row"
                  style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingBottom: SPACING.s12 }}
                >
                  <View style={{ minWidth: 0, flex: 1, paddingTop: Math.max(0, TOUCH_TARGET_MIN / 2 - firstLineCentre) }}>
                    <Text
                      accessibilityRole="header"
                      onTextLayout={({ nativeEvent }) => {
                        const firstLine = nativeEvent.lines[0]
                        if (firstLine) setFirstLineCentre(firstLine.y + firstLine.height / 2)
                      }}
                      style={{ fontFamily: 'Geist_500Medium', fontSize: 20, lineHeight: 24, letterSpacing: -0.2, fontVariant: ['tabular-nums'], color: tokens.fg1 }}
                    >
                      {plural(t('calendar.eventsFound', { count: events.length }), events.length)}
                    </Text>
                  </View>
                  {importableEvents.length > 0 && (
                    <View style={{ height: Math.max(TOUCH_TARGET_MIN, firstLineCentre * 2), flexShrink: 0, justifyContent: 'center' }}>
                      <SelectAllToggle
                        allSelected={allSelected}
                        onToggle={toggleAll}
                        selectAllLabel={t('calendar.selectAll')}
                        deselectAllLabel={t('calendar.deselectAll')}
                        tokens={tokens}
                        tintStyle={chipTint}
                      />
                    </View>
                  )}
                </View>
                {events.slice(0, visibleCount).map((event) => (
                  <CalendarSyncEventRow
                    key={event.id}
                    event={event}
                    weekStartDay={weekStartDay}
                    selected={selectedIds.has(event.id)}
                    initiallyExpanded={initialEventId === event.id}
                    isReviewMode={isReviewMode}
                    suggestionId={isReviewMode ? findSuggestionIdForEvent(event.id) : null}
                    dismissPending={dismissSuggestion.isPending}
                    styles={styles}
                    tokens={tokens}
                    t={t}
                    onToggle={toggleEvent}
                    onDismiss={(suggestionId) => void handleDismissSuggestion(suggestionId)}
                  />
                ))}
                {events.length > visibleCount ? (
                  <View style={styles.showMoreRow}>
                    <IconButton label={t('calendar.showMore')} onPress={() =>
                        setVisibleCount((count) =>
                          Math.min(count + EVENTS_PAGE_SIZE, events.length),
                        )
                      } accessibilityRole="button"><ChevronDown size={20} strokeWidth={1.5} accessible={false} /></IconButton>
                    <Text style={[styles.showingCountText, { color: tokens.fg3 }]}>
                      {t('calendar.showingCount', {
                        shown: Math.min(visibleCount, events.length),
                        total: events.length,
                      })}
                    </Text>
                  </View>
                ) : null}
              </>
            )}
          </View>
        )}

        {step === 'importing' && (
          <View
            style={styles.centerBlock}
            accessibilityLiveRegion="polite"
          >
            <Skeleton variant="settings" rows={2} label={t('calendar.importing')} />
          </View>
        )}

        {step === 'done' && (
          <>
            <View style={styles.centerBlock}>
              <View
                style={[
                  styles.stateGlyphCircle,
                  { backgroundColor: tokens.bgWell },
                ]}
              >
                <Check size={24} color={tokens.fg1} strokeWidth={2} />
              </View>
              <Text style={[styles.stateTitle, { color: tokens.fg1 }]}>
                {t('calendar.importDone')}
              </Text>
            </View>
            <SectionLabel inset={false}>
              {plural(
                t('calendar.importedCount', { count: importedCount }),
                importedCount,
              )}
            </SectionLabel>
            <SettingsGroup>{importResult?.habits.map((habit) => (
              <ListRow key={habit.id} title={habit.title} textMode="personal" chevron={false} />
            ))}</SettingsGroup>
            <View style={styles.actionPad}>
              <PillButton onClick={onGoToHabits}>
                {t('calendar.goToHabits')}
              </PillButton>
            </View>
          </>
        )}

        {step === 'error' && (
          <View
            style={styles.centerBlock}
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
          >
            <View
              style={[
                styles.stateGlyphCircle,
                { backgroundColor: rgbaFromHex(tokens.statusBad, 0.15) },
              ]}
            >
              <AlertTriangle size={24} color={tokens.statusBad} strokeWidth={2} />
            </View>
            <Text style={[styles.stateTitle, { color: tokens.fg1 }]}>
              {t('calendar.errorTitle')}
            </Text>
            <Text style={[styles.stateText, { color: tokens.fg2 }]}>
              {autoSyncStateQuery.isError ? t('calendar.fetchError') : displayedErrorMessage}
            </Text>
            <View style={styles.errorActions}><ActionRow>
              <IconButton label={t('common.goBack')} onClick={handleBack}><ChevronLeft size={20} strokeWidth={1.5} accessible={false} /></IconButton>
              <IconButton label={t('calendar.retry')} onClick={handleRetry}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>
            </ActionRow></View>
          </View>
        )}

    </View>
  )
}

function CalendarImportSyncBoundary({ enabled, ...props }: Readonly<ComponentProps<typeof CalendarSyncBoundary> & { enabled: boolean }>) {
  return enabled ? <CalendarSyncBoundary {...props} /> : null
}

function OpenedCalendarEventTitle({ eventId, eventsResult, reviewMode, enabled }: Readonly<{ eventId: string | null; eventsResult: CalendarEventsResult | undefined; reviewMode: boolean; enabled: boolean }>) {
  if (!enabled || reviewMode || eventsResult?.status !== 'connected') return null
  const event = eventsResult.events.find((candidate) => candidate.id === eventId)
  if (!event?.isImported) return null
  return <View style={{ minWidth: 0, gap: 8, paddingVertical: SPACING.s24 }}><PersonalText expanded size="base" leading="readable" tone="fg1">{event.title}</PersonalText>{event.calendarName ? <PersonalText expanded size="sm" leading="readable" tone="fg3">{event.calendarName}</PersonalText> : null}</View>
}
