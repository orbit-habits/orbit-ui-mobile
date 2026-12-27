import { z } from 'zod'

export const aiPlanStepSchema = z.object({
  id: z.string(),
  text: z.string(),
  status: z.string(),
  tool: z.string(),
  phase: z.enum(['execution', 'approval']),
  toolCallId: z.string().nullish(),
  pendingOperationId: z.uuid().nullish(),
})

export const aiPlanSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  steps: z.array(aiPlanStepSchema),
})

export type AiPlanStep = z.infer<typeof aiPlanStepSchema>
export type AiPlan = z.infer<typeof aiPlanSchema>
