'use client'

import { API } from '@orbit/shared/api'
import * as serverActions from '@/app/actions/tags'
import { bindServerAction } from '@/lib/client-action'
import { apiMutate } from '@/lib/api-mutate'

type Intent = string | null

export const getTags = bindServerAction(serverActions.getTags)
export const suggestTags = bindServerAction(serverActions.suggestTags)

export const createTag = async (name: string, color: string, intendedAccountId: Intent, idempotencyKey?: string) =>
  apiMutate<{ id: string }>(API.tags.create, { method: 'POST', body: { name, color }, ...(idempotencyKey ? { idempotencyKey } : {}) }, intendedAccountId)
export const updateTag = async (tagId: string, name: string, color: string, intendedAccountId: Intent) =>
  apiMutate(API.tags.update(tagId), { method: 'PUT', body: { name, color } }, intendedAccountId)
export const deleteTag = async (tagId: string, intendedAccountId: Intent) =>
  apiMutate(API.tags.delete(tagId), { method: 'DELETE' }, intendedAccountId)
export const restoreTag = async (tagId: string, intendedAccountId: Intent) =>
  apiMutate(API.tags.restore(tagId), { method: 'POST' }, intendedAccountId)
export const assignTags = async (habitId: string, tagIds: string[], intendedAccountId: Intent) =>
  apiMutate(API.tags.assign(habitId), { method: 'PUT', body: { tagIds } }, intendedAccountId)
