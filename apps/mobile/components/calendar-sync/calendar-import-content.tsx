import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { SPACING } from '@orbit/shared/theme'
import { BackHandler, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { Caption, ErrorText } from '@/components/kit/words'
import { PersonalText } from '@/components/ui/personal-text'
import { CalendarSyncBoundary } from '@/app/(tabs)/calendar/_components/calendar-sync-boundary'
import { SettingsGroup } from '@/components/ui/settings-group'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { plural } from '@/lib/plural'
import type { CalendarEventsResult } from '@/hooks/use-calendar-events'
import { useSetCalendarAutoSync, useRunCalendarSyncNow } from '@/hooks/use-calendar-auto-sync'
import { CalendarPickerSection } from '@/components/calendar-sync/calendar-picker-section'
import { CalendarSyncEventRow } from '@/components/calendar-sync/calendar-sync-event-row'
import { EVENTS_PAGE_SIZE, useCalendarImportData, type CalendarImportData } from './use-calendar-import-data'
import { useCalendarImportActions, type CalendarImportActions } from './use-calendar-import-actions'

type Translate = ReturnType<typeof useTranslation>['t']
type Scene = NonNullable<ComponentProps<typeof MomentScreen>['scene']>

const sky = (state: 'join' | 'cut'): Scene => ({ act: 'chain', options: { target: 'sky', state, size: 0.95 } })

interface ImportProps {
  data: CalendarImportData
  actions: CalendarImportActions
  t: Translate
  back: (tools?: ReactNode) => ReactNode
  alert: ReactNode
}

type ScreenProps = ImportProps & { reviewMode: boolean; initialEventId: string | null; onClose: (afterClose?: () => void) => void; onGoToHabits: () => void; onViewPro?: () => void }

export function CalendarImportContent({ reviewMode, initialEventId, onClose, onGoToHabits, onViewPro, start = 'pick' }: Readonly<{ start?: 'list' | 'pick'; reviewMode: boolean; initialEventId: string | null; onClose: (afterClose?: () => void) => void; onGoToHabits: () => void; onViewPro?: () => void }>) {
  const { t } = useTranslation()
  const data = useCalendarImportData({ start, reviewMode, initialEventId })
  const actions = useCalendarImportActions(data, reviewMode, onClose)
  const leave = data.pane === 'pick' && !data.startsOnPick ? () => data.setPane('list') : () => onClose()
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { leave(); return true })
    return () => subscription.remove()
  })
  const back = (tools?: ReactNode) => <TopBar onBack={leave} backLabel={t('common.goBack')} tools={tools} />
  const alert = actions.actionError ? <ErrorText>{actions.actionError}</ErrorText> : null
  return <ImportScreens data={data} actions={actions} t={t} back={back} alert={alert} reviewMode={reviewMode} initialEventId={initialEventId} onClose={onClose} onGoToHabits={onGoToHabits} onViewPro={onViewPro} />
}

function ImportScreens(props: Readonly<ScreenProps>) {
  const { data, t } = props
  if (data.profile && !data.hasProAccess) return <ProGateScreen {...props} />
  if (data.isProfileLoading || data.step === 'loading') return <PageSkeleton shape="settings" label={t('calendar.fetchingEvents')} top={props.back()} />
  if (data.step !== 'select') return <ImportStatusScreen {...props} />
  if (data.pane === 'pick' && data.events.length === 0) return <NothingToReviewScreen {...props} />
  if (data.pane === 'pick') return <PickEventsScreen {...props} />
  return <CalendarsListScreen {...props} />
}

function ProGateScreen({ back, t, onViewPro }: Readonly<ScreenProps>) {
  return <MomentScreen paper="moment" top={back()} title={t('calendar.proTitle')} line={`${t('calendar.proBoundary.title')} ${t('calendar.proBoundary.body')}`}
    ways={onViewPro ? <PillButton onClick={onViewPro}>{t('calendar.proBoundary.action')}</PillButton> : undefined} scene={sky('join')} />
}

