'use server'

import { API } from '@orbit/shared/api'
import { ApiClientError } from '@orbit/shared/utils'
import { conversationPageSchema } from '@orbit/shared/types'
import { buildChatClientContext, conversationPagePath, type ConversationCursor } from '@orbit/shared/chat'
import { getLocale } from 'next-intl/server'
import { serverAuthFetch, serverAuthMutate } from '@/lib/server-fetch'
import { wrapServerAction } from './action-result'

export async function getConversationPage(cursor: ConversationCursor) {
  const clientContext = buildChatClientContext({ platform: 'web', locale: await getLocale() })
  return wrapServerAction(async () => {
    try {
      return await serverAuthFetch(conversationPagePath(clientContext, cursor), { cache: 'no-store' }, conversationPageSchema)
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) return null
      throw error
    }
  })
}

export async function deleteConversation(id: string, intendedAccountId: string | null) {
  const conversationId = conversationPageSchema.shape.conversationId.parse(id)
  return wrapServerAction(async () => {
    try {
      await serverAuthMutate(API.chat.deleteConversation(conversationId), { method: 'DELETE' }, intendedAccountId)
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) return
      throw error
    }
  })
}
