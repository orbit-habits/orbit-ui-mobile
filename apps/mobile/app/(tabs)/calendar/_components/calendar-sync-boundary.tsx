import type { ReactNode } from 'react'
import { View } from 'react-native'
import type { TFunction } from 'i18next'
import type { CalendarAutoSyncState } from '@orbit/shared/types/calendar'
import { formatCalendarSyncAge, getFriendlyErrorMessage, isPayGateError } from '@orbit/shared/utils'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { RefreshCw } from '@/components/ui/icons'
import { SkeletonFace } from '@/components/ui/skeleton'
import { TopTool } from '@/components/kit/top-bar'
import { usePaperTokens } from '@/components/kit/paper'
import { Caption, ErrorText } from '@/components/kit/words'
import { useOffline } from '@/hooks/use-offline'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useAccountScopedState } from '@/hooks/use-session-reset'

interface CalendarSyncParts {
  tool: ReactNode
  rows: ReactNode
  notes: ReactNode
}

interface CalendarSyncBoundaryProps {
  isConnected: boolean
  hasProAccess: boolean
  autoSyncState: CalendarAutoSyncState | undefined
  onAutoSyncChange: (enabled: boolean) => Promise<void>
  onSyncNow: () => Promise<void>
  t: TFunction
  locale: string
  timeZone?: string | null
  uses24HourClock?: boolean
  render: (parts: CalendarSyncParts) => ReactNode
}

/** The sync controls of the calendar list. It gives its parts to `render`, so the sync button can stand in the top line. */
export function CalendarSyncBoundary({ isConnected, hasProAccess, autoSyncState, onAutoSyncChange, onSyncNow, t, locale, timeZone, uses24HourClock, render }: Readonly<CalendarSyncBoundaryProps>) {
  const { isOnline } = useOffline()
  const paper = usePaperTokens()
  const [pendingAction, setPendingAction] = useAccountScopedState<'toggle' | 'sync' | null>(null)
  const [error, setError] = useAccountScopedState<string | null>(null)
  const [proRequired, setProRequired] = useAccountScopedState(false)
  const lastSynced = formatCalendarSyncAge(autoSyncState?.lastSyncedAt ?? null, locale, timeZone, uses24HourClock, t)
  const gated = !hasProAccess || proRequired
  const showControls = isConnected && !gated
  const syncUnavailable = !isOnline || pendingAction !== null
  const syncing = pendingAction === 'sync'

  async function runAction(kind: 'toggle' | 'sync', action: () => Promise<void>) {
    if (gated || syncUnavailable) return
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

  const tool = showControls ? <TopTool label={t('calendar.autoSync.syncNow')} accessibilityState={{ disabled: syncUnavailable || syncing, busy: syncing }} onPress={() => { if (!syncing && !syncUnavailable) void runAction('sync', onSyncNow) }}>{syncing ? <SkeletonFace /> : null}<RefreshCw size={20} strokeWidth={2} color={paper.fg2} accessible={false} /></TopTool> : null
  const rows = showControls ? <SettingsGroup><ListRow title={t('calendar.autoSync.automaticImport')} description={t('calendar.autoSync.automaticImportDescription')} disabled={syncUnavailable} toggle={{ checked: autoSyncState?.enabled ?? false, pending: pendingAction === 'toggle', onChange: (enabled) => void runAction('toggle', () => onAutoSyncChange(enabled)) }} /></SettingsGroup> : null
  const failure = gated ? null : error ?? (autoSyncState?.status === 'TransientError' ? t('calendar.autoSync.syncFailed') : null)
  const notes = <View testID="calendar-sync-line" style={{ minWidth: 0, gap: 8 }}>
    <Caption>{`${isConnected ? '' : `${t('calendar.autoSync.reconnectTitle')}, `}${lastSynced ? t('calendar.dayDetail.lastSynced', { time: lastSynced }) : t('calendar.autoSync.lastSyncedNever')}`}</Caption>
    {gated ? <Caption>{t('calendar.autoSync.proRequired')}</Caption> : syncing ? <Caption>{t('calendar.autoSync.syncing')}</Caption> : null}
    {failure ? <ErrorText>{failure}</ErrorText> : null}
  </View>
  return <>{render({ tool, rows, notes })}</>
}
