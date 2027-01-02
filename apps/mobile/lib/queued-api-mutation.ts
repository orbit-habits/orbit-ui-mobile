import {
  isQueuedResult,
  runQueuedMutation,
  type QueuedMarker,
  type QueuedMutationBuildOptions,
} from './offline-mutations'
import type { QueuedMutation } from '@orbit/shared/types/sync'
import { validateResolvedHabitReferences } from './habit-update-request'
import { apiClient } from './api-client'
import { getMutationResponseSchema } from './mutation-response-schemas'

export { isQueuedResult }

export async function performQueuedApiMutation<
  TResult = void,
  TQueuedResult = TResult | QueuedMarker,
>({
  execute,
  queuedResult,
  queuedResultFactory,
  isCurrent,
  manualRetry,
  ...mutation
}: QueuedMutationBuildOptions & {
  execute?: (mutation: QueuedMutation) => Promise<TResult>
  isCurrent?: () => boolean
  manualRetry?: boolean
  queuedResult?: TResult
  queuedResultFactory?: (mutationId: string, retained: boolean) => TQueuedResult
}): Promise<TResult | TQueuedResult> {
  return runQueuedMutation({
    mutation,
    isCurrent,
    manualRetry,
    execute:
      execute ??
      (async (resolvedMutation) => {
        validateResolvedHabitReferences(resolvedMutation.type, resolvedMutation.payload)
        return apiClient<TResult>(
          resolvedMutation.endpoint,
          {
            method: resolvedMutation.method,
            idempotencyKey: resolvedMutation.id,
            ...(isCurrent && { isCurrent }),
            body:
              resolvedMutation.payload === undefined
                ? undefined
                : JSON.stringify(resolvedMutation.payload),
          },
          getMutationResponseSchema<TResult>(resolvedMutation.type),
        )
      }),
    queuedResult,
    queuedResultFactory,
  })
}
