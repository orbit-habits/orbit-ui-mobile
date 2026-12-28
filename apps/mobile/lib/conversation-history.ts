import { captureError } from '@/lib/sentry'
import { API } from '@orbit/shared/api'
import { buildChatClientContext } from '@orbit/shared/chat'
import { createConversationHistory, conversationPagePath } from '@orbit/shared/chat/conversation-history'
import { conversationKeys } from '@orbit/shared/query'
import { conversationPageSchema } from '@orbit/shared/types'
import { ApiClientError } from '@orbit/shared/utils'
import i18n from 'i18next'
import { apiClient } from '@/lib/api-client'
import { queryClient } from '@/lib/query-client'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useChatStore } from '@/stores/chat-store'

export const conversationHistory = createConversationHistory({
  onModuleLoadError: captureError,
  getState: useChatStore.getState,
  setState: useChatStore.setState,
  subscribe: listener => useChatStore.subscribe(listener),
  getAccountGeneration,
  read: cursor => queryClient.fetchQuery({
    queryKey: conversationKeys.page(getAccountGeneration(), cursor.conversationId, cursor.beforeOrder),
    staleTime: 0, gcTime: 0,
    queryFn: async () => {
      try {
        return await apiClient(conversationPagePath(buildChatClientContext({ platform: 'mobile', locale: i18n.language }), cursor), {}, conversationPageSchema)
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 404) return null
        throw error
      }
    },
  }),
  remove: async id => {
    const generation = getAccountGeneration()
    try {
      await apiClient(API.chat.deleteConversation(id), { method: 'DELETE', silent: true, isCurrent: () => generation === getAccountGeneration() })
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) return
      throw error
    }
  },
})
