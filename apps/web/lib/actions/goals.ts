'use client'

import type { CreateGoalRequest, GoalPositionItem, UpdateGoalProgressRequest, UpdateGoalRequest, UpdateGoalStatusRequest } from '@orbit/shared'
import { API } from '@orbit/shared/api'
import { apiMutate } from '@/lib/api-mutate'

type Intent = string | null

export const createGoal = async (data: CreateGoalRequest, intendedAccountId: Intent, idempotencyKey?: string) =>
  apiMutate<{ id: string }>(API.goals.create, { method: 'POST', body: data, ...(idempotencyKey ? { idempotencyKey } : {}) }, intendedAccountId)
export const updateGoal = async (goalId: string, data: UpdateGoalRequest, intendedAccountId: Intent) =>
  apiMutate(API.goals.update(goalId), { method: 'PUT', body: data }, intendedAccountId)
export const deleteGoal = async (goalId: string, intendedAccountId: Intent) =>
  apiMutate(API.goals.delete(goalId), { method: 'DELETE' }, intendedAccountId)
export const restoreGoal = async (goalId: string, intendedAccountId: Intent) =>
  apiMutate(API.goals.restore(goalId), { method: 'POST' }, intendedAccountId)
export const updateGoalProgress = async (goalId: string, data: UpdateGoalProgressRequest, intendedAccountId: Intent) =>
  apiMutate(API.goals.progress(goalId), { method: 'PUT', body: data }, intendedAccountId)
export const updateGoalStatus = async (goalId: string, data: UpdateGoalStatusRequest, intendedAccountId: Intent) =>
  apiMutate(API.goals.status(goalId), { method: 'PUT', body: data }, intendedAccountId)
export const reorderGoals = async (positions: GoalPositionItem[], intendedAccountId: Intent) =>
  apiMutate(API.goals.reorder, { method: 'PUT', body: { positions } }, intendedAccountId)
