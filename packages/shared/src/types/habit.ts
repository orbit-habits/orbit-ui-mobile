import { z } from 'zod'
import { utf16Length } from '../validation/utf16-length'
import { MAX_BULK_OPERATION_SIZE } from '../api/constants'
import { habitLogSchema } from './calendar'
import { MAX_HABIT_DESCRIPTION_LENGTH, MAX_HABIT_TITLE_LENGTH, MAX_TAGS_PER_HABIT } from '../validation/constants'

export const habitScheduleSchema = z.enum(['OneTime', 'Recurring', 'Flexible', 'General'])
export type HabitSchedule = z.infer<typeof habitScheduleSchema>

export const frequencyUnitSchema = z.enum(['Day', 'Week', 'Month', 'Year'])
export const MAX_HABIT_INTERVAL_WEEKS = 52
export const habitMonthDaysSchema = z.array(z.number().int().min(1).max(31))

export type FrequencyUnit = z.infer<typeof frequencyUnitSchema>

const instanceStatusSchema = z.enum(['Pending', 'Completed', 'Overdue'])

export const scheduledReminderWhenSchema = z.enum(['day_before', 'same_day'])

export type ScheduledReminderWhen = z.infer<typeof scheduledReminderWhenSchema>

const bulkItemStatusSchema = z.enum(['Success', 'Failed'])

const habitInstanceSchema = z.object({
  date: z.string(),
  status: instanceStatusSchema,
  logId: z.string().nullable(),
})

type HabitInstance = z.infer<typeof habitInstanceSchema>

export const habitTagSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
})

export type HabitTag = z.infer<typeof habitTagSchema>

export const suggestedTagSchema = z.object({
  name: z.string(),
  color: z.string(),
  isExisting: z.boolean(),
  id: z.string().nullable(),
})

export type SuggestedTag = z.infer<typeof suggestedTagSchema>

export const suggestTagsResponseSchema = z.object({
  tags: z.array(suggestedTagSchema),
})

export type SuggestTagsResponse = z.infer<typeof suggestTagsResponseSchema>

const searchMatchFieldSchema = z.object({
  field: z.enum(['title', 'description', 'tag', 'child']),
  value: z.string().nullable(),
})

type SearchMatchField = z.infer<typeof searchMatchFieldSchema>

export const checklistItemSchema = z.object({
  text: z.string(),
  isChecked: z.boolean(),
})

export type ChecklistItem = z.infer<typeof checklistItemSchema>

export const scheduledReminderTimeRequestSchema = z.object({
  when: scheduledReminderWhenSchema,
  time: z.string(),
})

export type ScheduledReminderTime = z.infer<typeof scheduledReminderTimeRequestSchema>

export const relativeReminderTimeRequestSchema = z.object({
  minutesBefore: z.number().int().nullable().optional(),
  when: scheduledReminderWhenSchema.nullable().optional(),
  time: z.string().nullable().optional(),
})

export type RelativeReminderTime = z.infer<typeof relativeReminderTimeRequestSchema>

const reminderWhenResponseSchema = z.enum(['same_day', 'day_before', 'SameDay', 'DayBefore'])
  .transform((when): ScheduledReminderWhen => {
    if (when === 'SameDay') return 'same_day'
    if (when === 'DayBefore') return 'day_before'
    return when
  })

const API_TIME_ONLY_PATTERN = /^((?:[01]\d|2[0-3]):[0-5]\d):[0-5]\d(?:\.\d{1,7})?$/

function dropReminderClockSeconds(time: string): string {
  return API_TIME_ONLY_PATTERN.exec(time)?.[1] ?? time
}

export const scheduledReminderTimeSchema = scheduledReminderTimeRequestSchema.extend({
  when: reminderWhenResponseSchema,
  time: z.string().transform(dropReminderClockSeconds),
})

