import { useTranslation } from 'react-i18next'
import { createGoalStatusActions, type GoalStatusActionsInput } from '@orbit/shared/utils'
import { useAppToast } from '@/hooks/use-app-toast'
import { useUpdateGoalStatus } from '@/hooks/use-goals'

/** Owns the drawer's goal-status mutations: mark completed, mark abandoned and reactivate. */
export function useGoalStatusActions(input: GoalStatusActionsInput) {
  const { t } = useTranslation()
  const { showError } = useAppToast()
  const updateStatus = useUpdateGoalStatus()
  return {
    ...createGoalStatusActions(input, { updateStatus, translate: (key, values) => t(key, values), showError }),
    isUpdatingStatus: updateStatus.isPending,
  }
}
