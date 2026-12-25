'use client'

import { PersonalText } from '@/components/ui/personal-text'
import { CalendarSyncBoundary } from '@/components/calendar/calendar-sync-boundary'
import type { ComponentProps, ReactNode } from 'react'
import { Caption } from '@/components/kit/words'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { PillButton } from '@/components/ui/pill-button'
import { IconButton } from '@/components/ui/icon-button'
import { ChevronDown } from '@/components/ui/icons'
import { SettingsGroup } from '@/components/ui/settings-group'
import { ListRow } from '@/components/ui/list-row'
import { useLocale, useTranslations } from 'next-intl'
import { plural } from '@/lib/plural'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { useSetCalendarAutoSync, useRunCalendarSyncNow } from '@/hooks/use-calendar-auto-sync'
import type { CalendarEventsResult } from '@/hooks/use-calendar-events'
import { CalendarPickerSection } from './calendar-picker-section'
import { CalendarSyncEventRow } from './calendar-sync-event-row'
import { EVENTS_PAGE_SIZE, useCalendarImportData, type CalendarImportData } from './use-calendar-import-data'
import { useCalendarImportActions, type CalendarImportActions } from './use-calendar-import-actions'

type Translate = ReturnType<typeof useTranslations>
type Scene = NonNullable<ComponentProps<typeof MomentScreen>['scene']>

const sky = (state: 'join' | 'cut'): Scene => ({ act: 'chain', options: { target: 'sky', state, size: 0.95 } })

interface ImportProps {
  data: CalendarImportData
  actions: CalendarImportActions
  t: Translate
  back: (tools?: ReactNode) => ReactNode
  alert: ReactNode
}

export function CalendarImportContent({ reviewMode, initialEventId, onClose, onGoToHabits, onViewPro, start = 'pick' }: Readonly<{ start?: 'list' | 'pick'; reviewMode: boolean; initialEventId: string | null; onClose: () => void; onGoToHabits: () => void; onViewPro?: () => void }>) {
  const t = useTranslations()
  const data = useCalendarImportData({ start, reviewMode, initialEventId })
  const actions = useCalendarImportActions(data, reviewMode)
  const leave = data.pane === 'pick' && !data.startsOnPick ? () => data.setPane('list') : onClose
  const back = (tools?: ReactNode) => <TopBar onBack={leave} backLabel={t('common.goBack')} tools={tools} />
  const alert = actions.actionError ? <p role="alert" className="m-0 text-[var(--status-bad-text)]">{actions.actionError}</p> : null
  const props: ImportProps = { data, actions, t, back, alert }

  return <ImportScreens {...props} reviewMode={reviewMode} initialEventId={initialEventId} onClose={onClose} onGoToHabits={onGoToHabits} onViewPro={onViewPro} />
}

function ImportScreens(props: Readonly<ImportProps & { reviewMode: boolean; initialEventId: string | null; onClose: () => void; onGoToHabits: () => void; onViewPro?: () => void }>) {
  const { data, t } = props
  if (data.profile && !data.isProUser) return <ProGateScreen {...props} />
  if (data.step === 'loading') return <PageSkeleton shape="settings" label={t('calendar.fetchingEvents')} top={props.back()} />
  if (data.step !== 'select') return <ImportStatusScreen {...props} />
  if (data.pane === 'pick' && data.events.length === 0) return <NothingToReviewScreen {...props} />
  if (data.pane === 'pick') return <PickEventsScreen {...props} />
  return <CalendarsListScreen {...props} />
}

function ProGateScreen({ back, t, onViewPro }: Readonly<ImportProps & { onViewPro?: () => void }>) {
  return <MomentScreen paper="moment" top={back()} title={t('calendar.proTitle')} line={`${t('calendar.proBoundary.title')} ${t('calendar.proBoundary.body')}`}
    ways={onViewPro ? <PillButton onClick={onViewPro}>{t('calendar.proBoundary.action')}</PillButton> : undefined} scene={sky('join')} />
}

function ImportStatusScreen({ data, actions, t, back, alert, onGoToHabits, onClose }: Readonly<ImportProps & { reviewMode: boolean; onGoToHabits: () => void; onClose: () => void }>) {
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
    return <MomentScreen bar={false} title={t('calendar.importingTitle')} line={<span role="status" aria-live="polite" className="sr-only">{t('calendar.importing')}</span>} scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }} />
  }
  if (step === 'done') {
    const habits = actions.importResult?.habits ?? []
    return <MomentScreen bar={false} title={t('calendar.doneTitle')} line={<span role="status" aria-live="polite">{plural(t('calendar.importedCount', { count: importedCount }), importedCount)}</span>}
      // eslint-disable-next-line local/max-button-words -- the drawing of the import result names these actions
      ways={<><PillButton onClick={onGoToHabits}>{t('calendar.goToHabits')}</PillButton><PillButton variant="ghost" onClick={onClose}>{t('result.seeCalendar')}</PillButton></>} scene={{ act: 'done', options: { target: 'sky' } }}>
      {alert}
      {habits.length > 0 ? <SettingsGroup>{habits.map((habit) => <ListRow key={habit.id} title={habit.title} textMode="personal" chevron={false} />)}</SettingsGroup> : null}
    </MomentScreen>
  }
  return <MomentScreen top={back()} title={t('calendar.errorTitle')} line={<span role="alert" aria-live="assertive">{data.autoSyncStateQuery.isError ? t('calendar.fetchError') : actions.displayedErrorMessage}</span>}
    // eslint-disable-next-line local/no-text-icon-action -- the retry is the one way on from a failed import
    ways={<PillButton onClick={actions.handleRetry}>{t('calendar.retry')}</PillButton>} scene={sky('cut')} />
}