export const relativeReminderTimeSchema = relativeReminderTimeRequestSchema.extend({
  when: reminderWhenResponseSchema.nullable().optional(),
  time: z.string().transform(dropReminderClockSeconds).nullable().optional(),
})

export const repeatReminderOptionsSchema = z.object({
  intervalMinutes: z.number().int(),
  activeStart: z.string().nullish(),
  activeEnd: z.string().nullish(),
  startAtUtc: z.string().nullish(),
})

export type RepeatReminderOptions = z.infer<typeof repeatReminderOptionsSchema>

const childReminderFieldsSchema = z.object({
  nextReminderAtUtc: z.iso.datetime({ offset: true }).nullish(),
  repeatReminder: repeatReminderOptionsSchema.nullish(),
  reminderEnabled: z.boolean().nullable().optional(),
  reminderTimes: z.array(z.number()).nullable().optional(),
  scheduledReminders: z.array(scheduledReminderTimeSchema).nullable().optional(),
  relativeReminders: z.array(relativeReminderTimeSchema).nullable().optional(),
  slipAlertEnabled: z.boolean().nullable().optional(),
})

type ChildReminderFields = z.infer<typeof childReminderFieldsSchema>

const linkedGoalInfoSchema = z.object({
  id: z.string(),
  title: z.string(),
})

const searchStateFieldsSchema = z.object({
  completedOn: z.iso.date().nullish(),
  isSkippedOnDate: z.boolean().nullish(),
})

type SearchStateFields = z.infer<typeof searchStateFieldsSchema>

const baseHabitFieldsSchema = z.object({
  nextReminderAtUtc: z.iso.datetime({ offset: true }).nullish(),
  startDate: z.iso.date().optional(),
  schedule: habitScheduleSchema.optional(),
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  emoji: z.string().nullable().optional(),
  frequencyUnit: frequencyUnitSchema.nullable(),
  frequencyQuantity: z.number().nullable(),
  intervalWeeks: z.number().int().min(1).max(MAX_HABIT_INTERVAL_WEEKS).nullable().optional(),
  monthDays: habitMonthDaysSchema.nullish(),
  isBadHabit: z.boolean(),
  isCompleted: z.boolean(),
  isGeneral: z.boolean(),
  isFlexible: z.boolean(),
  days: z.array(z.string()),
  dueDate: z.string(),
  dueTime: z.string().nullable(),
  dueEndTime: z.string().nullable(),
  endDate: z.string().nullable(),
  position: z.number().nullable(),
  checklistItems: z.array(checklistItemSchema),
})

export const habitScheduleChildSchema: z.ZodType<ChildReminderFields & SearchStateFields & {
  id: string
  createdAtUtc?: string
  startDate?: string
  schedule?: HabitSchedule
  title: string
  description: string | null
  emoji?: string | null
  frequencyUnit: FrequencyUnit | null
  frequencyQuantity: number | null
  intervalWeeks?: number | null
  monthDays?: number[] | null
  isBadHabit: boolean
  isCompleted: boolean
  isGeneral: boolean
  isFlexible: boolean
  days: string[]
  dueDate: string
  dueTime: string | null
  dueEndTime: string | null
  endDate: string | null
  scheduledDates?: string[]
  isOverdue?: boolean
  position: number | null
  checklistItems: ChecklistItem[]
  tags: HabitTag[]
  children: HabitScheduleChild[]
  hasSubHabits: boolean
  flexibleTarget?: number | null
  flexibleCompleted?: number | null
  isLoggedInRange?: boolean
  cleanDays?: number | null
  instances: HabitInstance[]
  searchMatches?: SearchMatchField[] | null
}> = baseHabitFieldsSchema.extend({
  cleanDays: z.number().int().nullable().optional(),
  ...childReminderFieldsSchema.shape,
  ...searchStateFieldsSchema.shape,
  createdAtUtc: z.string().optional(),
  scheduledDates: z.array(z.string()).optional(),
  isOverdue: z.boolean().optional(),
  tags: z.array(habitTagSchema),
  children: z.lazy(() => z.array(habitScheduleChildSchema)),
  hasSubHabits: z.boolean(),
  flexibleTarget: z.number().nullable().optional(),
  flexibleCompleted: z.number().nullable().optional(),
  isLoggedInRange: z.boolean().optional(),
  instances: z.array(habitInstanceSchema),
  searchMatches: z.array(searchMatchFieldSchema).nullable().optional(),
})

