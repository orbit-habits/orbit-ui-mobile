'use client'

import { IconButton } from '@/components/ui/icon-button'
import { ChevronDown } from '@/components/ui/icons'
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { deriveDaySummaryCardView } from '@orbit/shared/chat/day-summary-core'
import { createUseHabitBlockLog } from '@orbit/shared/hooks/habit-block-log-core'
import type { DaySummaryCard as DaySummaryCardData } from '@orbit/shared/types/chat'
import { BlockFrame, useReadActionScope } from './read-block-frame'
import { ReadBlockError } from './read-block-error'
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
  const [shownCount, setShownCount] = useState(20)
  const view = deriveDaySummaryCardView({ daySummary, occurrences, pendingIds, failedIds, shownCount, readScope, log, t })
  const rows = view.rowModels.map((row) => (
    <HabitBlockRow
      key={row.id}
      title={row.title}
      emoji={row.emoji}
      error={row.error}
      label={row.openLabel}
      onOpen={() => navigate(`/habits/${row.id}?date=${daySummary.date}`)}
      control={<DaySummaryControl readOnly={row.readOnly} disabled={row.disabled} label={row.actionLabel} onToggle={() => view.toggle(row.id)}><HabitCheck status={row.status} label={row.statusLabel} /></DaySummaryControl>}
    />
  ))
  return <div className="w-full">
    <BlockFrame {...view.frameState} title={view.frameTitle} count={null} items={[
      { id: 'overdue', wrapLabel: true, label: t('chat.daySummary.overdue'), control: <span className="tabular-nums">{daySummary.overdueCount}</span> },
      ...(!daySummary.read ? [{ id: 'streak', wrapLabel: true, label: t('chat.daySummary.streak'), control: <span className="tabular-nums">{daySummary.currentStreak}</span> }] : []),
    ]}
      body={<>{view.showWheel ? <DayWheel rows={view.rowModels} done={view.done} due={daySummary.due} ofLabel={view.wheelOfLabel} label={view.wheelAriaLabel} /> : null}<div className="flex flex-col gap-2">{rows}</div><p className="text-sm text-[var(--fg-3)]">{view.summaryLine}</p>{view.rowCountLine ? <p className="text-sm text-[var(--fg-3)]">{view.rowCountLine}</p> : null}</>}
      actions={<>{view.visibleRows.length < view.payloadRows.length ? <IconButton label={t('chat.recordList.more')} onClick={() => setShownCount((count) => count + 20)}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton> : null}<ReadBlockError query={occurrences} state={view.frameState.state} /></>} />
  </div>
}
