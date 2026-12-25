import { API } from '@orbit/shared/api'
import { buildChatClientContext } from '@orbit/shared/chat'
import { createProactiveItemController } from '@orbit/shared/hooks'
import { proactiveItemSchema } from '@orbit/shared/types'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import { getSessionEpoch } from '@/lib/session-epoch'
import { reportProactiveOpened } from '@/app/actions/chat'
import { fetchJson } from '@/lib/api-fetch'
import { readClientCookie } from '@/lib/client-cookie'
import { resolveRequestLanguage } from '@/lib/resolve-request-language'
import { getHeldAccountId } from '@/stores/auth-store'

export const proactiveItemController = createProactiveItemController({
  requestCurrent: (signal) => {
    const clientContext = buildChatClientContext({ platform: 'web', locale: resolveRequestLanguage(readClientCookie('i18n_locale'), navigator.language) })
    const query = new URLSearchParams({ clientContext: JSON.stringify(clientContext) })
    return fetchJson(`${API.proactive.current}?${query.toString()}`, proactiveItemSchema.nullable(), { handlesError: true, handlesPayGate: true }, signal)
  },
  reportOpened: (id) => reportProactiveOpened(id, getHeldAccountId()),
  getChat: useChatStore.getState,
  openConversation: () => useUIStore.getState().setAstraConversationOpen(true),
  getSessionEpoch,
})

export const { openCurrentProactiveItem } = proactiveItemController
