import { useTranslation } from 'react-i18next'
import { View, Text } from 'react-native'
import { useHabitFormInteraction } from './habit-form-interaction'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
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
  const { t } = useTranslation()
  const { disabled, guard } = useHabitFormInteraction()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const start = value.startAtUtc ?? new Date().toISOString()
  const zoneKnown = timeZone !== undefined
  const allDay = value.activeStart == null && value.activeEnd == null
  const options = REPEAT_REMINDER_INTERVALS.map((minutes) => ({ value: String(minutes), label: minutes < 60 ? t('habits.form.repeatMinutes', { count: minutes }) : t('habits.form.repeatHours', { count: minutes / 60 }) }))
  return (
    <View style={{ gap: 24 }}>
      <View style={{ gap: 8 }}><Text style={{ color: tokens.fg2, fontSize: 14, fontFamily: 'Geist_500Medium' }}>{t('habits.form.repeatInterval')}</Text><Select label={t('habits.form.repeatInterval')} value={String(value.intervalMinutes)} options={options} onChange={guard((interval) => onChange({ ...value, intervalMinutes: Number(interval) }))} disabled={disabled} /></View>
      <TimeField label={t('habits.form.repeatStart')} value={zoneKnown ? toTime24(repeatReminderClock(start, timeZone)) : ''} disabled={disabled || !zoneKnown} onChange={guard((clock) => { if (!zoneKnown) return; const instant = repeatReminderInstant(getAccountDateTime(new Date(start), timeZone).date, clock, timeZone); if (instant) onChange({ ...value, startAtUtc: instant }) })} />
      <View><ListRow disabled={disabled} placement="field" title={t('habits.form.repeatAllDay')} toggle={{ checked: allDay, onChange: guard((checked) => onChange({ ...value, activeStart: checked ? null : '', activeEnd: checked ? null : '' })) }} /></View>
      {!allDay ? <View style={{ gap: 12 }}>
        <TimeField label={t('habits.form.repeatActiveStart')} value={toTime24(value.activeStart?.slice(0, 5) ?? '')} onChange={guard((activeStart) => onChange({ ...value, activeStart }))} disabled={disabled} />
        <TimeField label={t('habits.form.repeatActiveEnd')} value={toTime24(value.activeEnd?.slice(0, 5) ?? '')} onChange={guard((activeEnd) => onChange({ ...value, activeEnd }))} disabled={disabled} />
      </View> : null}
    </View>
  )
}