export type HabitScheduleChild = z.infer<typeof habitScheduleChildSchema>

export const habitScheduleItemSchema = baseHabitFieldsSchema.extend({
  cleanDays: z.number().int().nullable().optional(),
  ...searchStateFieldsSchema.shape,
  createdAtUtc: z.string(),
  scheduledDates: z.array(z.string()),
  isOverdue: z.boolean(),
  repeatReminder: repeatReminderOptionsSchema.nullish(),
  reminderEnabled: z.boolean(),
  reminderTimes: z.array(z.number()),
  scheduledReminders: z.array(scheduledReminderTimeSchema),
  relativeReminders: z.array(relativeReminderTimeSchema).nullable().optional(),
  slipAlertEnabled: z.boolean(),
  tags: z.array(habitTagSchema),
  children: z.array(habitScheduleChildSchema),
  hasSubHabits: z.boolean(),
  flexibleTarget: z.number().nullable(),
  flexibleCompleted: z.number().nullable(),
  isLoggedInRange: z.boolean().optional(),
  linkedGoals: z.array(linkedGoalInfoSchema),
  instances: z.array(habitInstanceSchema),
  searchMatches: z.array(searchMatchFieldSchema).nullable().optional(),
})

export type HabitScheduleItem = z.infer<typeof habitScheduleItemSchema>

export function createPaginatedSchema<T extends z.ZodType>(itemSchema: T): z.ZodObject<{
  items: z.ZodArray<T>
  page: z.ZodNumber
  pageSize: z.ZodNumber
  totalCount: z.ZodNumber
  totalPages: z.ZodNumber
}> {
  return z.object({
    items: z.array(itemSchema),
    page: z.number(),
    pageSize: z.number(),
    totalCount: z.number(),
    totalPages: z.number(),
  })
}

export type PaginatedResponse<T> = {
  items: T[]
  page: number
  pageSize: number
  totalCount: number
  totalPages: number
}

export const habitDetailChildSchema: z.ZodType<ChildReminderFields & {
  id: string
  createdAtUtc?: string
  startDate?: string
  schedule?: HabitSchedule
  title: string
  description: string | null
  emoji?: string | null
  frequencyUnit: FrequencyUnit | null
  frequencyQuantity: number | null
  intervalWeeks?: number | null
  monthDays?: number[] | null
  isBadHabit: boolean
  isCompleted: boolean
  isGeneral: boolean
  isFlexible: boolean
  days: string[]
  dueDate: string
  dueTime: string | null
  dueEndTime: string | null
  endDate: string | null
  isOverdue?: boolean
  position: number | null
  checklistItems: ChecklistItem[]
  tags?: HabitTag[] | null
  children: HabitDetailChild[]
}> = baseHabitFieldsSchema.extend({
  ...childReminderFieldsSchema.shape,
  createdAtUtc: z.string().optional(),
  isOverdue: z.boolean().optional(),
  tags: z.array(habitTagSchema).nullable().optional(),
  children: z.lazy((): z.ZodArray<typeof habitDetailChildSchema> => z.array(habitDetailChildSchema)),
})

export type HabitDetailChild = z.infer<typeof habitDetailChildSchema>

