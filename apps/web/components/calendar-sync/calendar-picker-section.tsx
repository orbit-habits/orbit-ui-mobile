'use client'

import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw, ChevronDown } from '@/components/ui/icons'
import { SPACING } from '@orbit/shared/theme'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ListRow } from '@/components/ui/list-row'
import { Skeleton } from '@/components/ui/skeleton'
import { SettingsGroup } from '@/components/ui/settings-group'
import { Caption } from '@/components/kit/words'

import { useCalendars, useSetSelectedCalendars } from '@/hooks/use-calendars'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'

interface CalendarPickerSectionProps {
  enabled: boolean
}

/**
 * "Calendars" settings section: one check row per Google calendar, selecting
 * which calendars Orbit reads events from. Persists each toggle immediately.
 * Renders nothing until enabled so it stays hidden when Google is not connected.
 */
export function CalendarPickerSection({ enabled }: Readonly<CalendarPickerSectionProps>) {
  const t = useTranslations()
  const [saveError, setSaveError] = useAccountScopedState<string | null>(null)
  const { data: calendars, isLoading, isError, refetch } = useCalendars({ enabled })
  const setSelectedCalendars = useSetSelectedCalendars()
  const [visibleCount, setVisibleCount] = useState(20)

  if (!enabled) return null

  async function handleToggle(id: string, isSynced: boolean) {
    const generation = getAccountGeneration()
    setSaveError(null)
    try {
      await setSelectedCalendars.mutateAsync({ id, isSynced })
    } catch (err: unknown) {
      if (generation === getAccountGeneration()) setSaveError(getFriendlyErrorMessage(err, t, 'calendar.calendars.saveFailed', 'textless'))
    }
  }

  return (
    <div>
      <h2 className="sr-only">{t('calendar.calendars.readFrom')}</h2>
      <p role="alert" hidden={!saveError} className="m-0 text-sm text-[var(--status-bad-text)]">{saveError ?? ''}</p>

      {isLoading && <Skeleton variant="settings" rows={2} label={t('calendar.calendars.loading')} />}

      {isError && (
        <div
          className="flex items-center"
          style={{ gap: 8, paddingTop: SPACING.s4 }}
          role="alert"
        >
          <span
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 14,
              color: 'var(--status-bad-text)',
              flex: 1,
            }}
          >
            {t('calendar.calendars.error')}
          </span>
          <IconButton label={t('calendar.retry')} onClick={() => void refetch()}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
        </div>
      )}

      {!isLoading && !isError && calendars && calendars.length === 0 && (
        <p
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 14,
            color: 'var(--fg-3)',
            paddingTop: SPACING.s4,
          }}
        >
          {t('calendar.calendars.empty')}
        </p>
      )}

      {!isLoading && !isError && calendars && calendars.length > 0 ? <SettingsGroup>{calendars.slice(0, visibleCount).map((calendar) => (
          <ListRow
            key={calendar.id}
            title={calendar.name}
            textMode="personal"
            description={calendar.primary ? t('calendar.calendars.primaryLabel') : undefined}
            toggle={{ checked: calendar.isSynced, onChange: (checked) => void handleToggle(calendar.id, checked) }}
          />
        ))}</SettingsGroup> : null}

      {!isLoading && !isError && calendars && calendars.length > 20 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Caption>{t('calendar.showingCount', { shown: Math.min(visibleCount, calendars.length), total: calendars.length })}</Caption>
          {visibleCount < calendars.length ? (
            <IconButton label={t('calendar.showMore')} onClick={() => setVisibleCount((count) => count + 20)}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
          ) : null}
        </div>
      ) : null}

    </div>
  )
}
