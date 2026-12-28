import { z } from 'zod'
import { aiPlanSchema } from './ai-plan'
import { aiNextActionSchema } from './ai-offer'
import { serverValueSchema } from '../chat/server-value-aliases'

const agentRiskClassSchema = z.enum(['Low', 'Destructive', 'High'])

const agentConfirmationRequirementSchema = z.enum([
  'None',
  'FreshConfirmation',
  'StepUp',
])

const agentOperationStatusSchema = z.enum([
  'Succeeded',
  'Failed',
  'PendingConfirmation',
  'Denied',
  'UnsupportedByPolicy',
])

export const pendingOperationChangeSchema = z.object({
  entityId: z.string(),
  entityName: z.string(),
  entityEmoji: z.string().nullish(),
  field: z.string(),
  oldValue: z.string().nullable(),
  newValue: z.string().nullable(),
  valueType: z.string(),
  proposedValue: z.unknown().nullable().optional(),
  isEditable: z.boolean().optional(),
  provenance: z.enum(['requested', 'stored', 'suggested']).nullish(),
  removal: z.object({
    offerKey: z.string(),
    field: z.string(),
    fields: z.array(z.string()).nullish(),
  }).nullish(),
})
export type PendingOperationChange = z.infer<typeof pendingOperationChangeSchema>

export const pendingOperationFieldOptionSchema = z.object({
  value: z.json(),
  label: z.string(),
})

export const pendingOperationFieldOptionsSchema = z.object({
  field: z.string(),
  required: z.boolean(),
  options: z.array(pendingOperationFieldOptionSchema),
})
export type PendingOperationFieldOptions = z.infer<typeof pendingOperationFieldOptionsSchema>

export const habitPlacementSchema = z.enum(['sub_habit', 'checklist_item', 'new_parent'])
export type HabitPlacement = z.infer<typeof habitPlacementSchema>

export const pendingOperationPlacementSchema = z.object({
  selected: habitPlacementSchema,
  recommended: habitPlacementSchema,
  reasonKey: z.string(),
  reason: z.object({ en: z.string(), 'pt-BR': z.string() }),
  alternatives: z.array(habitPlacementSchema),
  destinationId: z.uuid(),
  destinationName: z.string(),
})
export type PendingOperationPlacement = z.infer<typeof pendingOperationPlacementSchema>

export interface PendingOperationSubItem {
  entityId?: string | null
  name: string
  state: string
  emoji?: string | null
  subItems?: PendingOperationSubItem[] | null
}

/** One item inside an item of a preview, as it stands after the approval: `new`, `moves` or `stays`. */
export const pendingOperationSubItemSchema: z.ZodType<PendingOperationSubItem> = z.lazy(() => z.object({
  entityId: z.string().nullish(),
  name: z.string(),
  state: z.string(),
  emoji: z.string().nullish(),
  subItems: z.array(pendingOperationSubItemSchema).nullish(),
}))

export const pendingOperationItemSchema = z.object({
  itemId: z.string(),
  entityId: z.string().nullable(),
  entityName: z.string(),
  entityDetail: z.string().nullish(),
  entityEmoji: z.string().nullish(),
  habitType: z.string().nullish(),
  fields: z.array(pendingOperationChangeSchema),
  stateFingerprint: z.string(),
  removesData: z.boolean().nullable().optional(),
  fieldOptions: z.array(pendingOperationFieldOptionsSchema).nullable().optional(),
  placement: pendingOperationPlacementSchema.nullish(),
  subItems: z.array(pendingOperationSubItemSchema).nullish(),
})
export type PendingOperationItem = z.infer<typeof pendingOperationItemSchema>

export const pendingOperationChangePreviewSchema = z.object({
  changes: z.array(pendingOperationChangeSchema),
  changeTargetCount: z.number(),
  items: z.array(pendingOperationItemSchema).nullable().optional(),
  previewFingerprint: z.string().nullable().optional(),
})
export type PendingOperationChangePreview = z.infer<typeof pendingOperationChangePreviewSchema>