export const habitDetailSchema = baseHabitFieldsSchema.extend({
  parentId: z.uuid().nullish(),
  createdAtUtc: z.string(),
  linkedGoals: z.array(linkedGoalInfoSchema).nullable().transform((goals) => goals ?? undefined).optional(),
  slipAlertEnabled: z.boolean().nullable().transform((enabled) => enabled ?? undefined).optional(),
  tags: z.array(habitTagSchema).nullable().transform((tags) => tags ?? undefined).optional(),
  repeatReminder: repeatReminderOptionsSchema.nullish(),
  reminderEnabled: z.boolean(),
  reminderTimes: z.array(z.number()),
  scheduledReminders: z.array(scheduledReminderTimeSchema),
  relativeReminders: z.array(relativeReminderTimeSchema).nullable().optional(),
  children: z.array(habitDetailChildSchema),
  scheduledStartDate: z.iso.date().nullish(),
})

export type HabitDetail = z.infer<typeof habitDetailSchema>

export const normalizedHabitSchema = baseHabitFieldsSchema.extend({
  cleanDays: z.number().int().nullable().optional(),
  ...searchStateFieldsSchema.shape,
  createdAtUtc: z.string(),
  createdAtUtcIsInherited: z.boolean().optional(),
  parentId: z.string().nullable(),
  scheduledDates: z.array(z.string()),
  isOverdue: z.boolean(),
  repeatReminder: repeatReminderOptionsSchema.nullish(),
  reminderEnabled: z.boolean(),
  reminderTimes: z.array(z.number()),
  scheduledReminders: z.array(scheduledReminderTimeRequestSchema),
  relativeReminders: z.array(relativeReminderTimeRequestSchema).nullable().optional(),
  slipAlertEnabled: z.boolean(),
  tags: z.array(habitTagSchema),
  hasSubHabits: z.boolean(),
  flexibleTarget: z.number().nullable(),
  flexibleCompleted: z.number().nullable(),
  isLoggedInRange: z.boolean(),
  linkedGoals: z.array(linkedGoalInfoSchema).optional(),
  currentStreak: z.number().optional(),
  instances: z.array(habitInstanceSchema),
  searchMatches: z.array(searchMatchFieldSchema).nullable().optional(),
  scheduledStartDate: z.iso.date().nullish(),
})

export type NormalizedHabit = z.infer<typeof normalizedHabitSchema>

export const createHabitRequestSchema = z.object({
  startDate: z.iso.date().optional(),
  title: z.string().check(utf16Length('max', MAX_HABIT_TITLE_LENGTH)),
  description: z.string().check(utf16Length('max', MAX_HABIT_DESCRIPTION_LENGTH)).optional(),
  emoji: z.string().nullable().optional(),
  frequencyUnit: frequencyUnitSchema.optional(),
  frequencyQuantity: z.number().optional(),
  intervalWeeks: z.number().int().min(1).max(MAX_HABIT_INTERVAL_WEEKS).optional(),
  monthDays: habitMonthDaysSchema.optional(),
  days: z.array(z.string()).optional(),
  isBadHabit: z.boolean().optional(),
  isGeneral: z.boolean().optional(),
  isFlexible: z.boolean().optional(),
  subHabits: z.array(z.string()).optional(),
  dueDate: z.string().optional(),
  dueTime: z.string().optional(),
  dueEndTime: z.string().optional(),
  repeatReminder: repeatReminderOptionsSchema.nullish(),
  reminderEnabled: z.boolean().optional(),
  reminderTimes: z.array(z.number()).optional(),
  scheduledReminders: z.array(scheduledReminderTimeRequestSchema).optional(),
  relativeReminders: z.array(relativeReminderTimeRequestSchema).optional(),
  slipAlertEnabled: z.boolean().optional(),
  tagIds: z.array(z.string()).optional(),
  goalIds: z.array(z.string()).optional(),
  checklistItems: z.array(checklistItemSchema).optional(),
  endDate: z.string().optional(),
})

export type CreateHabitRequest = z.infer<typeof createHabitRequestSchema>

/** The answer of the create endpoint: the id of the stored habit, which the result dialog reads back. */
export const createHabitResponseSchema = z.object({ id: z.string().min(1) })

