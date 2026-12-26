import type { ScheduledReminderTime, ScheduledReminderWhen } from '../types/habit'
import { HABIT_REMINDER_PRESETS } from '../utils/habit-form-helpers'
import { MAX_RELATIVE_REMINDER_MINUTES, MAX_REMINDERS_PER_HABIT, MAX_SCHEDULED_REMINDERS, MIN_RELATIVE_REMINDER_MINUTES } from '../validation/constants'
import { validateScheduledReminders } from '../validation/habit-form'
import type { StateHook } from './state-adapter'

export type ReminderOffsetUnit = 'min' | 'hours' | 'days'
export type ReminderOffsetSide = 'before' | 'after'
export type ReminderTool = 'offset' | 'clock'

export const REMINDER_OFFSET_UNITS = ['min', 'hours', 'days'] as const satisfies readonly ReminderOffsetUnit[]
export const REMINDER_OFFSET_SIDES = ['before', 'after'] as const satisfies readonly ReminderOffsetSide[]
const UNIT_MINUTES: Readonly<Record<ReminderOffsetUnit, number>> = { min: 1, hours: 60, days: 1440 }

/** One reminder of the list: an offset from the time of the habit, or a clock time. */
export type SetTimeReminder = Readonly<{ id: string; disabled: boolean } & ({ kind: 'offset'; minutes: number } | { kind: 'clock'; reminder: ScheduledReminderTime })>

/** The sentence under the list: the last reminder stays on, or no other one fits. */
export type SetTimeReminderNotice = Readonly<{ key: 'habits.form.reminderLastRequired' | 'habits.form.relativeReminderMax' | 'habits.form.scheduledReminderMax'; count: number }>

export interface SetTimeRemindersInput {
  /** A habit with no time has clock reminders only. */
  hasTime: boolean
  offsets: readonly number[]
  clocks: readonly ScheduledReminderTime[]
  hideDayBefore: boolean
  onOffsetsChange: (offsets: number[]) => void
  onClocksChange: (clocks: ScheduledReminderTime[]) => void
  /** Tells the person why a reminder was not added. */
  onRefuse: (key: string, values: { count: number }) => void
}

export interface SetTimeRemindersState {
  reminders: readonly SetTimeReminder[]
  /** The ids of the reminders that are on. */
  on: readonly string[]
  notice: SetTimeReminderNotice | null
  tool: ReminderTool | null
  canAddOffset: boolean
  canAddClock: boolean
  toggle: (id: string) => void
  pressTool: (tool: ReminderTool) => void
  /** Each add says if the reminder is on now. */
  addOffset: (amount: number, unit: ReminderOffsetUnit, side: ReminderOffsetSide) => boolean
  addClock: (when: ScheduledReminderWhen, time: string) => boolean
}

const clockId = ({ when, time }: ScheduledReminderTime) => `${when}@${time}`

function byDistance(left: number, right: number) {
  return Number(left < 0) - Number(right < 0) || Math.abs(left) - Math.abs(right)
}

/** The typed amount of an offset: digits and one decimal mark, a comma or a point. */
export function reminderAmountText(text: string): string {
  const amount = text.replaceAll(/[^\d,.]/g, '')
  const afterMark = amount.search(/[,.]/) + 1
  return amount.slice(0, afterMark) + amount.slice(afterMark).replaceAll(/[,.]/g, '')
}

/** The whole minutes of an offset, so one hour and a half is 90. Null when the amount is under a minute or out of the range. */
export function reminderOffsetMinutes(amount: number, unit: ReminderOffsetUnit, side: ReminderOffsetSide): number | null {
  const distance = Math.round(amount * UNIT_MINUTES[unit])
  if (!(distance > 0)) return null
  const minutes = side === 'after' ? -distance : distance
  return minutes < MIN_RELATIVE_REMINDER_MINUTES || minutes > MAX_RELATIVE_REMINDER_MINUTES ? null : minutes
}

