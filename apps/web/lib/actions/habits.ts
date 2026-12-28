'use client'

import type {
  BulkCreateRequest,
  BulkLogItemRequest,
  BulkMoveHabitParentRequest,
  BulkSkipItemRequest,
  BulkUndoSkipItemRequest,
  ChecklistItem,
  CreateHabitRequest,
  CreateSubHabitRequest,
  LogHabitRequest,
  MoveHabitParentRequest,
  ReorderHabitsRequest,
  SkipHabitRequest,
  UpdateHabitRequest,
} from '@orbit/shared'
import {
  bulkCreateResponseSchema,
  bulkDeleteResponseSchema,
  bulkLogResultSchema,
  bulkMoveHabitParentRequestSchema,
  bulkMoveHabitParentResultSchema,
  bulkRestoreResponseSchema,
  bulkSkipResultSchema,
  bulkUndoSkipRequestSchema,
  bulkUndoSkipResultSchema,
  createHabitRequestSchema,
  createHabitResponseSchema,
  logHabitResponseSchema,
  skipHabitRequestSchema,
  updateHabitRequestSchema,
  validateApiRequest,
} from '@orbit/shared'
import { API } from '@orbit/shared/api'
import * as serverActions from '@/app/actions/habits'
import { bindServerAction } from '@/lib/client-action'
import { apiMutate } from '@/lib/api-mutate'

type Intent = string | null

export const readHabitPhrase = bindServerAction(serverActions.readHabitPhrase)
export const suggestHabitSetup = bindServerAction(serverActions.suggestHabitSetup)
export const interpretHabitDate = bindServerAction(serverActions.interpretHabitDate)

/** `idempotencyKey` lets a second press of Create return the habit of the first, also when the first answer never came. */
export const createHabit = async (data: CreateHabitRequest, intendedAccountId: Intent, idempotencyKey?: string) =>
  apiMutate(API.habits.create, { method: 'POST', body: validateApiRequest(data, createHabitRequestSchema), ...(idempotencyKey ? { idempotencyKey } : {}) }, intendedAccountId, createHabitResponseSchema)

export const updateHabit = async (habitId: string, data: UpdateHabitRequest, intendedAccountId: Intent) =>
  apiMutate(API.habits.update(habitId), { method: 'PUT', body: validateApiRequest(data, updateHabitRequestSchema) }, intendedAccountId)

export const deleteHabit = async (habitId: string, intendedAccountId: Intent) =>
  apiMutate(API.habits.delete(habitId), { method: 'DELETE' }, intendedAccountId)

export const restoreHabit = async (habitId: string, intendedAccountId: Intent) =>
  apiMutate(API.habits.restore(habitId), { method: 'POST' }, intendedAccountId)

/** The endpoint toggles, so a check sent again carries the `idempotencyKey` of its first attempt and the API answers it without a second toggle. */
export const logHabit = async (habitId: string, data: LogHabitRequest | undefined, intendedAccountId: Intent, idempotencyKey?: string, signal?: AbortSignal) =>
  apiMutate(API.habits.log(habitId), { method: 'POST', ...(data ? { body: data } : {}), ...(idempotencyKey ? { idempotencyKey } : {}), ...(signal ? { signal } : {}) }, intendedAccountId, logHabitResponseSchema)

export const skipHabit = async (habitId: string, request: SkipHabitRequest, intendedAccountId: Intent) =>
  apiMutate(API.habits.skip(habitId), { method: 'POST', body: validateApiRequest(request, skipHabitRequestSchema) }, intendedAccountId)

export const undoSkipHabit = async (habitId: string, skipId: string, intendedAccountId: Intent) =>
  apiMutate(API.habits.undoSkip(habitId, skipId), { method: 'POST' }, intendedAccountId)

export const bulkCreateHabits = async (data: BulkCreateRequest, intendedAccountId: Intent) =>
  apiMutate(API.habits.bulk, { method: 'POST', body: data }, intendedAccountId, bulkCreateResponseSchema)

export const bulkDeleteHabits = async (habitIds: string[], intendedAccountId: Intent) =>
  apiMutate(API.habits.bulk, { method: 'DELETE', body: { habitIds } }, intendedAccountId, bulkDeleteResponseSchema)

export const bulkRestoreHabits = async (habitIds: string[], intendedAccountId: Intent) =>
  apiMutate(API.habits.bulkRestore, { method: 'POST', body: { habitIds } }, intendedAccountId, bulkRestoreResponseSchema)

export const bulkLogHabits = async (items: BulkLogItemRequest[], intendedAccountId: Intent, idempotencyKey?: string) =>
  apiMutate(API.habits.bulkLog, { method: 'POST', body: { items }, idempotencyKey: idempotencyKey ?? crypto.randomUUID() }, intendedAccountId, bulkLogResultSchema)

export const bulkSkipHabits = async (items: BulkSkipItemRequest[], intendedAccountId: Intent, idempotencyKey?: string) =>
  apiMutate(API.habits.bulkSkip, { method: 'POST', body: { items }, idempotencyKey: idempotencyKey ?? crypto.randomUUID() }, intendedAccountId, bulkSkipResultSchema)

export const bulkUndoSkipHabits = async (items: BulkUndoSkipItemRequest[], intendedAccountId: Intent) =>
  apiMutate(API.habits.bulkUndoSkip, { method: 'POST', body: validateApiRequest({ items }, bulkUndoSkipRequestSchema) }, intendedAccountId, bulkUndoSkipResultSchema)

export const reorderHabits = async (data: ReorderHabitsRequest, intendedAccountId: Intent) =>
  apiMutate(API.habits.reorder, { method: 'PUT', body: data }, intendedAccountId)

export const createSubHabit = async (parentId: string, data: CreateSubHabitRequest, intendedAccountId: Intent, idempotencyKey?: string) =>
  apiMutate(API.habits.subHabits(parentId), { method: 'POST', body: data, ...(idempotencyKey ? { idempotencyKey } : {}) }, intendedAccountId, createHabitResponseSchema)

export const moveHabitParent = async (habitId: string, data: MoveHabitParentRequest, intendedAccountId: Intent) =>
  apiMutate(API.habits.parent(habitId), { method: 'PUT', body: data }, intendedAccountId)

export const duplicateHabit = async (habitId: string, intendedAccountId: Intent) =>
  apiMutate(API.habits.duplicate(habitId), { method: 'POST' }, intendedAccountId)

export const updateChecklist = async (habitId: string, checklistItems: ChecklistItem[], intendedAccountId: Intent) =>
  apiMutate(API.habits.checklist(habitId), { method: 'PUT', body: { checklistItems } }, intendedAccountId)

export const bulkMoveHabitParent = async (input: BulkMoveHabitParentRequest, intendedAccountId: Intent) =>
  apiMutate(API.habits.bulkParent, { method: 'POST', body: validateApiRequest(input, bulkMoveHabitParentRequestSchema) }, intendedAccountId, bulkMoveHabitParentResultSchema)
