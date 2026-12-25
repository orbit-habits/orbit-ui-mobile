import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { CHAT_DRAFT_STORAGE_KEY } from '@orbit/shared/hooks/chat-composer-core'
import { createChatStoreState, type ChatStoreState } from '@orbit/shared/stores'
import { captureError } from '@/lib/sentry'

interface MobileChatStoreState extends ChatStoreState {
  resetAccountScopedChat: () => Promise<void>
}

export const useChatStore = create<MobileChatStoreState>((set) => ({
  ...createChatStoreState(set as Parameters<typeof createChatStoreState>[0]),

  resetAccountScopedChat: async () => {
    try {
      await AsyncStorage.removeItem(CHAT_DRAFT_STORAGE_KEY)
    } catch (error) {
      captureError(error)
    }
    set({
      breakdownCards: {},
      queuedPrompts: [],
      queuePaused: false,
      queueReady: false,
      replyActive: false,
      replyRevision: 0,
      messages: [],
      conversationId: null,
      serverConversationId: null,
      conversationBeforeOrder: null,
      conversationLoaded: false,
      conversationBusy: false,
      conversationEpoch: 0,
      dismissedOfferKeys: [],
      proactiveEntryId: null,
      proactiveOutcomes: {},
      isTyping: false,
      streamingMessageId: null,
      draft: '',
      draftRevision: 0,
      draftHydrated: false,
      contextualSuggestion: null,
    })
  },
}))
