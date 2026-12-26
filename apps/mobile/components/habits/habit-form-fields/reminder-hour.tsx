import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Time24 } from '@orbit/shared/contracts/forms'
import { clockValue, minutesOfClock, toTime24 } from '@orbit/shared/utils'
import { Answers } from '@/components/kit/answers'
import { HourRuler } from '@/components/kit/hour-ruler'
import { Caption } from '@/components/kit/words'
import { TimeField } from '@/components/ui/time-field'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useHabitFormInteraction } from './habit-form-interaction'

interface ReminderHourProps {
  label: string
  value: Time24 | ''
  disabled?: boolean
  onChange: (value: Time24) => void
}

/** One time of a reminder: the ruler for a half hour, and a field for each other time. With no time yet it is the empty field. */
export function ReminderHour({ label, value, disabled: unavailable = false, onChange }: Readonly<ReminderHourProps>) {
  const { t } = useTranslation()
  const { displayTime } = useTimeFormat()
  const interaction = useHabitFormInteraction()
  const disabled = unavailable || interaction.disabled
  const [writing, setWriting] = useState(false)
  const minutes = minutesOfClock(value)
  const exact = writing || value === '' || minutes % 30 !== 0
  const change = interaction.guard((next: string) => { const time = toTime24(next); if (time) onChange(time) })
  const toggle = () => {
    if (!exact) { setWriting(true); return }
    setWriting(false)
    change(clockValue(minutes - (minutes % 30)))
  }
  return <>
    {exact
      ? <TimeField label={label} value={value} disabled={disabled} onTyping={() => setWriting(true)} onChange={change} />
      : <><Caption>{label}</Caption><HourRuler value={value} label={label} uses12HourClock={/[ap]\.?\s?m/i.test(displayTime('13:00'))} formatTime={displayTime} onChange={change} /></>}
    {value === '' ? null : <Answers multiple label={label} value={exact ? ['exact'] : []} onChange={toggle} options={[{ value: 'exact', label: t('habits.flow.time.freeLabel'), disabled }]} />}
  </>
}