export const revisedPendingOperationItemSchema = z.object({
  itemId: z.string(),
  edits: z.record(z.string(), z.unknown()).nullable().optional(),
  placement: habitPlacementSchema.nullish(),
  removeSuggestedFields: z.array(z.string()).nullish(),
})

export const revisePendingOperationRequestSchema = z.object({
  previewFingerprint: z.string(),
  items: z.array(revisedPendingOperationItemSchema),
  clientContext: z.record(z.string(), z.unknown()).nullish(),
})
export type RevisePendingOperationRequest = z.infer<typeof revisePendingOperationRequestSchema>

export const pendingOperationRevisionResultSchema = z.object({
  plan: aiPlanSchema.nullish(),
  isSuccess: z.boolean(),
  error: z.string().nullable(),
  pendingOperationId: z.string().nullable(),
  preview: pendingOperationChangePreviewSchema.nullable(),
  cancelled: z.boolean(),
})
export type PendingOperationRevisionResult = z.infer<typeof pendingOperationRevisionResultSchema>

export const pendingAgentOperationSchema = z.object({
  id: z.string(),
  capabilityId: serverValueSchema,
  displayName: z.string(),
  summary: z.string(),
  riskClass: agentRiskClassSchema,
  confirmationRequirement: agentConfirmationRequirementSchema,
  expiresAtUtc: z.string(),
  changes: z.array(pendingOperationChangeSchema).nullable().optional(),
  changeTargetCount: z.number().nullable().optional(),
  items: z.array(pendingOperationItemSchema).nullable().optional(),
  previewFingerprint: z.string().nullable().optional(),
  actionKey: serverValueSchema.nullable().optional(),
  nextAction: aiNextActionSchema.nullish().catch(null),
  staysAlone: z.array(pendingOperationSubItemSchema).nullish().catch(null),
})
export type PendingAgentOperation = z.infer<typeof pendingAgentOperationSchema>

export const pendingAgentOperationConfirmationSchema = z.object({
  plan: aiPlanSchema.nullish(),
  pendingOperationId: z.string(),
  confirmationToken: z.string(),
  expiresAtUtc: z.string(),
})
export type PendingAgentOperationConfirmation = z.infer<
  typeof pendingAgentOperationConfirmationSchema
>

export const agentStepUpChallengeSchema = z.object({
  challengeId: z.string(),
  pendingOperationId: z.string(),
  expiresAtUtc: z.string(),
})
export type AgentStepUpChallenge = z.infer<typeof agentStepUpChallengeSchema>

export const agentPolicyDenialSchema = z.object({
  operationId: z.string(),
  sourceName: serverValueSchema,
  riskClass: agentRiskClassSchema,
  confirmationRequirement: agentConfirmationRequirementSchema,
  reason: z.string(),
  pendingOperationId: z.string().nullable().optional(),
})
export type AgentPolicyDenial = z.infer<typeof agentPolicyDenialSchema>

export const agentOperationResultSchema = z.object({
  operationId: z.string(),
  sourceName: serverValueSchema,
  riskClass: agentRiskClassSchema,
  confirmationRequirement: agentConfirmationRequirementSchema,
  status: agentOperationStatusSchema,
  summary: z.string().nullable().optional(),
  targetId: z.string().nullable().optional(),
  targetName: z.string().nullable().optional(),
  policyReason: z.string().nullable().optional(),
  pendingOperationId: z.string().nullable().optional(),
  payload: z.unknown().nullable().optional(),
  access: z.enum(['read', 'write']).optional(),
  errorCode: z.string().nullable().optional(),
})
export type AgentOperationResult = z.infer<typeof agentOperationResultSchema>

export const agentExecuteOperationResponseSchema = z.object({
  plan: aiPlanSchema.nullish(),
  operation: agentOperationResultSchema,
  pendingOperation: pendingAgentOperationSchema.nullable().optional(),
  policyDenial: agentPolicyDenialSchema.nullable().optional(),
  nextAction: aiNextActionSchema.nullish().catch(null),
})
export type AgentExecuteOperationResponse = z.infer<typeof agentExecuteOperationResponseSchema>
