'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatCalendarSyncAge } from '@orbit/shared/utils'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useOffline } from '@/hooks/use-offline'
import { useProfile } from '@/hooks/use-profile'
import { useCalendarAutoSyncState, useSetCalendarAutoSync } from '@/hooks/use-calendar-auto-sync'
import { ListRow } from '@/components/ui/list-row'
import type { CalendarScreenState } from './use-calendar-screen-state'

/** Under the events of a day page: the switch of the automatic sync with the time of the last one, and the way to the import. */
export function CalendarDaySync({ state }: Readonly<{ state: CalendarScreenState }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { isOnline } = useOffline()
  const { profile } = useProfile()
  const ready = state.calendarEventsState === 'ready'
  const syncState = useCalendarAutoSyncState({ enabled: ready })
  const setAutoSync = useSetCalendarAutoSync()
  const [failed, setFailed] = useAccountScopedState(false)
  if (!ready) return null
  const lastSynced = formatCalendarSyncAge(syncState.data?.lastSyncedAt ?? null, locale, state.timeZone, profile?.uses24HourClock, t)
  return (
    <div data-testid="calendar-day-sync">
      <ListRow
        title={t('calendar.dayDetail.autoSync')}
        description={lastSynced ? t('calendar.dayDetail.lastSynced', { time: lastSynced }) : t('calendar.autoSync.lastSyncedNever')}
        disabled={!isOnline}
        toggle={{ checked: syncState.data?.enabled ?? false, pending: setAutoSync.isPending, onChange: (enabled) => { setFailed(false); setAutoSync.mutateAsync({ enabled }).catch(() => setFailed(true)) } }}
      />
      {failed ? <p role="alert" className="k-err">{t('calendar.autoSync.syncFailed')}</p> : null}
      <ListRow compact textMode="label" title={t('calendar.dayDetail.importEvents')} onClick={() => state.openImport(null)} />
    </div>
  )
}
