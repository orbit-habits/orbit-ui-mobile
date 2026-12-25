'use client'
'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useTranslations } from 'next-intl'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import type { RepeatReminderOptions } from '@orbit/shared/types/habit'
import { DEFAULT_REMINDER_TIMES, formatHabitReminderLabel, getAccountDay } from '@orbit/shared/utils'
import { useAccountTimeZone } from '@/hooks/use-account-time-zone'
import { ReminderSection } from './reminder-section'
import { ScheduledReminderSection } from './scheduled-reminder-section'

interface HabitReminderEditorsProps {
  formHelpers: HabitFormHelpers
  reminderTimes: number[]
  onReminderTimesChange: (times: number[]) => void
  showError: (message: string) => void
}

/** One change of the repeat reminder. A repeat drops the reminders at set times, and no repeat brings the default times back. */
export function changeHabitRepeatReminder(form: HabitFormHelpers['form'], onReminderTimesChange: (times: number[]) => void, value: RepeatReminderOptions | null) {
  form.setValue('repeatReminder', value, { shouldDirty: true })
  onReminderTimesChange(value ? [] : [...DEFAULT_REMINDER_TIMES])
  if (value) form.setValue('scheduledReminders', [], { shouldDirty: true })
}

/** The editor of the reminders at set times: the offsets from the time, then the clock reminders. An undated item has none. */
export function HabitFixedReminderEditors({ formHelpers, reminderTimes, onReminderTimesChange, showError }: Readonly<HabitReminderEditorsProps>) {
  const t = useTranslations()
  const timeZone = useAccountTimeZone()
  const { form, isGeneral } = formHelpers
  const dueTime = form.watch('dueTime') ?? ''
  const reminderEnabled = form.watch('reminderEnabled') ?? false
  const scheduledReminders = form.watch('scheduledReminders') ?? []
  if (isGeneral) return null
  const clockReminders = <ScheduledReminderSection reminderEnabled={reminderEnabled} scheduledReminders={scheduledReminders} offsetReminderCount={dueTime ? reminderTimes.length : 0} hideDayBefore={form.watch('itemType') === 'task' && timeZone !== undefined && form.watch('dueDate') === getAccountDay(new Date(), timeZone)} onSetScheduledReminders={(items) => form.setValue('scheduledReminders', items, { shouldDirty: true })} onValidationError={showError} t={t} />
  if (!dueTime) return clockReminders
  return <ReminderSection reminderEnabled={reminderEnabled} reminderTimes={reminderTimes} onReminderTimesChange={onReminderTimesChange} reminderLabel={(minutes) => formatHabitReminderLabel(minutes, t)} scheduledReminderCount={scheduledReminders.length} onValidationError={showError} t={t}>{clockReminders}</ReminderSection>
}
