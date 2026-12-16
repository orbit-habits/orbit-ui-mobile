import { z } from 'zod'
import { habitScheduleSchema, relativeReminderTimeSchema, scheduledReminderTimeSchema } from './habit'

export const mutationTypeSchema = z.enum([
  'createHabit', 'updateHabit', 'deleteHabit', 'restoreHabit', 'logHabit', 'skipHabit',
  'undoSkipHabit',
  'reorderHabits', 'updateChecklist', 'duplicateHabit', 'moveHabitParent', 'createSubHabit',
  'bulkCreateHabits', 'bulkDeleteHabits', 'bulkCascadeDeleteHabits', 'bulkRestoreHabits', 'bulkLogHabits', 'bulkSkipHabits', 'bulkMoveHabitParent',
  'createGoal', 'updateGoal', 'deleteGoal', 'restoreGoal', 'updateGoalProgress', 'updateGoalStatus', 'reorderGoals', 'linkGoalHabits',
  'createTag', 'updateTag', 'deleteTag', 'restoreTag', 'assignTags',
  'markNotificationRead', 'markAllNotificationsRead', 'deleteNotification', 'deleteAllNotifications',
  'setName', 'setLanguage', 'setWeekStartDay', 'setClockFormat', 'setColorScheme', 'setThemePreference', 'setTimeZone', 'setAiSummary', 'setProactiveAstra', 'setMascotMotion', 'setMarketingConsent',
  'completeOnboarding', 'dismissCalendarPrompt', 'dismissImportPrompt', 'resetProfile',
  'createApiKey', 'deleteApiKey',
])
export type MutationType = z.infer<typeof mutationTypeSchema>

export const mutationScopeSchema = z.enum([
  'habits',
  'goals',
  'tags',
  'notifications',
  'profile',
  'apiKeys',
  'calendar',
])
export type MutationScope = z.infer<typeof mutationScopeSchema>

export const mutationEntityTypeSchema = z.enum([
  'habit',
  'goal',
  'tag',
  'notification',
  'profile',
  'apiKey',
])
export type MutationEntityType = z.infer<typeof mutationEntityTypeSchema>

export const queuedMutationStatusSchema = z.enum(['pending', 'syncing', 'failed'])
export type QueuedMutationStatus = z.infer<typeof queuedMutationStatusSchema>

export const parentPromptContinuationSchema = z.array(z.object({
  habitId: z.string(),
  date: z.string(),
  mode: z.enum(['log', 'skip']),
}))
export type ParentPromptContinuation = z.infer<typeof parentPromptContinuationSchema>

export const queuedMutationSchema = z.object({
  id: z.string(),
  timestamp: z.number(),
  type: mutationTypeSchema,
  endpoint: z.string(),
  method: z.enum(['POST', 'PUT', 'DELETE']),
  payload: z.unknown(),
  retries: z.number(),
  maxRetries: z.number(),
  scope: mutationScopeSchema.optional(),
  entityType: mutationEntityTypeSchema.optional(),
  status: queuedMutationStatusSchema.optional(),
  dedupeKey: z.string().nullable().optional(),
  targetEntityId: z.string().nullable().optional(),
  clientEntityId: z.string().nullable().optional(),
  dependsOn: z.array(z.string()).optional(),
  suppressParentSettlement: z.boolean().optional(),
  parentPromptContinuation: parentPromptContinuationSchema.optional(),
  lastError: z.string().nullable().optional(),
})
export type QueuedMutation = z.infer<typeof queuedMutationSchema>
export type PersistedQueuedMutation = Omit<QueuedMutation, 'type'> & { type: string }

const syncBatchMutationSchema = z.object({
  entity: z.string(),
  action: z.string(),
  id: z.string().nullable().optional(),
  data: z.record(z.string(), z.unknown()).nullable().optional(),
})

export const syncBatchRequestSchema = z.object({
  mutations: z.array(syncBatchMutationSchema),
})
export type SyncBatchRequest = z.infer<typeof syncBatchRequestSchema>