function ImportStatusScreen({ data, actions, t, back, alert, onGoToHabits, onClose }: Readonly<ScreenProps>) {
  const { step } = data
  const importedCount = actions.importResult?.imported ?? 0
  if (step === 'offline') return <MomentScreen top={back()} title={t('offline.calendar.title')} line={t('offline.calendar.reason')} scene={sky('cut')} />
  if (step === 'not-connected') {
    const cut = data.autoSyncStateQuery.data?.status === 'ReconnectRequired'
    return <MomentScreen top={back()} title={t(cut ? 'calendar.cutTitle' : 'calendar.joinTitle')} line={t(cut ? 'calendar.dayDetail.disconnectedBody' : 'calendar.notConnectedDesc')}
      ways={<PillButton onClick={() => { void actions.handleConnect() }} disabled={actions.isConnecting}>{t(cut ? 'calendar.autoSync.reconnectCta' : 'calendar.notConnectedTitle')}</PillButton>}
      scene={sky(cut ? 'cut' : 'join')}>{alert}</MomentScreen>
  }
  if (step === 'importing') {
    return <MomentScreen bar={false} title={t('calendar.importingTitle')} line={<Text accessibilityLiveRegion="polite" accessibilityLabel={t('calendar.importing')} style={{ height: 0 }} />} scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }} />
  }
  if (step === 'done') {
    const habits = actions.importResult?.habits ?? []
    return <MomentScreen bar={false} title={t('calendar.doneTitle')} line={plural(t('calendar.importedCount', { count: importedCount }), importedCount)}
      // eslint-disable-next-line local/max-button-words -- the drawing of the import result names these actions
      ways={<><PillButton onClick={onGoToHabits}>{t('calendar.goToHabits')}</PillButton><PillButton variant="ghost" onClick={() => onClose()}>{t('result.seeCalendar')}</PillButton></>} scene={{ act: 'done', options: { target: 'sky' } }}>
      {alert}
      {habits.length > 0 ? <SettingsGroup>{habits.map((habit) => <ListRow key={habit.id} title={habit.title} textMode="personal" chevron={false} />)}</SettingsGroup> : null}
    </MomentScreen>
  }
  return <MomentScreen top={back()} title={t('calendar.errorTitle')} line={data.autoSyncStateQuery.isError ? t('calendar.fetchError') : actions.displayedErrorMessage}
    // eslint-disable-next-line local/no-text-icon-action -- the retry is the one way on from a failed import
    ways={<PillButton onClick={actions.handleRetry}>{t('calendar.retry')}</PillButton>} scene={sky('cut')} />
}

function NothingToReviewScreen({ actions, t, back, alert, reviewMode }: Readonly<ScreenProps>) {
  return <MomentScreen bar={false} top={back()} title={t(reviewMode ? 'calendar.noneTitle' : 'calendar.noEventsTitle')} line={t(reviewMode ? 'calendar.autoSync.automaticImportDescription' : 'calendar.noEvents')}
    ways={<PillButton variant="ghost" loading={actions.syncPending} onClick={() => { void actions.handleSyncNow() }}>{t('calendar.autoSync.syncNow')}</PillButton>}
    scene={{ act: 'search', options: { target: 'sky', size: 1.5 } }}>{alert}</MomentScreen>
}

