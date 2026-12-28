'use client'

import { getGoalProgressCelebration, getGoalStatusCelebration, type GoalMutationInput } from '@orbit/shared/utils'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { gamificationKeys, goalListRollback, goalDetailRollback, goalDetailSettled, removeGoalFromCache, reorderGoalCache, updateGoalCache, invalidateGoalQueries } from '@orbit/shared/query'
import type {
  CreateGoalRequest,
  UpdateGoalRequest,
  UpdateGoalProgressRequest,
  UpdateGoalStatusRequest,
  GoalPositionItem,
} from '@orbit/shared/types/goal'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import {
  createGoal as createGoalAction,
  updateGoal as updateGoalAction,
  deleteGoal as deleteGoalAction,
  restoreGoal as restoreGoalAction,
  updateGoalProgress as updateGoalProgressAction,
  updateGoalStatus as updateGoalStatusAction,
  reorderGoals as reorderGoalsAction,
} from '@/lib/actions/goals'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useUIStore } from '@/stores/ui-store'
import { useAppToast } from '@/hooks/use-app-toast'
import { useUndoToast } from '@/hooks/use-undo-toast'
export {
  useGoalDetail,
  useGoals,
} from './use-goal-queries'

export function useCreateGoal() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationFn: (data: CreateGoalRequest, intendedAccountId) =>
      createGoalAction(data, intendedAccountId),

    onSettled: async () => {
      await invalidateGoalQueries(queryClient, { includeHabits: true })
    },
  })
}

export function useUpdateGoal() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationFn: ({ goalId, data }: { goalId: string; data: UpdateGoalRequest }, intendedAccountId) =>
      updateGoalAction(goalId, data, intendedAccountId),

    onMutate: ({ goalId, data }) => updateGoalCache(queryClient, goalId, { type: 'update', request: data }, true),

    onError: goalDetailRollback(queryClient),

    onSettled: (result, error, variables) => {
      goalDetailSettled(queryClient)(result, error, variables)
      void invalidateGoalQueries(queryClient, { includeHabits: true })
    },
  })
}

export function useRestoreGoal() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showSuccess, showError } = useAppToast()

  return useAccountScopedMutation({
    mutationFn: (goalId: string, intendedAccountId) => restoreGoalAction(goalId, intendedAccountId),

    onSuccess: () => {
      void invalidateGoalQueries(queryClient, { includeHabits: true })
      showSuccess(t('undo.restored'))
    },

    onError: (error) => {
      showError(getFriendlyErrorMessage(error, t, 'undo.restoreFailed'))
    },
  })
}

interface DeleteGoalOptions {
  onDeleted?: (undo: () => void) => void
}

export function useDeleteGoal({ onDeleted }: DeleteGoalOptions = {}) {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const restoreGoal = useRestoreGoal()
  const showUndoToast = useUndoToast()

  return useAccountScopedMutation({
    mutationFn: (goalId: string, intendedAccountId) => deleteGoalAction(goalId, intendedAccountId),

    onSuccess: (_data, goalId) => {
      const undo = () => restoreGoal.mutate(goalId)
      if (onDeleted) onDeleted(undo)
      else showUndoToast(t('undo.goalDeleted'), undo)
    },

    onMutate: (goalId) => removeGoalFromCache(queryClient, goalId),

    onError: goalListRollback(queryClient),

    onSettled: () => {
      void invalidateGoalQueries(queryClient, { includeHabits: true })
    },
  })
}

export function useUpdateGoalProgress() {
  const queryClient = useQueryClient()
  const { setGoalCompletedCelebration } = useUIStore.getState()

  return useAccountScopedMutation({
    mutationFn: ({
      goalId,
      data,
    }: GoalMutationInput<UpdateGoalProgressRequest>, intendedAccountId) => updateGoalProgressAction(goalId, data, intendedAccountId),

    onSuccess: (_result, input) => {
      const celebration = getGoalProgressCelebration(input)
      if (celebration) setGoalCompletedCelebration(celebration)
    },

    onMutate: ({ goalId, data }) => updateGoalCache(queryClient, goalId, { type: 'progress', currentValue: data.currentValue }, true),

    onError: goalDetailRollback(queryClient),

    onSettled: (result, error, variables) => {
      goalDetailSettled(queryClient)(result, error, variables)
      void invalidateGoalQueries(queryClient, { includeHabits: true })
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
    },
  })
}

export function useUpdateGoalStatus() {
  const queryClient = useQueryClient()
  const { setGoalCompletedCelebration } = useUIStore.getState()

  return useAccountScopedMutation({
    mutationFn: ({
      goalId,
      data,
    }: GoalMutationInput<UpdateGoalStatusRequest>, intendedAccountId) => updateGoalStatusAction(goalId, data, intendedAccountId),

    onSuccess: (_result, input) => {
      const celebration = getGoalStatusCelebration(input)
      if (celebration) setGoalCompletedCelebration(celebration)
    },

    onMutate: ({ goalId, data }) => updateGoalCache(queryClient, goalId, { type: 'status', status: data.status }, true),

    onError: goalDetailRollback(queryClient),

    onSettled: (result, error, variables) => {
      goalDetailSettled(queryClient)(result, error, variables)
      void invalidateGoalQueries(queryClient, { includeHabits: true })
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
    },
  })
}

export function useReorderGoals() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationFn: (positions: GoalPositionItem[], intendedAccountId) =>
      reorderGoalsAction(positions, intendedAccountId),

    onMutate: (positions) => reorderGoalCache(queryClient, positions),

    onError: goalListRollback(queryClient),

    onSettled: () => {
      void invalidateGoalQueries(queryClient, { includeHabits: true })
    },
  })
}
