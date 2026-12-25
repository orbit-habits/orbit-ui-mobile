'use client'

import type { HabitUnderstandingProps, HabitRepeatIntervalProps } from '@orbit/shared/utils'
import { MAX_HABIT_INTERVAL_WEEKS } from '@orbit/shared/types/habit'
import { Minus, Plus } from '@/components/ui/icons'
import { WeekdayPicker } from '@/components/ui/weekday-picker'

type ScheduleCorrectionProps = Pick<HabitUnderstandingProps, 'days' | 'daily' | 'dayOptions' | 'quantity' | 'scheduleLocked' | 'onToggleDay' | 'onQuantityChange' | 'labels' | 'proposed'> & { showCount: boolean; hidden?: boolean }

export function ScheduleCorrections({ hidden = false, proposed = false, days, daily = false, dayOptions, quantity, showCount, scheduleLocked = false, onToggleDay, onQuantityChange, labels }: Readonly<ScheduleCorrectionProps>) {
  if (hidden) return null
  return (
    <>
      <div className="pt-6"><WeekdayPicker label={labels.days} days={days} daily={daily} dayOptions={dayOptions} proposed={proposed} scheduleLocked={scheduleLocked} onToggleDay={onToggleDay} /></div>
      {showCount ? (
        <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
          <button type="button" aria-label={labels.less} disabled={scheduleLocked} className="habit-control-motion press-hit-layer grid size-[var(--touch-min)] place-items-center rounded-full border-0 bg-[var(--bg-well)] text-[var(--fg-2)] shadow-[inset_0_0_0_1px_var(--hairline)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--fg-1)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] disabled:opacity-40" onClick={() => onQuantityChange(Math.max(1, quantity - 1))}>
            <Minus size={20} strokeWidth={2} aria-hidden="true" />
          </button>
          <span className={`min-w-7 text-center text-xl tabular-nums ${proposed ? 'text-[var(--fg-3)]' : ''}`}>{quantity}</span>
          <button type="button" aria-label={labels.more} disabled={scheduleLocked} className="habit-control-motion press-hit-layer grid size-[var(--touch-min)] place-items-center rounded-full border-0 bg-[var(--bg-well)] text-[var(--fg-2)] shadow-[inset_0_0_0_1px_var(--hairline)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--fg-1)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] disabled:opacity-40" onClick={() => onQuantityChange(quantity + 1)}>
            <Plus size={20} strokeWidth={2} aria-hidden="true" />
          </button>
          <span className="whitespace-nowrap text-sm text-[var(--fg-3)]">{labels.count(quantity)}</span>
        </div>
      ) : null}
    </>
  )
}

export function HabitRepeatInterval({ visible, intervalWeeks, scheduleLocked = false, onIntervalWeeksChange, labels }: Readonly<HabitRepeatIntervalProps>) {
  if (!visible) return null
  return (
    <div className="k-mini flex-wrap">
      <button type="button" className="k-ib" aria-label={labels.repeatLess} disabled={scheduleLocked || intervalWeeks <= 1} onClick={() => onIntervalWeeksChange(Math.max(1, intervalWeeks - 1))}>
        <Minus size={20} strokeWidth={2} aria-hidden="true" />
      </button>
      <b>{labels.repeat(intervalWeeks)}</b>
      <button type="button" className="k-ib" aria-label={labels.repeatMore} disabled={scheduleLocked || intervalWeeks >= MAX_HABIT_INTERVAL_WEEKS} onClick={() => onIntervalWeeksChange(Math.min(MAX_HABIT_INTERVAL_WEEKS, intervalWeeks + 1))}>
        <Plus size={20} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  )
}
