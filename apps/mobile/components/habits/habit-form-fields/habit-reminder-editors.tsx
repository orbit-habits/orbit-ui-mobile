'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useWatch } from 'react-hook-form'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import type { RepeatReminderOptions } from '@orbit/shared/types/habit'
import { DEFAULT_REMINDER_TIMES, getAccountDay } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'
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
  const { profile } = useProfile()
  const { form, isGeneral } = formHelpers
  const dueTime = useWatch({ control: form.control, name: 'dueTime' }) ?? ''
  const scheduledReminders = useWatch({ control: form.control, name: 'scheduledReminders' }) ?? []
  const dueDate = useWatch({ control: form.control, name: 'dueDate' })
  const itemType = useWatch({ control: form.control, name: 'itemType' })
  if (isGeneral) return null
  const timeZone = profile?.timeZone
  return <SetTimeReminders hasTime={dueTime !== ''} offsets={reminderTimes} clocks={scheduledReminders} hideDayBefore={itemType === 'task' && timeZone !== undefined && dueDate === getAccountDay(new Date(), timeZone)}
    onOffsetsChange={onReminderTimesChange} onClocksChange={(items) => form.setValue('scheduledReminders', items, { shouldDirty: true })} onRefuse={showError} />
}
