'use client'

import { useTranslations } from 'next-intl'
import type { RepeatReminderOptions } from '@orbit/shared/types/habit'
import { REPEAT_REMINDER_INTERVALS, repeatReminderClock, repeatReminderInstant } from '@orbit/shared/utils/repeat-reminders'
import { getAccountDateTime, toTime24 } from '@orbit/shared/utils'
import { Select } from '@/components/ui/select'
import { TimeField } from '@/components/ui/time-field'
import { ListRow } from '@/components/ui/list-row'

interface RepeatReminderFieldsProps {
  value: RepeatReminderOptions
  timeZone?: string | null
  onChange: (value: RepeatReminderOptions) => void
}

/** The editor of a repeat reminder: the interval, the start, and the active hours. */
export function RepeatReminderFields({ value, timeZone, onChange }: Readonly<RepeatReminderFieldsProps>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const start = value.startAtUtc ?? new Date().toISOString()
  const zoneKnown = timeZone !== undefined
  const allDay = value.activeStart == null && value.activeEnd == null
  const options = REPEAT_REMINDER_INTERVALS.map((minutes) => ({ value: String(minutes), label: minutes < 60 ? t('habits.form.repeatMinutes', { count: minutes }) : t('habits.form.repeatHours', { count: minutes / 60 }) }))
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex min-w-0 flex-col gap-2"><span className="text-sm font-medium text-[var(--fg-2)]">{t('habits.form.repeatInterval')}</span><Select label={t('habits.form.repeatInterval')} value={String(value.intervalMinutes)} options={options} onChange={(interval) => onChange({ ...value, intervalMinutes: Number(interval) })} /></div>
      <TimeField label={t('habits.form.repeatStart')} value={zoneKnown ? toTime24(repeatReminderClock(start, timeZone)) : ''} disabled={!zoneKnown} onChange={(clock) => { if (!zoneKnown) return; const instant = repeatReminderInstant(getAccountDateTime(new Date(start), timeZone).date, clock, timeZone); if (instant) onChange({ ...value, startAtUtc: instant }) }} />
      <div><ListRow placement="field" title={t('habits.form.repeatAllDay')} toggle={{ checked: allDay, onChange: (checked) => onChange({ ...value, activeStart: checked ? null : '', activeEnd: checked ? null : '' }) }} /></div>
      {!allDay ? <div className="flex min-w-0 flex-col gap-3">
        <TimeField label={t('habits.form.repeatActiveStart')} value={toTime24(value.activeStart?.slice(0, 5) ?? '')} onChange={(activeStart) => onChange({ ...value, activeStart })} />
        <TimeField label={t('habits.form.repeatActiveEnd')} value={toTime24(value.activeEnd?.slice(0, 5) ?? '')} onChange={(activeEnd) => onChange({ ...value, activeEnd })} />
      </div> : null}
    </div>
  )
}
