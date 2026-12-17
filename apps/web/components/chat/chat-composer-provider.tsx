'use client'

import { createContext, useContext, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { CHAT_TEXT_FILE_WEB_ACCEPT } from '@orbit/shared/chat'
import { Composer } from '@/components/shell/composer'
import { useChatComposer } from '@/hooks/use-chat-composer'
import type { UseChatComposerOptions } from '@/hooks/use-chat-composer-types'
import { useUIStore } from '@/stores/ui-store'

const AstraConversation = dynamic(
  () => import('@/components/chat/conversation').then((module) => module.AstraConversation),
  { ssr: false },
)

const ChatComposerContext = createContext<ReturnType<typeof useChatComposer> | null>(null)

function useShellChat() {
  const chat = useContext(ChatComposerContext)
  if (!chat) throw new Error('A chat part needs ChatComposerProvider')
  return chat
}

// WHY: the shell arrives as `children`, so a draft or reply update renders only the context readers. https://overreacted.io/before-you-memo/
export function ChatComposerProvider({ children, ...options }: Readonly<UseChatComposerOptions & { children: ReactNode }>) {
  const chat = useChatComposer(options)
  return <ChatComposerContext.Provider value={chat}>{children}</ChatComposerContext.Provider>
}

export function ShellChatComposer() {
  const t = useTranslations()
  const { composerProps, composerInputId } = useShellChat()
  const setAstraConversationOpen = useUIStore((state) => state.setAstraConversationOpen)
  return (
    <Composer
      {...composerProps}
      inputId={composerInputId}
      onOpenConversation={() => setAstraConversationOpen(true)}
      conversationLabel={t('todayAstra.openConversation')}
    />
  )
}

export function ShellChatConversation({ notice }: Readonly<{ notice?: ReactNode }>) {
  return <AstraConversation chat={useShellChat()} notice={notice} />
}

export function ChatFileInputs() {
  const { fileInputRef, textFileInputRef, handleFileSelect, handleTextFileSelect } = useShellChat()
  return (
    <>
      <input
        ref={textFileInputRef}
        type="file"
        accept={CHAT_TEXT_FILE_WEB_ACCEPT}
        className="hidden"
        onChange={(event) => void handleTextFileSelect(event)}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => void handleFileSelect(event)}
      />
    </>
  )
}
