import { z } from 'zod'
import { astraPlanSchema } from './astra-plan'
import { astraNextActionSchema } from './astra-offer'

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

export const agentCapabilitySchema = z.object({
  id: z.string(),
  displayName: z.string(),
  description: z.string(),
  domain: z.string(),
  scope: z.string(),
  riskClass: agentRiskClassSchema,
  isMutation: z.boolean(),
  isPhaseOneReadOnly: z.boolean(),
  confirmationRequirement: agentConfirmationRequirementSchema,
  planRequirement: z.string().nullable().optional(),
  featureFlagKeys: z.array(z.string()).nullable().optional(),
  chatToolNames: z.array(z.string()).nullable().optional(),
  mcpToolNames: z.array(z.string()).nullable().optional(),
  controllerActionKeys: z.array(z.string()).nullable().optional(),
})
export type AgentCapability = z.infer<typeof agentCapabilitySchema>

export const appSurfaceSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  description: z.string(),
  howToSteps: z.array(z.string()),
  notes: z.array(z.string()),
  relatedCapabilityIds: z.array(z.string()),
  relatedControllerActionKeys: z.array(z.string()),
})
export type AppSurface = z.infer<typeof appSurfaceSchema>

const userDataFieldDescriptorSchema = z.object({
  name: z.string(),
  meaning: z.string(),
  aiReadable: z.boolean(),
  aiMutableInPhaseOne: z.boolean(),
})

export const userDataCatalogEntrySchema = z.object({
  id: z.string(),
  displayName: z.string(),
  description: z.string(),
  sensitivity: z.string(),
  retentionNotes: z.string(),
  aiReadable: z.boolean(),
  aiMutableInPhaseOne: z.boolean(),
  fields: z.array(userDataFieldDescriptorSchema),
})
export type UserDataCatalogEntry = z.infer<typeof userDataCatalogEntrySchema>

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
export type PendingOperationFieldOption = z.infer<typeof pendingOperationFieldOptionSchema>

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
export type RevisedPendingOperationItem = z.infer<typeof revisedPendingOperationItemSchema>

export const revisePendingOperationRequestSchema = z.object({
  previewFingerprint: z.string(),
  items: z.array(revisedPendingOperationItemSchema),
  clientContext: z.record(z.string(), z.unknown()).nullish(),
})
export type RevisePendingOperationRequest = z.infer<typeof revisePendingOperationRequestSchema>

export const pendingOperationRevisionResultSchema = z.object({
  plan: astraPlanSchema.nullish(),
  isSuccess: z.boolean(),
  error: z.string().nullable(),
  pendingOperationId: z.string().nullable(),
  preview: pendingOperationChangePreviewSchema.nullable(),
  cancelled: z.boolean(),
})
export type PendingOperationRevisionResult = z.infer<typeof pendingOperationRevisionResultSchema>

export const pendingAgentOperationSchema = z.object({
  id: z.string(),
  capabilityId: z.string(),
  displayName: z.string(),
  summary: z.string(),
  riskClass: agentRiskClassSchema,
  confirmationRequirement: agentConfirmationRequirementSchema,
  expiresAtUtc: z.string(),
  changes: z.array(pendingOperationChangeSchema).nullable().optional(),
  changeTargetCount: z.number().nullable().optional(),
  items: z.array(pendingOperationItemSchema).nullable().optional(),
  previewFingerprint: z.string().nullable().optional(),
  actionKey: z.string().nullable().optional(),
  nextAction: astraNextActionSchema.nullish().catch(null),
})
export type PendingAgentOperation = z.infer<typeof pendingAgentOperationSchema>

export const pendingAgentOperationConfirmationSchema = z.object({
  plan: astraPlanSchema.nullish(),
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
  sourceName: z.string(),
  riskClass: agentRiskClassSchema,
  confirmationRequirement: agentConfirmationRequirementSchema,
  reason: z.string(),
  pendingOperationId: z.string().nullable().optional(),
})
export type AgentPolicyDenial = z.infer<typeof agentPolicyDenialSchema>

export const agentOperationResultSchema = z.object({
  operationId: z.string(),
  sourceName: z.string(),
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
  plan: astraPlanSchema.nullish(),
  operation: agentOperationResultSchema,
  pendingOperation: pendingAgentOperationSchema.nullable().optional(),
  policyDenial: agentPolicyDenialSchema.nullable().optional(),
  nextAction: astraNextActionSchema.nullish().catch(null),
})
export type AgentExecuteOperationResponse = z.infer<typeof agentExecuteOperationResponseSchema>
