import type { DroppedMutation } from '@/lib/offline-mutations'

/** The drop id of a habit that a replayed bulk delete refused: the habit was never deleted, so the mutation id is not its id. */
export function bulkDeleteRefusalId(mutationId: string, habitId: string): string {
  return `${mutationId}:${habitId}`
}

/** The habits that a replayed bulk delete refused (they gained sub-habits), read from the drops that the replay recorded. */
export function refusedHabitIdsOfBulkDelete(mutationId: string, drops: readonly DroppedMutation[]): Set<string> {
  const refused = new Set<string>()
  for (const drop of drops) {
    const habitId = drop.mutation.targetEntityId
    if (habitId && drop.id === bulkDeleteRefusalId(mutationId, habitId)) refused.add(habitId)
  }
  return refused
}