function PickEventsScreen({ data, actions, t, back, alert, reviewMode, initialEventId }: Readonly<ScreenProps>) {
  const { i18n } = useTranslation()
  const { events, visibleCount, selectedIds, isOnline, allSelected, importableEvents } = data
  const selectAll = <PillButton variant="ghost" size="sm" onClick={data.toggleAll}>{t(allSelected ? 'calendar.deselectAll' : 'calendar.selectAll')}</PillButton>
  return <MomentScreen top={back(importableEvents.length > 0 ? selectAll : undefined)}
    title={t('calendar.pickTitle', { count: events.length })}
    ways={importableEvents.length > 0 ? <PillButton disabled={selectedIds.size === 0 || !isOnline} onClick={() => void actions.importSelected()}>{plural(t('calendar.importButton', { count: selectedIds.size }), selectedIds.size)}</PillButton> : undefined}
    scene={{ act: 'guide', options: { target: 'sky', name: 'clock', looks: [[0, 0.05]] } }}>
    <OpenedCalendarEventTitle eventId={initialEventId} eventsResult={data.eventsQuery.data} reviewMode={reviewMode} enabled={data.hasProAccess} />
    {alert}
    {events.slice(0, visibleCount).map((event) => (
      <CalendarSyncEventRow key={event.id} event={event} weekStartDay={data.weekStartDay} selected={selectedIds.has(event.id)} initiallyExpanded={initialEventId === event.id}
        isReviewMode={reviewMode} suggestionId={reviewMode ? (data.suggestions.find((suggestion) => suggestion.event.id === event.id)?.id ?? null) : null} dismissPending={actions.dismissPending}
        t={t} locale={i18n.language} onToggle={data.toggleEvent} onDismiss={(suggestionId) => void actions.handleDismissSuggestion(suggestionId)} />
    ))}
    {events.length > visibleCount ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12 }}>
      {/* eslint-disable-next-line local/no-text-icon-action -- the drawing names this action in words */}
      <PillButton variant="ghost" onClick={() => data.setVisibleCount((count) => Math.min(count + EVENTS_PAGE_SIZE, events.length))}>{t('calendar.showMore')}</PillButton>
      <Caption>{t('calendar.showingCount', { shown: Math.min(visibleCount, events.length), total: events.length })}</Caption>
    </View> : null}
  </MomentScreen>
}

function CalendarsListScreen({ data, t, back, alert }: Readonly<ScreenProps>) {
  const { i18n } = useTranslation()
  const setCalendarAutoSync = useSetCalendarAutoSync()
  const runCalendarSyncNow = useRunCalendarSyncNow()
  const { profile, hasProAccess, googleConnected, isOnline } = data
  return (
    <CalendarImportSyncBoundary enabled={Boolean(profile)} hasProAccess={hasProAccess} isConnected={googleConnected} autoSyncState={data.autoSyncStateQuery.data}
      onAutoSyncChange={async (enabled) => { await setCalendarAutoSync.mutateAsync({ enabled }) }}
      onSyncNow={async () => { await runCalendarSyncNow.mutateAsync() }}
      t={t} locale={i18n.language} timeZone={profile?.timeZone} uses24HourClock={profile?.uses24HourClock}
      render={({ tool, rows, notes }) => (
        <PageScreen top={back(tool)} title={t('calendar.listTitle')} scene={{ act: 'home' }}>
          <CalendarPickerSection enabled={hasProAccess && googleConnected && isOnline} />
          {rows}
          {googleConnected ? <SettingsGroup><ListRow title={t('calendar.autoSync.reviewNewEvents')} value={String(data.importableEvents.length)} onClick={() => data.setPane('pick')} /></SettingsGroup> : null}
          {alert}
          {notes}
        </PageScreen>
      )}
    />
  )
}

function CalendarImportSyncBoundary({ enabled, render, ...props }: Readonly<ComponentProps<typeof CalendarSyncBoundary> & { enabled: boolean }>) {
  return enabled ? <CalendarSyncBoundary {...props} render={render} /> : <>{render({ tool: null, rows: null, notes: null })}</>
}

function OpenedCalendarEventTitle({ eventId, eventsResult, reviewMode, enabled }: Readonly<{ eventId: string | null; eventsResult: CalendarEventsResult | undefined; reviewMode: boolean; enabled: boolean }>) {
  if (!enabled || reviewMode || eventsResult?.status !== 'connected') return null
  const event = eventsResult.events.find((candidate) => candidate.id === eventId)
  if (!event?.isImported) return null
  return <View style={{ minWidth: 0, gap: 8, paddingVertical: SPACING.s24 }}><PersonalText expanded size="base" leading="readable" tone="fg1">{event.title}</PersonalText>{event.calendarName ? <PersonalText expanded size="sm" leading="readable" tone="fg3">{event.calendarName}</PersonalText> : null}</View>
}
