import { useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { Time24 } from '@orbit/shared/contracts/forms'
import { createUseSetTimeReminders, reminderAmountText, REMINDER_OFFSET_SIDES, REMINDER_OFFSET_UNITS, type ReminderOffsetSide, type ReminderOffsetUnit } from '@orbit/shared/hooks'
import { useAfterTypedTimes } from '@/hooks/use-after-typed-times'
import type { ScheduledReminderTime, ScheduledReminderWhen } from '@orbit/shared/types/habit'
import { agreeHourArticle, formatHabitReminderLabel, goalAmountFromStepper, readTypedNumber } from '@orbit/shared/utils'
import { Answers } from '@/components/kit/answers'
import { NumberStepper } from '@/components/kit/number-stepper'
import { ToolPill } from '@/components/kit/tool-pill'
import { Caption } from '@/components/kit/words'
import { Clock, Hourglass, Plus } from '@/components/ui/icons'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useHabitFormInteraction } from './habit-form-interaction'
import { ReminderHour } from './reminder-hour'

const useSetTimeReminders = createUseSetTimeReminders({ useState })

const UNIT_LABELS = { min: 'habits.form.reminderUnitMin', hours: 'habits.form.reminderUnitHours', days: 'habits.form.reminderUnitDays' } as const
const SIDE_LABELS = { before: 'habits.form.reminderBefore', after: 'habits.form.reminderAfter' } as const
const FIRST_AMOUNT = 45
const FIRST_CLOCK: Time24 = '20:00'

function OffsetTool({ onAdd }: Readonly<{ onAdd: (amount: number, unit: ReminderOffsetUnit, side: ReminderOffsetSide) => void }>) {
  const { t, i18n } = useTranslation()
  const { guard } = useHabitFormInteraction()
  const [typed, setTyped] = useState(String(FIRST_AMOUNT))
  const [unit, setUnit] = useState<ReminderOffsetUnit>('min')
  const [side, setSide] = useState<ReminderOffsetSide>('before')
  const amount = readTypedNumber(typed, i18n.language) ?? 0
  const add = guard(() => onAdd(amount, unit, side))
  return <>
    <Caption>{t('habits.form.reminderCustomLabel')}</Caption>
    <NumberStepper value={amount} lessLabel={t('habits.form.reminderLess')} moreLabel={t('habits.form.reminderMore')} onChange={(next) => setTyped(goalAmountFromStepper(next, i18n.language))}
      typing={{ text: typed, label: t('habits.form.reminderCustomLabel'), onText: (text) => setTyped(reminderAmountText(text)), onSubmit: add }} />
    <Answers label={t('habits.form.reminderCustomUnit')} value={unit} onChange={setUnit} options={REMINDER_OFFSET_UNITS.map((value) => ({ value, label: t(UNIT_LABELS[value]) }))} />
    <Answers label={t('habits.form.reminderDirection')} value={side} onChange={setSide} options={REMINDER_OFFSET_SIDES.map((value) => ({ value, label: t(SIDE_LABELS[value]) }))} />
    <View><ToolPill icon={Plus} onPress={add}>{t('common.add')}</ToolPill></View>
  </>
}

function ClockTool({ hideDayBefore, onAdd }: Readonly<{ hideDayBefore: boolean; onAdd: (when: ScheduledReminderWhen, time: string) => void }>) {
  const { t } = useTranslation()
  const { guard } = useHabitFormInteraction()
  const [when, setWhen] = useState<ScheduledReminderWhen>('same_day')
  const [time, setTime] = useState<Time24>(FIRST_CLOCK)
  const add = useAfterTypedTimes(() => onAdd(when, time))
  return <>
    {hideDayBefore ? null : <Answers label={t('habits.form.scheduledReminder')} value={when} onChange={setWhen} options={[
      { value: 'day_before', label: t('habits.form.scheduledReminderDayBefore') },
      { value: 'same_day', label: t('habits.form.scheduledReminderSameDay') },
    ]} />}
    <ReminderHour label={t('habits.form.scheduledReminderTime')} value={time} onChange={setTime} />
    <View><ToolPill icon={Plus} onPress={guard(add)}>{t('common.add')}</ToolPill></View>
  </>
}

interface SetTimeRemindersProps {
  hasTime: boolean
  offsets: readonly number[]
  clocks: readonly ScheduledReminderTime[]
  hideDayBefore: boolean
  onOffsetsChange: (offsets: number[]) => void
  onClocksChange: (clocks: ScheduledReminderTime[]) => void
  onRefuse: (message: string) => void
}

/** The reminders at set times. Each one is an answer that goes on and off, and two tools add the ones that the list does not have. */
export function SetTimeReminders({ onRefuse, ...input }: Readonly<SetTimeRemindersProps>) {
  const { t } = useTranslation()
  const { guard } = useHabitFormInteraction()
  const { displayTime } = useTimeFormat()
  const list = useSetTimeReminders({ ...input, onRefuse: (key, values) => onRefuse(t(key, values)) })
  const clockLabel = ({ when, time }: ScheduledReminderTime) => agreeHourArticle(t(when === 'day_before' ? 'habits.form.scheduledReminderDayBeforeAt' : 'habits.form.scheduledReminderSameDayAt', { time: displayTime(time) }))
  return <>
    {list.tool || list.reminders.length === 0 ? null : <Answers multiple label={t('habits.sentence.reminderChoices')} value={list.on} onChange={guard(list.toggle)}
      options={list.reminders.map((reminder) => ({ value: reminder.id, disabled: reminder.disabled, label: reminder.kind === 'offset' ? formatHabitReminderLabel(reminder.minutes, (key) => t(key)) : clockLabel(reminder.reminder) }))} />}
    {list.notice ? <Caption>{t(list.notice.key, { count: list.notice.count })}</Caption> : null}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {input.hasTime ? <ToolPill icon={Hourglass} expanded={list.tool === 'offset'} disabled={!list.canAddOffset} onPress={() => list.pressTool('offset')}>{t('habits.form.reminderAddOffset')}</ToolPill> : null}
      <ToolPill icon={Clock} expanded={list.tool === 'clock'} disabled={!list.canAddClock} onPress={() => list.pressTool('clock')}>{t('habits.form.reminderAddClock')}</ToolPill>
    </View>
    {list.tool === 'offset' ? <OffsetTool onAdd={list.addOffset} /> : null}
    {list.tool === 'clock' ? <ClockTool hideDayBefore={input.hideDayBefore} onAdd={list.addClock} /> : null}
  </>
}
