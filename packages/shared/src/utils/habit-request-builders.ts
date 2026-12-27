import type {
  CreateHabitRequest,
  CreateSubHabitRequest,
  NormalizedHabit,
  RescheduleSuggestion,
  UpdateHabitRequest,
  RelativeReminderTime,
} from '../types/habit'
import { clockValue, minutesOfClock } from './hour-ruler'
import { hasHabitMonthDaySchedule, type HabitFormData } from '../validation'

export type { HabitFormData }

function normalizeHabitEmoji(emoji: string | null | undefined): string | null {
  const normalized = emoji?.trim() ?? ''
  return normalized.length > 0 ? normalized : null
}

type HabitRequestDraft = Partial<CreateHabitRequest>

function assignCreateDate(request: HabitRequestDraft, values: HabitFormData, useStartDate: boolean): void {
  if (!values.dueDate) return
  if (useStartDate && (values.isFlexible || values.frequencyUnit)) request.startDate = values.dueDate
  else request.dueDate = values.dueDate
}

function applyScheduleFields(
  req: HabitRequestDraft,
  data: HabitFormData,
  useStartDate = false,
): void {
  assignCreateDate(req, data, useStartDate)
  if (data.isFlexible || data.frequencyUnit) req.intervalWeeks = data.intervalWeeks ?? 1
  if ((data.isFlexible || data.frequencyUnit) && data.endDate) req.endDate = data.endDate
  if (data.isFlexible) {
    req.isFlexible = true
    if (data.frequencyUnit) req.frequencyUnit = data.frequencyUnit
    if (data.frequencyQuantity) req.frequencyQuantity = data.frequencyQuantity
  } else if (data.frequencyUnit) {
    req.frequencyUnit = data.frequencyUnit
    req.frequencyQuantity = data.frequencyQuantity ?? undefined
    if (data.days.length) req.days = data.days
    if (hasHabitMonthDaySchedule(data) && data.monthDays.length) req.monthDays = data.monthDays
  }
}

function applyReminderFields(
  req: HabitRequestDraft,
  data: HabitFormData,
  reminderTimes: number[],
): void {
  if (data.dueTime) {
    req.dueTime = data.dueTime
    if (data.dueEndTime) req.dueEndTime = data.dueEndTime
  }
  if (data.repeatReminder && data.reminderEnabled) {
    Object.assign(req, { repeatReminder: data.repeatReminder, reminderEnabled: true, reminderTimes: [], scheduledReminders: [], relativeReminders: [] })
    return
  }
  if (data.dueTime) {
    req.reminderEnabled = data.reminderEnabled
    req.reminderTimes = []
    req.relativeReminders = data.reminderEnabled
      ? buildRelativeReminders(reminderTimes, data.scheduledReminders)
      : []
    return
  }
  req.relativeReminders = []
  if (data.reminderEnabled && data.scheduledReminders.length > 0) {
    req.reminderEnabled = true
    req.scheduledReminders = data.scheduledReminders
  }
}

function buildRelativeReminders(
  reminderTimes: number[],
  scheduledReminders: HabitFormData['scheduledReminders'],
): RelativeReminderTime[] {
  return [
    ...reminderTimes.map((minutesBefore) => ({ minutesBefore })),
    ...scheduledReminders.map(({ when, time }) => ({ when, time })),
  ]
}

export function buildSubHabitRequest(
  data: HabitFormData,
  reminderTimes: number[],
  tagIds: string[],
): CreateSubHabitRequest {
  const req: CreateSubHabitRequest = { title: data.title }
  if (data.description) req.description = data.description
  const emoji = normalizeHabitEmoji(data.emoji)
  if (emoji) req.emoji = emoji
  if (!data.isGeneral) {
    applyScheduleFields(req, data)
    applyReminderFields(req, data, reminderTimes)
  }
  if (data.isGeneral && data.repeatReminder) applyReminderFields(req, data, reminderTimes)
  if (data.isBadHabit) {
    req.isBadHabit = true
    req.slipAlertEnabled = data.slipAlertEnabled
  }
  if (data.checklistItems.length) req.checklistItems = data.checklistItems
  if (tagIds.length) req.tagIds = tagIds
  return req
}

export function filledSubHabitTitles(subHabits: readonly string[]): string[] {
  return subHabits.filter((value) => value.trim().length > 0)
}

export function buildCreateHabitRequest(
  data: HabitFormData,
  reminderTimes: number[],
  tagIds: string[],
  goalIds: string[],
  subHabits: string[],
): CreateHabitRequest {
  const req: CreateHabitRequest = {
    title: data.title,
    isBadHabit: data.isBadHabit,
  }
  if (data.description) req.description = data.description
  const emoji = normalizeHabitEmoji(data.emoji)
  if (emoji) req.emoji = emoji
  if (data.isGeneral) {
    req.isGeneral = true
  } else {
    applyScheduleFields(req, data, true)
    applyReminderFields(req, data, reminderTimes)
  }
  if (data.isGeneral && data.repeatReminder) applyReminderFields(req, data, reminderTimes)
  if (data.isBadHabit) req.slipAlertEnabled = data.slipAlertEnabled
  if (data.checklistItems.length) req.checklistItems = data.checklistItems
  if (tagIds.length) req.tagIds = tagIds
  if (goalIds.length) req.goalIds = goalIds
  const filtered = filledSubHabitTitles(subHabits)
  if (filtered.length) req.subHabits = filtered
  return req
}