export type CreateHabitResponse = z.infer<typeof createHabitResponseSchema>

export const habitSetupSuggestionRequestSchema = z.object({
  title: z.string(),
  language: z.string().optional(),
  stage: z.enum(['schedule', 'details']).optional(),
})

export type HabitSetupSuggestionRequest = z.infer<typeof habitSetupSuggestionRequestSchema>

export const habitSetupSuggestionSchema = z.object({
  emoji: z.string().nullable(),
  frequencyUnit: frequencyUnitSchema.nullable(),
  frequencyQuantity: z.number().nullable(),
  days: z.array(z.string()),
  isFlexible: z.boolean(),
  flexibleTarget: z.number().nullable(),
  dueTime: z.string().nullable(),
  subHabits: z.array(z.string()),
  checklistItems: z.array(z.string()),
  isComplete: z.boolean().optional(),
})

export type HabitSetupSuggestion = z.infer<typeof habitSetupSuggestionSchema>

/** The free phrase reader. The server holds a hidden cap, so every miss is `read: false`. */
export const habitPhraseReadRequestSchema = z.object({
  phrase: z.string(),
  language: z.string().optional(),
})

export type HabitPhraseReadRequest = z.infer<typeof habitPhraseReadRequestSchema>

export const habitPhraseReadSchema = habitSetupSuggestionSchema.extend({
  read: z.boolean(),
})

export type HabitPhraseReadResponse = z.infer<typeof habitPhraseReadSchema>

export const updateHabitRequestSchema = z.object({
  parentId: z.uuid().nullish(),
  clearParent: z.boolean().nullish(),
  startDate: z.iso.date().optional(),
  title: z.string().check(utf16Length('max', MAX_HABIT_TITLE_LENGTH)),
  description: z.string().check(utf16Length('max', MAX_HABIT_DESCRIPTION_LENGTH)).optional(),
  emoji: z.string().nullable().optional(),
  frequencyUnit: frequencyUnitSchema.optional(),
  frequencyQuantity: z.number().optional(),
  intervalWeeks: z.number().int().min(1).max(MAX_HABIT_INTERVAL_WEEKS).optional(),
  monthDays: habitMonthDaysSchema.optional(),
  days: z.array(z.string()).optional(),
  isBadHabit: z.boolean(),
  isGeneral: z.boolean().optional(),
  isFlexible: z.boolean().optional(),
  dueDate: z.string().optional(),
  dueTime: z.string().nullable().optional(),
  dueEndTime: z.string().nullable().optional(),
  repeatReminder: repeatReminderOptionsSchema.nullish(),
  reminderEnabled: z.boolean().optional(),
  reminderTimes: z.array(z.number()).optional(),
  scheduledReminders: z.array(scheduledReminderTimeRequestSchema).optional(),
  relativeReminders: z.array(relativeReminderTimeRequestSchema).optional(),
  slipAlertEnabled: z.boolean().optional(),
  checklistItems: z.array(checklistItemSchema).optional(),
  goalIds: z.array(z.string()).optional(),
  tagIds: z.array(z.uuid()).max(MAX_TAGS_PER_HABIT).nullish(),
  endDate: z.string().nullable().optional(),
  clearEndDate: z.boolean().optional(),
  clearRepeatReminder: z.boolean().optional(),
})

export type UpdateHabitRequest = z.infer<typeof updateHabitRequestSchema>

export const rescheduleSuggestionSchema = z.object({
  frequencyUnit: frequencyUnitSchema.nullable(),
  frequencyQuantity: z.number().nullable(),
  dueDate: z.string(),
  dueTime: z.string().nullable(),
  days: z.array(z.string()),
  rationale: z.string(),
})

export type RescheduleSuggestion = z.infer<typeof rescheduleSuggestionSchema>

export const rescheduleSuggestionResponseSchema = z.object({
  suggestion: rescheduleSuggestionSchema,
  fromCache: z.boolean(),
})