export const syncMutationResultSchema = z.object({
  index: z.number(),
  status: z.enum(['success', 'failed']),
  error: z.string().nullable().optional(),
})
export type SyncMutationResult = z.infer<typeof syncMutationResultSchema>

export const syncBatchResponseSchema = z.object({
  processed: z.number(),
  failed: z.number(),
  results: z.array(syncMutationResultSchema),
})
export type SyncBatchResponse = z.infer<typeof syncBatchResponseSchema>

const syncDeletedRefSchema = z.object({
  id: z.string(),
  deletedAtUtc: z.string(),
})

const syncEntitySetV2Schema = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.object({
    updated: z.array(itemSchema),
    deleted: z.array(syncDeletedRefSchema),
  })

const syncChecklistItemSchema = z.object({
  text: z.string(),
  isChecked: z.boolean(),
})

const syncHabitDtoSchema = z.object({
  startDate: z.iso.date().optional(),
  schedule: habitScheduleSchema.optional(),
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  emoji: z.string().nullable().optional(),
  frequencyUnit: z.string().nullable(),
  frequencyQuantity: z.number().nullable(),
  isBadHabit: z.boolean(),
  isCompleted: z.boolean(),
  dueDate: z.string(),
  dueTime: z.string().nullable(),
  dueEndTime: z.string().nullable(),
  reminderEnabled: z.boolean(),
  reminderTimes: z.array(z.number()),
  isGeneral: z.boolean(),
  isFlexible: z.boolean(),
  slipAlertEnabled: z.boolean(),
  checklistItems: z.array(syncChecklistItemSchema),
  scheduledReminders: z.array(scheduledReminderTimeSchema),
  relativeReminders: z.array(relativeReminderTimeSchema).nullable().optional(),
  endDate: z.string().nullable(),
  position: z.number().nullable(),
  parentHabitId: z.string().nullable(),
  createdAtUtc: z.string(),
  updatedAtUtc: z.string(),
})

const syncHabitLogDtoSchema = z.object({
  id: z.string(),
  habitId: z.string(),
  date: z.string(),
  value: z.number(),
  createdAtUtc: z.string(),
  updatedAtUtc: z.string(),
})

const syncGoalDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  targetValue: z.number(),
  currentValue: z.number(),
  unit: z.string(),
  status: z.string(),
  type: z.string(),
  deadline: z.string().nullable(),
  position: z.number(),
  createdAtUtc: z.string(),
  updatedAtUtc: z.string(),
  completedAtUtc: z.string().nullable(),
  streakSyncedAtUtc: z.string().nullable(),
  isProgressDerived: z.boolean().optional(),
})

const syncGoalProgressLogDtoSchema = z.object({
  id: z.string(),
  goalId: z.string(),
  value: z.number(),
  previousValue: z.number(),
  note: z.string().nullable(),
  createdAtUtc: z.string(),
  updatedAtUtc: z.string(),
})

const syncTagDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  createdAtUtc: z.string(),
  updatedAtUtc: z.string(),
})

const syncNotificationDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  url: z.string().nullable(),
  habitId: z.string().nullable(),
  isRead: z.boolean(),
  createdAtUtc: z.string(),
  updatedAtUtc: z.string(),
})

const syncChecklistTemplateDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  items: z.array(z.string()),
  createdAtUtc: z.string(),
  updatedAtUtc: z.string(),
})

export const syncChangesV2ResponseSchema = z.object({
  habits: syncEntitySetV2Schema(syncHabitDtoSchema),
  habitLogs: syncEntitySetV2Schema(syncHabitLogDtoSchema),
  goals: syncEntitySetV2Schema(syncGoalDtoSchema),
  goalProgressLogs: syncEntitySetV2Schema(syncGoalProgressLogDtoSchema),
  tags: syncEntitySetV2Schema(syncTagDtoSchema),
  notifications: syncEntitySetV2Schema(syncNotificationDtoSchema),
  checklistTemplates: syncEntitySetV2Schema(syncChecklistTemplateDtoSchema),
  serverTimestamp: z.string(),
  version: z.number(),
})
export type SyncChangesV2Response = z.infer<typeof syncChangesV2ResponseSchema>
