'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { CalendarAutoSyncState } from '@orbit/shared/types/calendar'
import { formatCalendarSyncAge, getFriendlyErrorMessage, isPayGateError } from '@orbit/shared/utils'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useOffline } from '@/hooks/use-offline'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { Caption } from '@/components/kit/words'
import { RefreshCw } from '@/components/ui/icons'
import { SkeletonFace } from '@/components/ui/skeleton'

interface CalendarSyncParts {
  tool: ReactNode
  rows: ReactNode
  notes: ReactNode
}

interface CalendarSyncBoundaryProps {
  isConnected: boolean
  hasProAccess: boolean
  locale: string
  timeZone?: string | null
  uses24HourClock?: boolean
  autoSyncState: CalendarAutoSyncState | undefined
  onAutoSyncChange: (enabled: boolean) => Promise<void>
  onSyncNow: () => Promise<void>
  render: (parts: CalendarSyncParts) => ReactNode
}

/** The sync controls of the calendar list. It gives its parts to `render`, so the sync button can stand in the top line. */
export function CalendarSyncBoundary({ isConnected, hasProAccess, autoSyncState, onAutoSyncChange, onSyncNow, locale, timeZone, uses24HourClock, render }: Readonly<CalendarSyncBoundaryProps>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  const [pendingAction, setPendingAction] = useAccountScopedState<'toggle' | 'sync' | null>(null)
  const [error, setError] = useAccountScopedState<string | null>(null)
  const [proRequired, setProRequired] = useAccountScopedState(false)
  const lastSynced = formatCalendarSyncAge(autoSyncState?.lastSyncedAt ?? null, locale, timeZone, uses24HourClock, t)
  const gated = !hasProAccess || proRequired
  const showControls = isConnected && !gated
  const syncUnavailable = !isOnline || pendingAction !== null

  async function runAction(kind: 'toggle' | 'sync', action: () => Promise<void>) {
    if (gated || pendingAction || !isOnline) return
    const generation = getAccountGeneration()
    setPendingAction(kind)
    setError(null)
    try { await action() }
    catch (failure: unknown) {
      if (generation !== getAccountGeneration()) return
      if (isPayGateError(failure)) setProRequired(true)
      else setError(getFriendlyErrorMessage(failure, t, 'calendar.autoSync.syncFailed', 'textless'))
    } finally {
      if (generation === getAccountGeneration()) setPendingAction(null)
    }
  }

  const tool = showControls ? <button type="button" aria-label={t('calendar.autoSync.syncNow')} aria-busy={pendingAction === 'sync' || undefined} aria-disabled={pendingAction === 'sync' || undefined} disabled={syncUnavailable && pendingAction !== 'sync'} onClick={() => void runAction('sync', onSyncNow)} className="k-ib isolate">{pendingAction === 'sync' ? <SkeletonFace /> : null}<RefreshCw size={20} strokeWidth={2} aria-hidden="true" /></button> : null
  const rows = showControls ? <SettingsGroup><ListRow title={t('calendar.autoSync.automaticImport')} description={t('calendar.autoSync.automaticImportDescription')} disabled={syncUnavailable} toggle={{ checked: autoSyncState?.enabled ?? false, pending: pendingAction === 'toggle', onChange: (enabled) => void runAction('toggle', () => onAutoSyncChange(enabled)) }} /></SettingsGroup> : null
  const notes = <div className="flex min-w-0 flex-col gap-2" data-calendar-sync-line>
    <Caption>{isConnected ? null : <>{t('calendar.autoSync.reconnectTitle')}{', '}</>}{lastSynced ? t('calendar.dayDetail.lastSynced', { time: lastSynced }) : t('calendar.autoSync.lastSyncedNever')}</Caption>
    <p role="status" hidden={!gated && pendingAction !== 'sync'} className="m-0 text-sm text-[var(--fg-2)]">{gated ? t('calendar.autoSync.proRequired') : pendingAction === 'sync' ? t('calendar.autoSync.syncing') : ''}</p>
    <p role="alert" hidden={gated || (!error && autoSyncState?.status !== 'TransientError')} className="m-0 text-sm text-[var(--status-bad-text)]">{gated ? '' : error ?? (autoSyncState?.status === 'TransientError' ? t('calendar.autoSync.syncFailed') : '')}</p>
  </div>
  return <>{render({ tool, rows, notes })}</>
}