export type RescheduleSuggestionResponse = z.infer<typeof rescheduleSuggestionResponseSchema>

export const logHabitRequestSchema = z.object({
  takenAtUtc: z.string().optional(),
  reminderAtUtc: z.string().optional(),
  date: z.string().optional(),
})

export type LogHabitRequest = z.infer<typeof logHabitRequestSchema>

export const skipHabitRequestSchema = z.object({
  date: z.string().nullable().optional(),
  skipId: z.string().uuid().nullable().optional(),
})

export type SkipHabitRequest = z.infer<typeof skipHabitRequestSchema>

export const linkedGoalUpdateSchema = z.object({
  goalId: z.string(),
  title: z.string(),
  newProgress: z.number(),
  targetValue: z.number(),
})

export type LinkedGoalUpdate = z.infer<typeof linkedGoalUpdateSchema>

export const logHabitResponseSchema = z.object({
  logId: z.string(),
  isFirstCompletionToday: z.boolean(),
  previousStreak: z.number().nullish(),
  currentStreak: z.number(),
  linkedGoalUpdates: z.array(linkedGoalUpdateSchema).nullish(),
  xpEarned: z.number().nullish(),
  newAchievementIds: z.array(z.string()).nullish(),
})

export type LogHabitResponse = z.infer<typeof logHabitResponseSchema>

export const habitFullDetailSchema = z.object({
  habit: habitDetailSchema,
  metrics: z.lazy(() => habitMetricsSchema),
  logs: z.array(habitLogSchema),
})

export type HabitFullDetail = z.infer<typeof habitFullDetailSchema>

export const calendarMonthResponseSchema = z.object({
  habits: z.array(habitScheduleItemSchema),
  logs: z.record(z.string(), z.array(habitLogSchema)),
})

export type CalendarMonthResponse = z.infer<typeof calendarMonthResponseSchema>

export const habitMetricsSchema = z.object({
  currentStreak: z.number(),
  longestStreak: z.number(),
  weeklyCompletionRate: z.number(),
  monthlyCompletionRate: z.number(),
  totalCompletions: z.number(),
  lastCompletedDate: z.string().nullable(),
})

export type HabitMetrics = z.infer<typeof habitMetricsSchema>

export const bulkHabitItemSchema: z.ZodType<{
  title: string
  description?: string | null
  emoji?: string | null
  frequencyUnit?: FrequencyUnit | null
  frequencyQuantity?: number | null
  days?: string[] | null
  isBadHabit?: boolean
  isGeneral?: boolean
  isFlexible?: boolean
  dueDate?: string | null
  dueTime?: string | null
  dueEndTime?: string | null
  repeatReminder?: RepeatReminderOptions | null
  reminderEnabled?: boolean
  reminderTimes?: number[] | null
  scheduledReminders?: ScheduledReminderTime[] | null
  relativeReminders?: RelativeReminderTime[] | null
  checklistItems?: ChecklistItem[] | null
  subHabits?: BulkHabitItem[] | null
  endDate?: string | null
  googleEventId?: string | null
  tags?: string[] | null
  intervalWeeks?: number | null
}> = z.object({
  title: z.string(),
  description: z.string().nullable().optional(),
  emoji: z.string().nullable().optional(),
  frequencyUnit: frequencyUnitSchema.nullable().optional(),
  frequencyQuantity: z.number().nullable().optional(),
  days: z.array(z.string()).nullable().optional(),
  isBadHabit: z.boolean().optional(),
  isGeneral: z.boolean().optional(),
  isFlexible: z.boolean().optional(),
  dueDate: z.string().nullable().optional(),
  dueTime: z.string().nullable().optional(),
  dueEndTime: z.string().nullable().optional(),
  repeatReminder: repeatReminderOptionsSchema.nullish(),
  reminderEnabled: z.boolean().optional(),
  reminderTimes: z.array(z.number()).nullable().optional(),
  scheduledReminders: z.array(scheduledReminderTimeRequestSchema).nullable().optional(),
  relativeReminders: z.array(relativeReminderTimeRequestSchema).nullable().optional(),
  checklistItems: z.array(checklistItemSchema).nullable().optional(),
  subHabits: z.lazy(() => z.array(bulkHabitItemSchema).nullable().optional()),
  endDate: z.string().nullable().optional(),
  googleEventId: z.string().nullable().optional(),
  tags: z.array(z.string()).nullable().optional(),
  intervalWeeks: z.number().int().min(1).max(MAX_HABIT_INTERVAL_WEEKS).nullable().optional(),
})

