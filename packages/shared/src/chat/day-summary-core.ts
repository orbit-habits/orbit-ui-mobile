import type { NormalizedHabit } from '../types/habit'
import type { HabitStatus } from '../contracts/lists'
import { getAccountDay } from '../utils/dates'
import { getHabitLogDateDecision } from '../utils/habit-card-helpers'
import { isHabitDoneForRange } from '../utils/habit-visibility'
import type { DaySummaryCard } from '../types/chat'
import { liveBlockState } from './live-block-state'

export function daySummaryCompletion(card: DaySummaryCard, occurrences: ReadonlyMap<string, NormalizedHabit> | undefined): { done: number; completionRate: number } {
  if (card.dateTo != null && card.dateTo !== card.date) return { done: card.done, completionRate: card.completionRate ?? 0 }
  const delta = (card.rows ?? []).reduce((total, row) => {
    const habit = occurrences?.get(row.id)
    if (!habit || row.isBadHabit) return total
    return total + Number(isHabitDoneForRange(habit)) - Number(row.status === 'done')
  }, 0)
  const done = Math.max(0, Math.min(card.due, card.done + delta))
  return { done, completionRate: card.due > 0 ? done / card.due * 100 : 0 }
}

export function daySummaryLogControl(habit: NormalizedHabit | undefined, overdue = false, readDate?: { date: string; today: string; timeZone: string | null; ready: boolean }): {
  logged: boolean
  undoUnavailable: boolean
  writeAllowed: boolean
  status: HabitStatus
  statusKey: string
  actionKey: string
} {
  const logged = habit ? isHabitDoneForRange(habit) : false
  const slipped = logged && habit?.isBadHabit === true
  let status: HabitStatus = overdue ? 'overdue' : 'empty'
  let statusKey = overdue ? 'chat.habitList.overdue' : 'chat.habitList.pending'
  if (logged) {
    status = 'done'
    statusKey = 'chat.habitList.logged'
  }
  if (slipped) {
    status = 'bad'
    statusKey = 'habits.statusDot.bad'
  }
  return {
    logged,
    writeAllowed: readDate ? readDate.ready && getHabitLogDateDecision(habit, readDate.date, readDate.today, readDate.timeZone, false, logged ? 'unlog' : 'log') === 'write' : true,
    undoUnavailable: logged && (habit?.isBadHabit === true || habit?.isFlexible === true),
    status,
    statusKey,
    actionKey: logged ? 'chat.habitList.unlog' : 'chat.habitList.log',
  }
}

export function habitReadStatusKey(status: import('../types/chat').HabitListCardItem['status'], isBadHabit: boolean): string | null {
  if (status === 'done') return isBadHabit ? 'habits.statusDot.bad' : 'chat.habitList.logged'
  return status === 'overdue' ? 'chat.habitList.overdue' : null
}

export function habitSnapshotCheck(item: Pick<import('../types/chat').HabitListCardItem, 'status' | 'isBadHabit'>): {
  status: HabitStatus; statusKey: string
} {
  return {
    status: item.status === 'done' ? item.isBadHabit ? 'bad' : 'done' : item.status === 'overdue' ? 'overdue' : 'empty',
    statusKey: habitReadStatusKey(item.status, item.isBadHabit) ?? 'chat.habitList.pending',
  }
}

export function deriveDaySummaryCardView({
  daySummary,
  occurrences,
  pendingIds,
  failedIds,
  shownCount,
  readScope,
  log,
  t,
}: {
  daySummary: DaySummaryCard
  occurrences: {
    data: { habitsById: ReadonlyMap<string, NormalizedHabit> } | undefined
    isLoading: boolean
    isPending: boolean
    isError: boolean
    isRefetchError: boolean
    errorUpdateCount: number
    refetch: () => Promise<unknown>
  }
  pendingIds: ReadonlySet<string>
  failedIds: ReadonlySet<string>
  shownCount: number
  readScope: { timeZone: string | null; ready: boolean } | null | undefined
  log: (input: { habitId: string; intent: 'log' | 'unlog'; date: string }) => Promise<unknown>
  t: (key: string, values?: Record<string, string | number | Date>) => string
}) {
  const payloadRows = daySummary.rows ?? []
  const visibleRows = payloadRows.slice(0, shownCount)
  const totalRows = daySummary.totalRows ?? payloadRows.length
  const isRange = daySummary.dateTo != null && daySummary.dateTo !== daySummary.date
  const habitsById = occurrences.data?.habitsById
  const missing = !isRange && habitsById != null && visibleRows.some((item) => !habitsById.has(item.id))
  const unavailable = missing || isRange
  const frameState = liveBlockState(occurrences, {
    acting: pendingIds.size > 0,
    failed: failedIds.size > 0,
    stale: missing,
    staleMessage: t('chat.liveBlock.stale'),
    onRefresh: () => { void occurrences.refetch() },
  })
  const readDate = readScope
    ? { ...readScope, date: daySummary.date, today: getAccountDay(new Date(), readScope.timeZone) }
    : undefined
  const toggle = (habitId: string) => {
    const control = daySummaryLogControl(habitsById?.get(habitId), false, readDate)
    if (unavailable || control.undoUnavailable || !control.writeAllowed) return
    void log({ habitId, intent: control.logged ? 'unlog' : 'log', date: daySummary.date })
  }
  const { done } = daySummaryCompletion(daySummary, habitsById)
  const rowModels = visibleRows.map((item) => {
    const occurrence = isRange ? undefined : habitsById?.get(item.id)
    const control = daySummaryLogControl(occurrence, item.status === 'overdue', readDate)
    const check = occurrence ? control : habitSnapshotCheck(item)
    return {
      id: item.id,
      title: item.title,
      emoji: item.emoji,
      done: check.status === 'done',
      error: failedIds.has(item.id) ? t('chat.liveBlock.error') : undefined,
      openLabel: t('chat.habitList.open', { name: item.title }),
      actionLabel: control.undoUnavailable ? `${item.title}: ${t(control.statusKey)}` : t(control.actionKey, { name: item.title }),
      readOnly: !occurrence || unavailable || control.undoUnavailable || !control.writeAllowed,
      disabled: pendingIds.has(item.id) || unavailable,
      status: check.status,
      statusLabel: t(check.statusKey),
    }
  })
  return {
    payloadRows,
    visibleRows,
    totalRows,
    frameState,
    done,
    toggle,
    rowModels,
    showWheel: daySummary.due > 0 && daySummary.completionRate != null,
    wheelOfLabel: t('chat.daySummary.wheelOf', { due: daySummary.due }),
    wheelAriaLabel: t(daySummary.read ? 'chat.daySummary.doneOfDue' : 'chat.daySummary.ring', { done, due: daySummary.due }),
    frameTitle: t(daySummary.read ? 'chat.readBlock.dayTitle' : 'chat.daySummary.title'),
    summaryLine: daySummary.due === 0
      ? t(daySummary.read ? 'chat.readBlock.nothingDue' : 'chat.daySummary.nothingDue')
      : t('chat.daySummary.doneOfDue', { done, due: daySummary.due }),
    rowCountLine: totalRows > 20 ? t('chat.daySummary.rowCount', { shown: visibleRows.length, total: totalRows }) : null,
  }
}
