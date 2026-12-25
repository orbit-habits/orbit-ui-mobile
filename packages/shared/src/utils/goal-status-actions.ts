import type { GoalStatus } from '../types/goal'
import { getFriendlyErrorMessage } from './error-utils'

interface GoalStatusWrite {
  goalId: string
  data: { status: GoalStatus }
  goalName: string | undefined
  goalCount?: number | undefined
  goalUnit?: string | undefined
}

export interface GoalStatusActionsInput {
  goalId: string
  goalName: string | undefined
  goalCount: number | undefined
  goalUnit: string | undefined
  refetchDetail: () => void | Promise<unknown>
  /** Runs after the goal is saved as abandoned or active again. A completed goal has its own celebration. */
  onStatusSaved?: ((status: 'Abandoned' | 'Active') => void) | undefined
}

interface GoalStatusActionsPort {
  updateStatus: { isPending: boolean; mutateAsync: (write: GoalStatusWrite) => Promise<unknown> }
  translate: Parameters<typeof getFriendlyErrorMessage>[1]
  showError: (message: string) => void
}

/** Mark completed, mark abandoned and reactivate. Each one is guarded against a double submit and shows its failure as a toast. */
export function createGoalStatusActions({ goalId, goalName, goalCount, goalUnit, refetchDetail, onStatusSaved }: GoalStatusActionsInput, { updateStatus, translate, showError }: GoalStatusActionsPort): Record<'markCompleted' | 'markAbandoned' | 'reactivate', () => Promise<void>> {
  const save = async (status: GoalStatus, reached?: Pick<GoalStatusWrite, 'goalCount' | 'goalUnit'>): Promise<void> => {
    if (updateStatus.isPending) return
    try {
      await updateStatus.mutateAsync({ goalId, data: { status }, goalName, ...reached })
      void refetchDetail()
      if (status !== 'Completed') onStatusSaved?.(status)
    } catch (error: unknown) {
      showError(getFriendlyErrorMessage(error, translate, 'goals.errors.update', 'goal'))
    }
  }
  return {
    markCompleted: () => save('Completed', { goalCount, goalUnit }),
    markAbandoned: () => save('Abandoned'),
    reactivate: () => save('Active'),
  }
}