export type BulkHabitItem = z.infer<typeof bulkHabitItemSchema>

export const bulkCreateRequestSchema = z.object({
  habits: z.array(bulkHabitItemSchema),
  fromSyncReview: z.boolean().optional(),
})

export type BulkCreateRequest = z.infer<typeof bulkCreateRequestSchema>

const bulkCreateItemResultSchema = z.object({
  index: z.number(),
  status: bulkItemStatusSchema,
  habitId: z.string().nullable(),
  title: z.string().nullable(),
  error: z.string().nullable(),
  field: z.string().nullable(),
})

export const bulkCreateResponseSchema = z.object({
  results: z.array(bulkCreateItemResultSchema),
})

export type BulkCreateResponse = z.infer<typeof bulkCreateResponseSchema>

export const partialBulkMutationSchema = z.object({
  partial: z.literal(true),
  applied_count: z.number().int(),
  total_matched: z.number().int(),
  unchanged_count: z.number().int().optional(),
})

export type PartialBulkMutation = z.infer<typeof partialBulkMutationSchema>

const bulkDeleteItemResultSchema = z.object({
  index: z.number(),
  status: bulkItemStatusSchema,
  habitId: z.string(),
  error: z.string().nullable(),
  cascadedHabitIds: z.array(z.string()).nullish(),
})

export const bulkDeleteResponseSchema = z.object({
  results: z.array(bulkDeleteItemResultSchema),
})

export type BulkDeleteResponse = z.infer<typeof bulkDeleteResponseSchema>

export const bulkRestoreRequestSchema = z.object({
  habitIds: z.array(z.string().uuid()).min(1).max(MAX_BULK_OPERATION_SIZE),
})

export type BulkRestoreRequest = z.infer<typeof bulkRestoreRequestSchema>

const bulkRestoreItemResultSchema = z.object({
  index: z.number(),
  status: bulkItemStatusSchema,
  habitId: z.string(),
  error: z.string().nullish(),
  errorCode: z.string().nullish(),
  cascadedHabitIds: z.array(z.string()).nullish(),
})

export const bulkRestoreResponseSchema = z.object({
  results: z.array(bulkRestoreItemResultSchema),
})

export type BulkRestoreResponse = z.infer<typeof bulkRestoreResponseSchema>

export type BulkMutationOutcome<TResponse> = TResponse & {
  ambiguousIds: string[]
}

export const habitsFilterSchema = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  includeOverdue: z.boolean().optional(),
  includeGeneral: z.boolean().optional(),
  isGeneral: z.boolean().optional(),
  search: z.string().optional(),
  isCompleted: z.boolean().optional(),
  frequencyUnit: z.union([frequencyUnitSchema, z.literal('none')]).optional(),
  tagIds: z.array(z.string()).optional(),
  page: z.number().optional(),
  pageSize: z.number().optional(),
})

export type HabitsFilter = z.infer<typeof habitsFilterSchema>

export const reorderHabitsRequestSchema = z.object({
  positions: z.array(
    z.object({
      habitId: z.string(),
      position: z.number(),
    }),
  ),
})

export type ReorderHabitsRequest = z.infer<typeof reorderHabitsRequestSchema>

export const moveHabitParentRequestSchema = z.object({
  parentId: z.string().nullable(),
})

