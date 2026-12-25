'use client'
'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import type { RepeatReminderOptions } from '@orbit/shared/types/habit'
import { DEFAULT_REMINDER_TIMES, getAccountDay } from '@orbit/shared/utils'
import { useAccountTimeZone } from '@/hooks/use-account-time-zone'
import { SetTimeReminders } from './set-time-reminders'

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
  const timeZone = useAccountTimeZone()
  const { form, isGeneral } = formHelpers
  const dueTime = form.watch('dueTime') ?? ''
  const scheduledReminders = form.watch('scheduledReminders') ?? []
  if (isGeneral) return null
  return <SetTimeReminders hasTime={dueTime !== ''} offsets={reminderTimes} clocks={scheduledReminders} hideDayBefore={form.watch('itemType') === 'task' && timeZone !== undefined && form.watch('dueDate') === getAccountDay(new Date(), timeZone)}
    onOffsetsChange={onReminderTimesChange} onClocksChange={(items) => form.setValue('scheduledReminders', items, { shouldDirty: true })} onRefuse={showError} />
}
