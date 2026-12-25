import { useTranslation } from 'react-i18next'
import type { RepeatReminderOptions } from '@orbit/shared/types/habit'
import { REPEAT_REMINDER_INTERVALS, repeatReminderClock, repeatReminderInstant } from '@orbit/shared/utils/repeat-reminders'
import { getAccountDateTime, toTime24 } from '@orbit/shared/utils'
import { Answers } from '@/components/kit/answers'
import { Caption } from '@/components/kit/words'
import { useHabitFormInteraction } from './habit-form-interaction'
import { ReminderHour } from './reminder-hour'

interface RepeatReminderFieldsProps {
  value: RepeatReminderOptions
  timeZone?: string | null
  onChange: (value: RepeatReminderOptions) => void
}

/** The editor of a repeat reminder: the interval, the start, and the active hours. */
export function RepeatReminderFields({ value, timeZone, onChange }: Readonly<RepeatReminderFieldsProps>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const { guard } = useHabitFormInteraction()
  const start = value.startAtUtc ?? new Date().toISOString()
  const zoneKnown = timeZone !== undefined
  const allDay = value.activeStart == null && value.activeEnd == null
  const startAt = (clock: string) => {
    if (!zoneKnown) return
    const instant = repeatReminderInstant(getAccountDateTime(new Date(start), timeZone).date, clock, timeZone)
    if (instant) onChange({ ...value, startAtUtc: instant })
  }
  return <>
    <Caption>{t('habits.form.repeatInterval')}</Caption>
    <Answers label={t('habits.form.repeatInterval')} value={String(value.intervalMinutes)} onChange={guard((interval: string) => onChange({ ...value, intervalMinutes: Number(interval) }))}
      options={REPEAT_REMINDER_INTERVALS.map((minutes) => ({ value: String(minutes), label: minutes < 60 ? t('habits.form.repeatMinutes', { count: minutes }) : t('habits.form.repeatHours', { count: minutes / 60 }) }))} />
    <ReminderHour label={t('habits.form.repeatStart')} value={zoneKnown ? toTime24(repeatReminderClock(start, timeZone)) : ''} disabled={!zoneKnown} onChange={startAt} />
    <Answers multiple label={t('habits.form.repeatAllDay')} value={allDay ? ['allDay'] : []} options={[{ value: 'allDay', label: t('habits.form.repeatAllDay') }]}
      onChange={guard(() => onChange({ ...value, activeStart: allDay ? '' : null, activeEnd: allDay ? '' : null }))} />
    {allDay ? null : <>
      <ReminderHour label={t('habits.form.repeatActiveStart')} value={toTime24(value.activeStart?.slice(0, 5) ?? '')} onChange={(activeStart) => onChange({ ...value, activeStart })} />
      <ReminderHour label={t('habits.form.repeatActiveEnd')} value={toTime24(value.activeEnd?.slice(0, 5) ?? '')} onChange={(activeEnd) => onChange({ ...value, activeEnd })} />
    </>}
  </>
}
