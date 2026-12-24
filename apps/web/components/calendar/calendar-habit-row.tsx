'use client'

import { HabitCheck } from '@/components/kit/habit-check'
import { HabitMark } from '@/components/kit/habit-mark'
import { Check, X } from '@/components/ui/icons'

interface CalendarHabitRowProps {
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
export function CalendarHabitRow({ title, emoji, meta, checked, statusLabel, onCheck, checkLabel, bad = false, loading = false, disabled = false, onOpen }: Readonly<CalendarHabitRowProps>) {
  return (
    <div data-scene="row" className={`k-row${checked ? ' k-done' : ''}`} aria-busy={loading || undefined}>
      <button type="button" className="k-open text-start" disabled={disabled} aria-label={`${title}, ${statusLabel}`} onClick={onOpen}>
        <HabitMark emoji={emoji} title={title} />
        <span className="k-txt"><b>{title}</b>{meta ? <small>{meta}</small> : null}</span>
      </button>
      {onCheck ? (
        <HabitCheck checked={checked} small label={checkLabel ?? title} disabled={disabled || loading} onPress={() => onCheck(!checked)} />
      ) : (
        <span className={`k-dot${checked ? ' k-on' : ''}`} role="img" aria-label={statusLabel}>
          {bad ? <X size={16} strokeWidth={3} aria-hidden="true" /> : <Check size={16} strokeWidth={3.2} aria-hidden="true" />}
        </span>
      )}
    </div>
  )
}
