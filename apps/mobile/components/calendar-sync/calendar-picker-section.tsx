import { useState } from 'react'
import { View } from 'react-native'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { IconButton } from '@/components/ui/icon-button'
import { ChevronDown, RefreshCw } from '@/components/ui/icons'
import { Skeleton } from '@/components/ui/skeleton'
import { Caption, ErrorText } from '@/components/kit/words'
import { ScreenReaderHeading } from '@/components/ui/screen-reader-heading'
import { useCalendars, useSetSelectedCalendars } from '@/hooks/use-calendars'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useTranslation } from 'react-i18next'

/**
 * "Calendars" section: one switch row per Google calendar, selecting which calendars Orbit reads events from.
 * Persists each toggle at once. Draws nothing until enabled, so it stays hidden when Google is not connected.
 */
export function CalendarPickerSection({ enabled }: Readonly<{ enabled: boolean }>) {
  const { t } = useTranslation()
  const { data: calendars, isLoading, isError, refetch } = useCalendars({ enabled })
  const setSelectedCalendars = useSetSelectedCalendars()
  const [saveError, setSaveError] = useAccountScopedState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(20)

  if (!enabled) return null

  function handleToggle(id: string, isSynced: boolean) {
    const generation = getAccountGeneration()
    setSaveError(null)
    setSelectedCalendars.mutate({ id, isSynced }, {
      onError: (err: unknown) => {
        if (generation === getAccountGeneration()) setSaveError(getFriendlyErrorMessage(err, t, 'calendar.calendars.saveFailed', 'textless'))
      },
    })
  }

  return (
    <View>
      <ScreenReaderHeading title={t('calendar.calendars.readFrom')} />
      {saveError ? <ErrorText>{saveError}</ErrorText> : null}
      {isLoading ? <Skeleton variant="settings" rows={2} label={t('calendar.calendars.loading')} /> : null}
      {isError ? <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <ErrorText>{t('calendar.calendars.error')}</ErrorText>
        <IconButton label={t('calendar.retry')} onClick={() => void refetch()}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>
      </View> : null}
      {!isLoading && !isError && calendars && calendars.length === 0 ? <Caption>{t('calendar.calendars.empty')}</Caption> : null}
      {!isLoading && !isError && calendars && calendars.length > 0 ? <SettingsGroup>{calendars.slice(0, visibleCount).map((calendar) => (
        <ListRow key={calendar.id} title={calendar.name} textMode="personal" description={calendar.primary ? t('calendar.calendars.primaryLabel') : undefined}
          toggle={{ checked: calendar.isSynced, onChange: (checked) => handleToggle(calendar.id, checked) }} />
      ))}</SettingsGroup> : null}
      {!isLoading && !isError && calendars && calendars.length > 20 ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8 }}>
        <Caption>{t('calendar.showingCount', { shown: Math.min(visibleCount, calendars.length), total: calendars.length })}</Caption>
        {visibleCount < calendars.length ? <IconButton label={t('calendar.showMore')} onClick={() => setVisibleCount((count) => count + 20)}><ChevronDown size={20} strokeWidth={1.5} accessible={false} /></IconButton> : null}
      </View> : null}
    </View>
  )
}
