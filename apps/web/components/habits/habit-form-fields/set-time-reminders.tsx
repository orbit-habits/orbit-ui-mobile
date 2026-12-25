'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Time24 } from '@orbit/shared/contracts/forms'
import { createUseSetTimeReminders, REMINDER_OFFSET_SIDES, REMINDER_OFFSET_UNITS, type ReminderOffsetSide, type ReminderOffsetUnit, type ReminderTool } from '@orbit/shared/hooks'
import type { ScheduledReminderTime, ScheduledReminderWhen } from '@orbit/shared/types/habit'
import { agreeHourArticle, formatHabitReminderLabel } from '@orbit/shared/utils'
import { Answers } from '@/components/kit/answers'
import { NumberStepper } from '@/components/kit/number-stepper'
import { ToolPill } from '@/components/kit/tool-pill'
import { Caption } from '@/components/kit/words'
import { Clock, Hourglass, Plus } from '@/components/ui/icons'
import { useTimeFormat } from '@/hooks/use-time-format'
import { ReminderHour } from './reminder-hour'

const useSetTimeReminders = createUseSetTimeReminders({ useState })

const UNIT_LABELS = { min: 'habits.form.reminderUnitMin', hours: 'habits.form.reminderUnitHours', days: 'habits.form.reminderUnitDays' } as const
const SIDE_LABELS = { before: 'habits.form.reminderBefore', after: 'habits.form.reminderAfter' } as const
const FIRST_AMOUNT = 45
const FIRST_CLOCK: Time24 = '20:00'

function OffsetTool({ onAdd }: Readonly<{ onAdd: (amount: number, unit: ReminderOffsetUnit, side: ReminderOffsetSide) => void }>) {
  const t = useTranslations()
  const [typed, setTyped] = useState(String(FIRST_AMOUNT))
  const [unit, setUnit] = useState<ReminderOffsetUnit>('min')
  const [side, setSide] = useState<ReminderOffsetSide>('before')
  const amount = Number(typed)
  const add = () => onAdd(amount, unit, side)
  return <>
    <Caption>{t('habits.form.reminderCustomLabel')}</Caption>
    <NumberStepper value={amount} lessLabel={t('habits.form.reminderLess')} moreLabel={t('habits.form.reminderMore')} onChange={(next) => setTyped(String(next))}
      typing={{ text: typed, label: t('habits.form.reminderCustomLabel'), onText: (text) => setTyped(text.replaceAll(/\D/g, '')), onSubmit: add }} />
    <Answers label={t('habits.form.reminderCustomUnit')} value={unit} onChange={setUnit} options={REMINDER_OFFSET_UNITS.map((value) => ({ value, label: t(UNIT_LABELS[value]) }))} />
    <Answers label={t('habits.form.reminderDirection')} value={side} onChange={setSide} options={REMINDER_OFFSET_SIDES.map((value) => ({ value, label: t(SIDE_LABELS[value]) }))} />
    <div><ToolPill icon={Plus} onPress={add}>{t('common.add')}</ToolPill></div>
  </>
}

function ClockTool({ hideDayBefore, onAdd }: Readonly<{ hideDayBefore: boolean; onAdd: (when: ScheduledReminderWhen, time: string) => void }>) {
  const t = useTranslations()
  const [when, setWhen] = useState<ScheduledReminderWhen>('same_day')
  const [time, setTime] = useState<Time24>(FIRST_CLOCK)
  return <>
    {hideDayBefore ? null : <Answers label={t('habits.form.scheduledReminder')} value={when} onChange={setWhen} options={[
      { value: 'day_before', label: t('habits.form.scheduledReminderDayBefore') },
      { value: 'same_day', label: t('habits.form.scheduledReminderSameDay') },
    ]} />}
    <ReminderHour label={t('habits.form.scheduledReminderTime')} value={time} onChange={setTime} />
    <div><ToolPill icon={Plus} onPress={() => onAdd(when, time)}>{t('common.add')}</ToolPill></div>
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
  const t = useTranslations()
  const { displayTime } = useTimeFormat()
  const list = useSetTimeReminders({ ...input, onRefuse: (key, values) => onRefuse(t(key, values)) })
  const clockLabel = ({ when, time }: ScheduledReminderTime) => agreeHourArticle(t(when === 'day_before' ? 'habits.form.scheduledReminderDayBeforeAt' : 'habits.form.scheduledReminderSameDayAt', { time: displayTime(time) }))
  const tools = useRef<HTMLDivElement>(null)
  const returnTo = (tool: ReminderTool) => tools.current?.querySelector<HTMLButtonElement>(`[data-tool="${tool}"] button`)?.focus()
  return <>
    {list.tool || list.reminders.length === 0 ? null : <Answers multiple label={t('habits.sentence.reminderChoices')} value={list.on} onChange={list.toggle}
      options={list.reminders.map((reminder) => ({ value: reminder.id, disabled: reminder.disabled, label: reminder.kind === 'offset' ? formatHabitReminderLabel(reminder.minutes, (key) => t(key)) : clockLabel(reminder.reminder) }))} />}
    {list.notice ? <Caption>{t(list.notice.key, { count: list.notice.count })}</Caption> : null}
    <div ref={tools} className="flex flex-wrap gap-2">
      {input.hasTime ? <span data-tool="offset"><ToolPill icon={Hourglass} expanded={list.tool === 'offset'} disabled={!list.canAddOffset} onPress={() => list.pressTool('offset')}>{t('habits.form.reminderAddOffset')}</ToolPill></span> : null}
      <span data-tool="clock"><ToolPill icon={Clock} expanded={list.tool === 'clock'} disabled={!list.canAddClock} onPress={() => list.pressTool('clock')}>{t('habits.form.reminderAddClock')}</ToolPill></span>
    </div>
    {list.tool === 'offset' ? <OffsetTool onAdd={(...offset) => { if (list.addOffset(...offset)) returnTo('offset') }} /> : null}
    {list.tool === 'clock' ? <ClockTool hideDayBefore={input.hideDayBefore} onAdd={(...clock) => { if (list.addClock(...clock)) returnTo('clock') }} /> : null}
  </>
}
