'use client'

import { useTranslations } from 'next-intl'
import type { HabitUnderstandingProps } from '@orbit/shared/utils'

type WeekdayPickerProps = Pick<HabitUnderstandingProps, 'days' | 'daily' | 'dayOptions' | 'onToggleDay' | 'proposed' | 'scheduleLocked'> & { label: string }

export function WeekdayPicker({ days, daily = false, dayOptions, onToggleDay, proposed = false, scheduleLocked = false, label }: Readonly<WeekdayPickerProps>) {
  const t = useTranslations()
  return (
    <fieldset aria-label={label} className="min-w-0 k-week" data-proposed={proposed || undefined}>
      {dayOptions.map((day) => {
        const selected = daily || days.includes(day.value)
        return <button key={day.value} type="button" aria-pressed={selected} data-scene={selected ? 'week-day' : undefined} aria-label={day.accessibleLabel} disabled={scheduleLocked} className={selected ? 'k-on' : undefined} onClick={() => onToggleDay(day.value)}>{t(`onboarding.flow.when.days.${day.value.toLowerCase()}`)}</button>
      })}
    </fieldset>
  )
}
