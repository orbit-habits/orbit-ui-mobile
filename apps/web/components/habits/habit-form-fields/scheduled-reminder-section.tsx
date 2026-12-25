import { agreeHourArticle, toTime24 } from '@orbit/shared/utils'

import { useTimeFormat } from '@/hooks/use-time-format'
import { useState } from 'react'
import { X } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import type { ScheduledReminderWhen } from '@orbit/shared/types/habit'
import { MAX_SCHEDULED_REMINDERS, MAX_REMINDERS_PER_HABIT, validateScheduledReminders } from '@orbit/shared/validation'
import { TimeField } from '@/components/ui/time-field'
import type { Time24 } from '@orbit/shared/contracts/forms'
import { RadioGroup, RadioItem } from '@/components/ui/radio-group'

function ReminderWhenOption({ label, selected, onSelect }: Readonly<{ label: string; selected: boolean; onSelect: () => void }>) {
  return (
    <RadioItem selected={selected} onSelect={onSelect}><button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`chip flex-1 justify-center focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--fg-1)] ${selected ? 'chip-active' : ''}`}
    >{label}</button></RadioItem>
  )
}

interface ScheduledReminderSectionProps {
  hideDayBefore?: boolean
  reminderEnabled: boolean
  scheduledReminders: Array<{ when: ScheduledReminderWhen; time: string }> | undefined
  onSetScheduledReminders: (reminders: Array<{ when: ScheduledReminderWhen; time: string }>) => void
  onValidationError: (message: string) => void
  offsetReminderCount?: number
  t: ReturnType<typeof useTranslations>
}

export function ScheduledReminderSection({
  hideDayBefore = false,
  reminderEnabled, scheduledReminders,
  onSetScheduledReminders, onValidationError,
  offsetReminderCount = 0, t,
}: Readonly<ScheduledReminderSectionProps>) {
  const { displayTime } = useTimeFormat()

  const [when, setWhen] = useState<ScheduledReminderWhen>('same_day')


  const atScheduledLimit = (scheduledReminders?.length ?? 0) >= MAX_SCHEDULED_REMINDERS
  const atRelativeLimit = (scheduledReminders?.length ?? 0) + offsetReminderCount >= MAX_REMINDERS_PER_HABIT
  const atLimit = atScheduledLimit || atRelativeLimit

  function addScheduledReminder(time: Time24) {
    if (atRelativeLimit) {
      onValidationError(t('habits.form.relativeReminderMax', { count: MAX_REMINDERS_PER_HABIT }))
      return
    }
    const current = scheduledReminders ?? []
    const candidate = [...current, { when: hideDayBefore ? 'same_day' as const : when, time }]
    const validationErrorKey = validateScheduledReminders(candidate)
    if (validationErrorKey) {
      onValidationError(t(validationErrorKey))
      return
    }
    onSetScheduledReminders(candidate)

  }

  function removeScheduledReminder(index: number) {
    const current = scheduledReminders ?? []
    onSetScheduledReminders(current.filter((_, i) => i !== index))
  }

  function scheduledReminderLabel(sr: { when: ScheduledReminderWhen; time: string }): string {
    const timeDisplay = displayTime(sr.time)
    if (sr.when === 'day_before') {
      return agreeHourArticle(t('habits.form.scheduledReminderDayBeforeAt', { time: timeDisplay }))
    }
    return agreeHourArticle(t('habits.form.scheduledReminderSameDayAt', { time: timeDisplay }))
  }

  return (
    <div className="flex flex-col gap-2">
      {reminderEnabled && (
        <div className="flex flex-col gap-2">
          {(scheduledReminders?.length ?? 0) > 0 && (
            <div data-reminder-chips className="flex flex-wrap gap-2 pb-2">
              {(scheduledReminders ?? []).map((sr, idx) => (
                <span
                  key={`${sr.when}-${sr.time}`}
                  data-reminder-chip className="inline-flex max-w-full items-center gap-1 rounded-[12px] bg-[rgba(var(--primary-rgb),0.12)] px-3 py-2 text-[var(--fg-1)]"
                  style={{ fontFamily: 'var(--font-sans)', fontSize: '0.75rem', fontWeight: 500 }}
                >
                  <span className="min-w-0 break-words">{scheduledReminderLabel(sr)}</span>
                  <button type="button" aria-label={t('habits.form.removeScheduledReminder')} className="habit-control-motion press-hit-layer grid shrink-0 rounded-full enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] place-items-center min-h-[var(--touch-min)] min-w-[var(--touch-min)] enabled:hover:text-[var(--fg-2)]" onClick={() => removeScheduledReminder(idx)}>
                    <X size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div>
            {atLimit && (
              <p className="text-sm text-[var(--fg-3)]">{atRelativeLimit ? t('habits.form.relativeReminderMax', { count: MAX_REMINDERS_PER_HABIT }) : t('habits.form.scheduledReminderMax')}</p>
            )}

            {!atLimit && (
              <div className="flex flex-col gap-2">
                {hideDayBefore ? null : <>
                  <h4 className="text-sm font-medium text-[var(--fg-2)]">{t('habits.form.scheduledReminder')}</h4>
                  <RadioGroup className="flex flex-wrap gap-2" aria-label={t('habits.form.scheduledReminder')}>
                    <ReminderWhenOption label={t('habits.form.scheduledReminderDayBefore')} selected={when === 'day_before'} onSelect={() => setWhen('day_before')} />
                    <ReminderWhenOption label={t('habits.form.scheduledReminderSameDay')} selected={when === 'same_day'} onSelect={() => setWhen('same_day')} />
                  </RadioGroup>
                </>}

                <div className="flex flex-col gap-2">
                  <TimeField
                    commitOnBlur
                    label={t('habits.form.scheduledReminderTime')}
                    placeholder={t('habits.form.scheduledReminderTimePlaceholder')}
                    value={toTime24('')}
                    onChange={addScheduledReminder}
                  />

                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