export type MoveHabitParentRequest = z.infer<typeof moveHabitParentRequestSchema>

export const createSubHabitRequestSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  emoji: z.string().nullable().optional(),
  frequencyUnit: frequencyUnitSchema.optional(),
  frequencyQuantity: z.number().optional(),
  intervalWeeks: z.number().int().min(1).max(MAX_HABIT_INTERVAL_WEEKS).optional(),
  monthDays: habitMonthDaysSchema.optional(),
  days: z.array(z.string()).optional(),
  isBadHabit: z.boolean().optional(),
  dueDate: z.string().optional(),
  dueTime: z.string().optional(),
  dueEndTime: z.string().optional(),
  repeatReminder: repeatReminderOptionsSchema.nullish(),
  reminderEnabled: z.boolean().optional(),
  reminderTimes: z.array(z.number()).optional(),
  scheduledReminders: z.array(scheduledReminderTimeRequestSchema).optional(),
  relativeReminders: z.array(relativeReminderTimeRequestSchema).optional(),
  slipAlertEnabled: z.boolean().optional(),
  checklistItems: z.array(checklistItemSchema).optional(),
  tagIds: z.array(z.string()).optional(),
  endDate: z.string().optional(),
  isFlexible: z.boolean().optional(),
})

export type CreateSubHabitRequest = z.infer<typeof createSubHabitRequestSchema>

export const bulkLogItemRequestSchema = z.object({
  habitId: z.string(),
  date: z.string().optional(),
})

export type BulkLogItemRequest = z.infer<typeof bulkLogItemRequestSchema>

export const bulkSkipItemRequestSchema = z.object({
  habitId: z.string(),
  date: z.string().optional(),
  skipId: z.string().uuid().optional(),
})

export type BulkSkipItemRequest = z.infer<typeof bulkSkipItemRequestSchema>

const bulkLogItemResultSchema = z.object({
  index: z.number(),
  status: bulkItemStatusSchema,
  habitId: z.string(),
  logId: z.string().nullable(),
  error: z.string().nullable(),
})

export const bulkLogResultSchema = z.object({
  previousStreak: z.number().nullish(),
  currentStreak: z.number().nullish(),
  results: z.array(bulkLogItemResultSchema),
})

export type BulkLogResult = z.infer<typeof bulkLogResultSchema>

const bulkSkipItemResultSchema = z.object({
  index: z.number(),
  status: bulkItemStatusSchema,
  habitId: z.string(),
  error: z.string().nullable(),
  errorCode: z.string().nullable().optional(),
})

export const bulkSkipResultSchema = z.object({
  results: z.array(bulkSkipItemResultSchema),
})

export type BulkSkipResult = z.infer<typeof bulkSkipResultSchema>

export const dateInterpretationRequestSchema = z.object({ phrase: z.string(), language: z.string() })
export const dateInterpretationSchema = z.object({ date: z.iso.date().nullable(), referenceDate: z.iso.date() })
export type DateInterpretationRequest = z.infer<typeof dateInterpretationRequestSchema>
export type DateInterpretation = z.infer<typeof dateInterpretationSchema>

export const bulkMoveHabitParentRequestSchema = z.object({
  habitIds: z.array(z.string().uuid()).min(1).max(MAX_BULK_OPERATION_SIZE),
  parentId: z.string().uuid().nullable(),
})
export type BulkMoveHabitParentRequest = z.infer<typeof bulkMoveHabitParentRequestSchema>

export const bulkMoveHabitParentResultSchema = z.object({
  results: z.array(z.object({
    index: z.number().int(),
    status: bulkItemStatusSchema,
    habitId: z.string().uuid(),
    error: z.string().nullable().optional(),
    errorCode: z.string().nullable().optional(),
  })),
})
export type BulkMoveHabitParentResult = z.infer<typeof bulkMoveHabitParentResultSchema>

export const correctHabitDoseRequestSchema = z.object({ takenAtUtc: z.iso.datetime() })