function NothingToReviewScreen({ actions, t, back, alert, reviewMode }: Readonly<ImportProps & { reviewMode: boolean }>) {
  return <MomentScreen bar={false} top={back()} title={t(reviewMode ? 'calendar.noneTitle' : 'calendar.noEventsTitle')} line={t(reviewMode ? 'calendar.autoSync.automaticImportDescription' : 'calendar.noEvents')}
    ways={<PillButton variant="ghost" loading={actions.syncPending} onClick={() => { void actions.handleSyncNow() }}>{t('calendar.autoSync.syncNow')}</PillButton>}
    scene={{ act: 'search', options: { target: 'sky', size: 1.5 } }}>{alert}</MomentScreen>
}

function PickEventsScreen({ data, actions, t, back, alert, reviewMode, initialEventId }: Readonly<ImportProps & { reviewMode: boolean; initialEventId: string | null }>) {
  const { events, visibleCount, selectedIds, isOnline, allSelected, importableEvents } = data
  const more = events.length > visibleCount
  const selectAll = importableEvents.length > 0 ? (
    <PillButton variant="ghost" size="sm" onClick={data.toggleAll}>{t(allSelected ? 'calendar.deselectAll' : 'calendar.selectAll')}</PillButton>
  ) : undefined
  return <MomentScreen top={back(selectAll)} title={t('calendar.pickTitle', { count: events.length })}
    ways={importableEvents.length > 0 ? <PillButton disabled={selectedIds.size === 0 || !isOnline} onClick={actions.importSelected}>{plural(t('calendar.importButton', { count: selectedIds.size }), selectedIds.size)}</PillButton> : undefined}
    scene={{ act: 'guide', options: { target: 'sky', name: 'clock', looks: [[0, 0.05]] } }}>
    <OpenedCalendarEventTitle eventId={initialEventId} eventsResult={data.eventsQuery.data} reviewMode={reviewMode} enabled={data.isProUser} />
    {alert}
    <div className="k-list">
      {events.slice(0, visibleCount).map((event) => (
        <CalendarSyncEventRow key={event.id} event={event} weekStartDay={data.weekStartDay} selected={selectedIds.has(event.id)} initiallyExpanded={initialEventId === event.id}
          isReviewMode={reviewMode} suggestionId={reviewMode ? (data.suggestions.find((suggestion) => suggestion.event.id === event.id)?.id ?? null) : null} dismissPending={actions.dismissPending}
          onToggle={data.toggleEvent} onDismiss={(suggestionId) => void actions.handleDismissSuggestion(suggestionId)} t={t} />
      ))}
    </div>
    {more ? <div className="flex items-center gap-3 pt-3">
      <IconButton label={t('calendar.showMore')} onClick={() => data.setVisibleCount((count) => Math.min(count + EVENTS_PAGE_SIZE, events.length))}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
      <Caption>{t('calendar.showingCount', { shown: Math.min(visibleCount, events.length), total: events.length })}</Caption>
    </div> : null}
    <div role="status">{isOnline ? null : <OfflineRefusal icon="calendar" title={t('offline.calendar.title')} reason={t('offline.calendar.reason')} />}</div>
  </MomentScreen>
}

function CalendarsListScreen({ data, t, back, alert }: Readonly<ImportProps>) {
  const locale = useLocale()
  const setCalendarAutoSync = useSetCalendarAutoSync()
  const runCalendarSyncNow = useRunCalendarSyncNow()
  const { profile, isProUser, googleConnected, isOnline } = data
  return (
    <CalendarImportSyncBoundary enabled={Boolean(profile)} hasProAccess={isProUser} isConnected={googleConnected} locale={locale} timeZone={profile?.timeZone} uses24HourClock={profile?.uses24HourClock} autoSyncState={data.autoSyncStateQuery.data}
      onAutoSyncChange={async (enabled) => { await setCalendarAutoSync.mutateAsync({ enabled }) }}
      onSyncNow={async () => { await runCalendarSyncNow.mutateAsync() }}
      render={({ tool, rows, notes }) => (
        <PageScreen top={back(tool)} title={t('calendar.listTitle')} scene={{ act: 'home' }}>
          <div className="w-full max-w-[640px]">
            <CalendarPickerSection enabled={isProUser && googleConnected && isOnline} />
            {rows}
            {googleConnected ? <SettingsGroup><ListRow title={t('calendar.autoSync.reviewNewEvents')} value={String(data.importableEvents.length)} onClick={() => data.setPane('pick')} /></SettingsGroup> : null}
            {alert}
            {notes}
          </div>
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
  return <div className="flex min-w-0 flex-col gap-2 py-6"><PersonalText expanded size="base" tone="fg1">{event.title}</PersonalText>{event.calendarName ? <PersonalText expanded size="sm" tone="fg3">{event.calendarName}</PersonalText> : null}</div>
}
