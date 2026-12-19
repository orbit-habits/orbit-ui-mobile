import { createContext, useContext, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AstraConversation } from '@/components/chat/conversation'
import { Composer } from '@/components/shell/composer'
import { useChatComposer } from '@/hooks/use-chat-composer'
import { useShowGeneralOnToday } from '@/lib/show-general-on-today-storage'
import type { UseChatComposerOptions } from '@/hooks/use-chat-composer-types'
import { useUIStore } from '@/stores/ui-store'

const ChatComposerContext = createContext<ReturnType<typeof useChatComposer> | null>(null)

function useShellChat() {
  const chat = useContext(ChatComposerContext)
  if (!chat) throw new Error('A chat part needs ChatComposerProvider')
  return chat
}

// WHY: the shell arrives as `children`, so a draft or reply update renders only the context readers. https://overreacted.io/before-you-memo/
export function ChatComposerProvider({ children, ...options }: Readonly<Omit<UseChatComposerOptions, 'includeGeneral'> & { children: ReactNode }>) {
  const includeGeneral = useShowGeneralOnToday()
  const chat = useChatComposer({ ...options, includeGeneral })
  return <ChatComposerContext.Provider value={chat}>{children}</ChatComposerContext.Provider>
}

export function ShellChatComposer() {
  const { t } = useTranslation()
  const { composerProps } = useShellChat()
  const setAstraConversationOpen = useUIStore((state) => state.setAstraConversationOpen)
  return (
    <Composer
      {...composerProps}
      onOpenConversation={() => setAstraConversationOpen(true)}
      conversationLabel={t('todayAstra.openConversation')}
    />
  )
}

export function ShellChatConversation() {
  return <AstraConversation chat={useShellChat()} />
}