/** The list of the reminders at set times. A reminder that goes off stays in the list, so the next tap turns it on again. */
export function createUseSetTimeReminders({ useState }: { useState: StateHook }): (input: SetTimeRemindersInput) => SetTimeRemindersState {
  return function useSetTimeReminders({ hasTime, offsets, clocks, hideDayBefore, onOffsetsChange, onClocksChange, onRefuse }: SetTimeRemindersInput) {
    const [seenOffsets, setSeenOffsets] = useState<readonly number[]>([])
    const [seenClocks, setSeenClocks] = useState<readonly ScheduledReminderTime[]>([])
    const [tool, setTool] = useState<ReminderTool | null>(!hasTime && clocks.length === 0 ? 'clock' : null)
    const heldOffsets = hasTime ? offsets : []
    const total = heldOffsets.length + clocks.length
    const full = total >= MAX_REMINDERS_PER_HABIT
    const clocksFull = full || clocks.length >= MAX_SCHEDULED_REMINDERS
    const on = [...heldOffsets.map(String), ...clocks.map(clockId)]
    const listedOffsets = hasTime ? [...new Set([...HABIT_REMINDER_PRESETS.map((preset) => preset.value), ...offsets, ...seenOffsets])].sort(byDistance) : []
    const offClocks = seenClocks.filter((clock) => !on.includes(clockId(clock)) && !(hideDayBefore && clock.when === 'day_before'))
    const listedClocks = [...clocks, ...offClocks].sort((left, right) => left.when.localeCompare(right.when) || left.time.localeCompare(right.time))
    const reminders: SetTimeReminder[] = [
      ...listedOffsets.map((minutes) => ({ kind: 'offset' as const, id: String(minutes), minutes, disabled: full && !on.includes(String(minutes)) })),
      ...listedClocks.map((reminder) => ({ kind: 'clock' as const, id: clockId(reminder), reminder, disabled: clocksFull && !on.includes(clockId(reminder)) })),
    ]
    const count = MAX_REMINDERS_PER_HABIT
    let notice: SetTimeReminderNotice | null = null
    if (total === 1) notice = { key: 'habits.form.reminderLastRequired', count }
    else if (full) notice = { key: 'habits.form.relativeReminderMax', count }
    else if (clocksFull) notice = { key: 'habits.form.scheduledReminderMax', count }

    const refuse = (key: string) => { onRefuse(key, { count }); return false }
    const turnOnOffset = (minutes: number) => {
      if (offsets.includes(minutes)) return true
      if (full) return refuse('habits.form.relativeReminderMax')
      onOffsetsChange([...offsets, minutes].sort((left, right) => right - left))
      return true
    }
    const turnOnClock = (reminder: ScheduledReminderTime) => {
      if (full) return refuse('habits.form.relativeReminderMax')
      const next = [...clocks, reminder]
      const error = validateScheduledReminders(next)
      if (error) return refuse(error)
      onClocksChange(next)
      return true
    }
    const toggle = (id: string) => {
      const pressed = reminders.find((reminder) => reminder.id === id)
      if (!pressed) return
      if (!on.includes(id)) {
        if (pressed.kind === 'offset') turnOnOffset(pressed.minutes)
        else turnOnClock(pressed.reminder)
        return
      }
      if (total === 1) return
      if (pressed.kind === 'offset') {
        setSeenOffsets((seen) => [...seen, pressed.minutes])
        onOffsetsChange(offsets.filter((minutes) => minutes !== pressed.minutes))
        return
      }
      setSeenClocks((seen) => [...seen.filter((clock) => clockId(clock) !== id), pressed.reminder])
      onClocksChange(clocks.filter((clock) => clockId(clock) !== id))
    }
    const added = (done: boolean) => { if (done) setTool(null); return done }
    const addOffset = (amount: number, unit: ReminderOffsetUnit, side: ReminderOffsetSide) => {
      const minutes = reminderOffsetMinutes(amount, unit, side)
      return added(minutes === null ? refuse('habits.form.invalidRelativeReminder') : turnOnOffset(minutes))
    }
    const addClock = (when: ScheduledReminderWhen, time: string) => added(turnOnClock({ when: hideDayBefore ? 'same_day' : when, time }))
    return {
      reminders, on, notice, toggle, addOffset, addClock,
      tool: (tool === 'offset' && full) || (tool === 'clock' && clocksFull) ? null : tool,
      canAddOffset: !full, canAddClock: !clocksFull,
      pressTool: (pressed: ReminderTool) => setTool((open) => (open === pressed ? null : pressed)),
    }
  }
}
