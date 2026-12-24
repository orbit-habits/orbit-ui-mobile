import { useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { formatCalendarSyncAge } from '@orbit/shared/utils'
import { ErrorText } from '@/components/kit/words'
import { ListRow } from '@/components/ui/list-row'
import { useOffline } from '@/hooks/use-offline'
import { useProfile } from '@/hooks/use-profile'
import { useCalendarAutoSyncState, useSetCalendarAutoSync } from '@/hooks/use-calendar-auto-sync'
import type { CalendarScreenState } from './use-calendar-screen-state'

/** Under the events of a day page: the switch of the automatic sync with the time of the last one, and the way to the import. */
export function CalendarDaySync({ state }: Readonly<{ state: CalendarScreenState }>) {
  const { t, i18n } = useTranslation()
  const { isOnline } = useOffline()
  const { profile } = useProfile()
  const ready = state.calendarEventsState === 'ready'
  const syncState = useCalendarAutoSyncState({ enabled: ready })
  const setAutoSync = useSetCalendarAutoSync()
  const [failed, setFailed] = useState(false)
  if (!ready) return null
  const lastSynced = formatCalendarSyncAge(syncState.data?.lastSyncedAt ?? null, i18n.language, state.timeZone, profile?.uses24HourClock, t)
  return (
    <View testID="calendar-day-sync">
      <ListRow
        title={t('calendar.dayDetail.autoSync')}
        description={lastSynced ? t('calendar.dayDetail.lastSynced', { time: lastSynced }) : t('calendar.autoSync.lastSyncedNever')}
        disabled={!isOnline}
        toggle={{ checked: syncState.data?.enabled ?? false, pending: setAutoSync.isPending, onChange: (enabled) => { setFailed(false); setAutoSync.mutateAsync({ enabled }).catch(() => setFailed(true)) } }}
      />
      {failed ? <ErrorText>{t('calendar.autoSync.syncFailed')}</ErrorText> : null}
      <ListRow compact textMode="label" title={t('calendar.dayDetail.importEvents')} onClick={() => state.openImport(null)} />
    </View>
  )
}
