'use client'

import { IconButton } from '@/components/ui/icon-button'
import { ChevronDown } from '@/components/ui/icons'
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { daySummaryCompletion, daySummaryLogControl, habitSnapshotCheck } from '@orbit/shared/chat/day-summary-core'
import { liveBlockState } from '@orbit/shared/chat/live-block-state'
import { createUseHabitBlockLog } from '@orbit/shared/hooks/habit-block-log-core'
import type { DaySummaryCard as DaySummaryCardData } from '@orbit/shared/types/chat'
import { getAccountDay } from '@orbit/shared/utils'
import { BlockFrame, useReadActionScope } from './read-block-frame'
import { HabitCheck } from '@/components/habits/habit-check'
import { HabitBlockRow } from './habit-block-row'
import { HabitMark } from '@/components/kit/habit-mark'
import { useHabits } from '@/hooks/use-habit-queries'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useChatNavigation } from '@/hooks/use-chat-navigation'
import { useTranslations } from 'next-intl'

const useHabitBlockLog = createUseHabitBlockLog({ useState, useRef })

function DaySummaryControl({ readOnly, disabled, label, onToggle, children }: Readonly<{
  readOnly: boolean
  disabled: boolean
  label: string
  onToggle: () => void
  children: ReactNode
}>) {
  if (readOnly) return <span className="grid size-[var(--touch-min)] place-items-center">{children}</span>
  return <button data-habit-row-control="check" type="button" disabled={disabled} aria-label={label} onClick={onToggle} className="grid size-[var(--touch-min)] place-items-center border-0 bg-transparent focus-visible:outline focus-visible:outline-2 transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)]">{children}</button>
}

function DayWheel({ rows, done, due, label, ofLabel }: Readonly<{ rows: readonly { id: string; title: string; emoji?: string | null; done: boolean }[]; done: number; due: number; label: string; ofLabel: string }>) {
  const shown = rows.slice(0, 12)
  return <div className="cv-wheel" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={due > 0 ? Math.round(done * 100 / due) : 0}>
    {shown.map((row, index) => <span key={row.id} data-done={row.done} style={{ '--a': `${Math.round(index * 360 / shown.length - 90)}deg` } as CSSProperties}><HabitMark emoji={row.emoji} title={row.title} size="place" /></span>)}
    <b>{done}<small>{ofLabel}</small></b>
  </div>
}

export function DaySummaryCard({ daySummary }: Readonly<{ daySummary: DaySummaryCardData }>) {
  const t = useTranslations()
  const navigate = useChatNavigation()
  const occurrences = useHabits({ dateFrom: daySummary.date, dateTo: daySummary.date, includeGeneral: true, includeOverdue: true }, undefined, { completeDay: true })
  const logHabit = useLogHabit()
  const readScope = useReadActionScope()
  const { pendingIds, failedIds, log } = useHabitBlockLog(logHabit.mutateAsync)
  const payloadRows = daySummary.rows ?? []
  const [shownCount, setShownCount] = useState(20)
  const visibleRows = payloadRows.slice(0, shownCount)
  const totalRows = daySummary.totalRows ?? payloadRows.length
  const isRange = daySummary.dateTo != null && daySummary.dateTo !== daySummary.date
  const missing = !isRange && occurrences.data != null && visibleRows.some((item) => !occurrences.data.habitsById.has(item.id))
  const unavailable = missing || isRange
  const frameState = liveBlockState(occurrences, { acting: pendingIds.size > 0, failed: failedIds.size > 0, stale: missing, staleMessage: t('chat.liveBlock.stale'), onRefresh: () => { void occurrences.refetch() } })
  const toggle = (habitId: string) => {
    const control = daySummaryLogControl(occurrences.data?.habitsById.get(habitId), false, readScope ? { ...readScope, date: daySummary.date, today: getAccountDay(new Date(), readScope.timeZone) } : undefined)
    if (unavailable || control.undoUnavailable || !control.writeAllowed) return
    void log({ habitId, intent: control.logged ? 'unlog' : 'log', date: daySummary.date })
  }
  const isDone = (item: (typeof visibleRows)[number]) => {
    const occurrence = isRange ? undefined : occurrences.data?.habitsById.get(item.id)
    return (occurrence ? daySummaryLogControl(occurrence, item.status === 'overdue') : habitSnapshotCheck(item)).status === 'done'
  }
  const { done } = daySummaryCompletion(daySummary, occurrences.data?.habitsById)
  const rows = visibleRows.map((item) => {
    const occurrence = isRange ? undefined : occurrences.data?.habitsById.get(item.id)
    const title = item.title
    const control = daySummaryLogControl(occurrence, item.status === 'overdue', readScope ? { ...readScope, date: daySummary.date, today: getAccountDay(new Date(), readScope.timeZone) } : undefined)
    const check = occurrence ? control : habitSnapshotCheck(item)
    const actionLabel = control.undoUnavailable ? `${title}: ${t(control.statusKey)}` : t(control.actionKey, { name: title })
    return <HabitBlockRow key={item.id} title={title} emoji={item.emoji} error={failedIds.has(item.id) ? t('chat.liveBlock.error') : undefined} label={t('chat.habitList.open', { name: title })}
      onOpen={() => navigate(`/habits/${item.id}?date=${daySummary.date}`)} control={<DaySummaryControl readOnly={!occurrence || unavailable || control.undoUnavailable || !control.writeAllowed} disabled={pendingIds.has(item.id) || unavailable} label={actionLabel} onToggle={() => toggle(item.id)}><HabitCheck status={check.status} label={t(check.statusKey)} /></DaySummaryControl>} />
  })
  return <div className="w-full">
    <BlockFrame {...frameState} title={t(daySummary.read ? 'chat.readBlock.dayTitle' : 'chat.daySummary.title')} count={null} items={[
      { id: 'overdue', wrapLabel: true, label: t('chat.daySummary.overdue'), control: <span className="tabular-nums">{daySummary.overdueCount}</span> },
      ...(!daySummary.read ? [{ id: 'streak', wrapLabel: true, label: t('chat.daySummary.streak'), control: <span className="tabular-nums">{daySummary.currentStreak}</span> }] : []),
    ]}
      body={<>{daySummary.due > 0 && daySummary.completionRate != null ? <DayWheel rows={visibleRows.map((item) => ({ id: item.id, title: item.title, emoji: item.emoji, done: isDone(item) }))} done={done} due={daySummary.due} ofLabel={t('chat.daySummary.wheelOf', { due: daySummary.due })} label={t(daySummary.read ? 'chat.daySummary.doneOfDue' : 'chat.daySummary.ring', { done, due: daySummary.due })} /> : null}<div className="flex flex-col gap-2">{rows}</div><p className="text-sm text-[var(--fg-3)]">{daySummary.due === 0 ? t(daySummary.read ? 'chat.readBlock.nothingDue' : 'chat.daySummary.nothingDue') : t('chat.daySummary.doneOfDue', { done, due: daySummary.due })}</p>{totalRows > 20 ? <p className="text-sm text-[var(--fg-3)]">{t('chat.daySummary.rowCount', { shown: visibleRows.length, total: totalRows })}</p> : null}</>}
      actions={<>{visibleRows.length < payloadRows.length ? <IconButton label={t('chat.recordList.more')} onClick={() => setShownCount(count => count + 20)}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton> : null}{occurrences.isError ? <p role="alert" className="text-sm text-[var(--status-bad-text)]">{t('chat.liveBlock.error')}</p> : null}</>} />
  </div>
}
