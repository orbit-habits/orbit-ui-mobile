'use server'

import { API } from '@orbit/shared/api'
import { suggestTagsResponseSchema, type SuggestTagsResponse } from '@orbit/shared/types/habit'
import { tagListSchema, type Tag } from '@orbit/shared/types/tag'
import { serverAuthFetch, serverAuthMutate } from '@/lib/server-fetch'
import { wrapServerAction, type ServerActionResult } from './action-result'

export async function getTags(): Promise<ServerActionResult<Tag[]>> {
  return wrapServerAction(() => serverAuthFetch(API.tags.list, { method: 'GET' }, tagListSchema))
}

export async function suggestTags(
  title: string,
  description: string | null,
  language: string,
  intendedAccountId: string | null,
): Promise<ServerActionResult<SuggestTagsResponse>> {
  return wrapServerAction(async () => {
    const raw: unknown = await serverAuthMutate(API.tags.suggest, {
      method: 'POST',
      body: JSON.stringify({ title, description, language }),
    }, intendedAccountId)
    return suggestTagsResponseSchema.parse(raw)
  })
}