function applyUpdateScheduleFields(
  request: UpdateHabitRequest,
  data: HabitFormData,
  isOneTime: boolean,
  originalEndDate: string,
): void {
  if (data.dueDate) {
    if (isOneTime) request.dueDate = data.dueDate
    else request.startDate = data.dueDate
  }
  if (data.endDate) {
    request.endDate = data.endDate
  } else if (originalEndDate) {
    request.clearEndDate = true
  }
  if (isOneTime) return
  request.frequencyUnit = data.frequencyUnit ?? undefined
  request.frequencyQuantity = data.frequencyQuantity ?? undefined
  if (data.isFlexible || data.frequencyUnit) request.intervalWeeks = data.intervalWeeks ?? 1
  if (data.days.length) request.days = data.days
  if (hasHabitMonthDaySchedule(data)) request.monthDays = data.monthDays
}

function applyUpdateReminderFields(
  request: UpdateHabitRequest,
  data: HabitFormData,
  reminderTimes: number[],
): void {
  if (data.dueTime) {
    request.dueTime = data.dueTime
    request.dueEndTime = data.dueEndTime || undefined
  }
  if (data.repeatReminder === null || (data.repeatReminder && !data.reminderEnabled)) request.clearRepeatReminder = true
  if (data.repeatReminder && data.reminderEnabled) {
    Object.assign(request, { repeatReminder: data.repeatReminder, reminderEnabled: true, reminderTimes: [], scheduledReminders: [], relativeReminders: [] })
    return
  }
  if (data.dueTime) {
    request.reminderEnabled = data.reminderEnabled
    request.reminderTimes = []
    request.relativeReminders = data.reminderEnabled
      ? buildRelativeReminders(reminderTimes, data.scheduledReminders)
      : []
    return
  }
  request.relativeReminders = []
  if (data.reminderEnabled && data.scheduledReminders.length > 0) {
    request.reminderEnabled = true
    request.reminderTimes = []
    request.scheduledReminders = data.scheduledReminders
    return
  }
  request.reminderEnabled = false
  request.reminderTimes = []
  request.scheduledReminders = []
}

function moveEndTime(habit: Pick<NormalizedHabit, 'dueTime' | 'dueEndTime'>, dueTime: string): string | null {
  if (!habit.dueTime || !habit.dueEndTime) return null
  const end = minutesOfClock(dueTime) + minutesOfClock(habit.dueEndTime) - minutesOfClock(habit.dueTime)
  return end < 24 * 60 ? clockValue(end) : null
}

/**
 * Builds the habit-update payload that applies an AI reschedule suggestion to a habit. It carries the
 * habit's identity fields (so the existing update path does not wipe them) and overwrites only the
 * schedule — cadence, days, due date, and optional time — from the suggestion. Reminders, checklist,
 * goals, and end date are intentionally omitted so the update path preserves them.
 */
export function buildRescheduleUpdateRequest(
  habit: NormalizedHabit,
  suggestion: RescheduleSuggestion,
): UpdateHabitRequest {
  const request: UpdateHabitRequest = {
    title: habit.title,
    isBadHabit: habit.isBadHabit,
    emoji: normalizeHabitEmoji(habit.emoji),
    dueDate: suggestion.dueDate,
  }
  if (habit.description) request.description = habit.description

  if (suggestion.frequencyUnit) {
    request.frequencyUnit = suggestion.frequencyUnit
    request.frequencyQuantity = suggestion.frequencyQuantity ?? 1
    if (suggestion.days.length > 0) request.days = suggestion.days
  }

  if (suggestion.dueTime) {
    request.dueTime = suggestion.dueTime
    const dueEndTime = moveEndTime(habit, suggestion.dueTime)
    if (dueEndTime) request.dueEndTime = dueEndTime
  } else if (habit.dueTime) {
    request.dueTime = habit.dueTime
    if (habit.dueEndTime) request.dueEndTime = habit.dueEndTime
  }

  return request
}

export function buildUpdateHabitRequest(
  data: HabitFormData,
  isOneTime: boolean,
  originalEndDate: string,
  reminderTimes: number[],
  selectedGoalIds: string[],
): UpdateHabitRequest {
  const request: UpdateHabitRequest = {
    title: data.title,
    isBadHabit: data.isBadHabit,
    isGeneral: data.isGeneral,
    isFlexible: data.isFlexible,
  }
  request.description = data.description
  request.emoji = normalizeHabitEmoji(data.emoji)

  if (!data.isGeneral) {
    applyUpdateScheduleFields(request, data, isOneTime, originalEndDate)
    applyUpdateReminderFields(request, data, reminderTimes)
  }

  if (data.isGeneral && data.repeatReminder !== undefined) applyUpdateReminderFields(request, data, reminderTimes)
  request.slipAlertEnabled = data.isBadHabit ? data.slipAlertEnabled : false
  request.checklistItems = data.checklistItems
  request.goalIds = selectedGoalIds
  return request
}
