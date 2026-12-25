'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { createTokensV2 } from '@/lib/theme'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import type { RepeatReminderOptions } from '@orbit/shared/types/habit'
import { DEFAULT_REMINDER_TIMES, formatHabitReminderLabel, getAccountDay } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'
import { ReminderSection } from './reminder-section'
import { ScheduledReminderSection } from './scheduled-reminder-section'

interface HabitReminderEditorsProps {
  tokens: ReturnType<typeof createTokensV2>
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
export function HabitFixedReminderEditors({ formHelpers, reminderTimes, onReminderTimesChange, showError, tokens }: Readonly<HabitReminderEditorsProps>) {
  const { t } = useTranslation()
  const { profile } = useProfile()
  const { form, isGeneral } = formHelpers
  const dueTime = useWatch({ control: form.control, name: 'dueTime' }) ?? ''
  const reminderEnabled = useWatch({ control: form.control, name: 'reminderEnabled' }) ?? false
  const scheduledReminders = useWatch({ control: form.control, name: 'scheduledReminders' }) ?? []
  const dueDate = useWatch({ control: form.control, name: 'dueDate' })
  const itemType = useWatch({ control: form.control, name: 'itemType' })
  if (isGeneral) return null
  const timeZone = profile?.timeZone
  const clockReminders = <ScheduledReminderSection tokens={tokens} reminderEnabled={reminderEnabled} scheduledReminders={scheduledReminders} offsetReminderCount={dueTime ? reminderTimes.length : 0} hideDayBefore={itemType === 'task' && timeZone !== undefined && dueDate === getAccountDay(new Date(), timeZone)} onSetScheduledReminders={(items) => form.setValue('scheduledReminders', items, { shouldDirty: true })} onValidationError={showError} />
  if (!dueTime) return clockReminders
  return <ReminderSection tokens={tokens} reminderEnabled={reminderEnabled} reminderTimes={reminderTimes} onReminderTimesChange={onReminderTimesChange} reminderLabel={(minutes) => formatHabitReminderLabel(minutes, t)} scheduledReminderCount={scheduledReminders.length} onValidationError={showError}>{clockReminders}</ReminderSection>
}
