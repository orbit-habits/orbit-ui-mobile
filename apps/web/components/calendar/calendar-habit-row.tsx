'use client'

import { calendarHabitName } from '@orbit/shared/utils'
import { DetailLink } from '@/components/ui/detail-link'
import { HabitCheck } from '@/components/kit/habit-check'
import { HabitMark } from '@/components/kit/habit-mark'
import { Check, X } from '@/components/ui/icons'

interface CalendarHabitRowProps {
  href?: string
  title: string
  emoji?: string | null
  meta: string
  checked: boolean
  statusLabel: string
  onCheck?: (checked: boolean) => void
  checkLabel?: string
  bad?: boolean
  loading?: boolean
  disabled?: boolean
  onOpen: () => void
}

/** One habit of one day: its mark, its name and its hour, and the round check when the day can still be logged. */
export function CalendarHabitRow({ href, title, emoji, meta, checked, statusLabel, onCheck, checkLabel, bad = false, loading = false, disabled = false, onOpen }: Readonly<CalendarHabitRowProps>) {
  const status = (
    <span className={`k-dot${checked ? ' k-on' : ''}`} aria-hidden="true">
      {bad ? <X size={16} strokeWidth={3} aria-hidden="true" /> : <Check size={16} strokeWidth={3.2} aria-hidden="true" />}
    </span>
  )
  return (
    <div data-scene="row" className={`k-row${checked && !bad ? ' k-done' : ''}`} aria-busy={loading || undefined}>
      <DetailLink href={href} className="k-open text-start" disabled={disabled} aria-label={calendarHabitName(title, meta, statusLabel)} onClick={onOpen}>
        <HabitMark emoji={emoji} title={title} decorative />
        <span className="k-txt"><b>{title}</b>{meta ? <>{' '}<small>{meta}</small></> : null}</span>
        {onCheck ? null : status}
      </DetailLink>
      {onCheck ? (
        <HabitCheck checked={checked} small slip={bad} label={checkLabel ?? title} disabled={disabled} pending={loading} onPress={() => onCheck(!checked)} />
      ) : null}
    </div>
  )
}
