import { SceneStage } from '@/components/kit/scene-slot'
import { SceneLayerContext } from '@/components/scene'
import { createContext, useContext, type ReactNode } from 'react'
import { usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { isGoalPagePath } from '@orbit/shared/utils'
import { AstraConversation } from '@/components/chat/conversation'
import { Composer } from '@/components/shell/composer'
import { ShellComposerMargin } from '@/components/shell/shell-composer-margin'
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

/** `kind="habit"` is the page of one habit: one line that says "Review habit", with no suggestions over it. */
export function ShellChatComposer({ kind = 'chat' }: Readonly<{ kind?: 'chat' | 'habit' }>) {
  const { t } = useTranslation()
  const { composerProps } = useShellChat()
  const setAstraConversationOpen = useUIStore((state) => state.setAstraConversationOpen)
  const goalPage = isGoalPagePath(usePathname())
  const props = kind === 'habit' && composerProps.state !== 'atLimit'
    ? { ...composerProps, suggestions: [], words: { ...composerProps.words, placeholder: t('habits.detail.askAstra'), placeholderShort: undefined } } as typeof composerProps
    : goalPage ? { ...composerProps, suggestions: [], words: { ...composerProps.words, placeholder: t('goals.detail.askAstraEyebrow'), placeholderShort: undefined } } as typeof composerProps : composerProps
  return (
    <ShellComposerMargin>
      <Composer
        {...props}
        onOpenConversation={() => setAstraConversationOpen(true)}
      />
    </ShellComposerMargin>
  )
}

export function ShellChatConversation() {
  return <SceneLayerContext.Provider value="conversation"><SceneStage><AstraConversation chat={useShellChat()} /></SceneStage></SceneLayerContext.Provider>
}
