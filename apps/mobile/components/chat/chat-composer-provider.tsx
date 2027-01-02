import { SceneStage } from '@/components/kit/scene-slot'
import { SceneLayerContext } from '@/components/scene'
import { useContext, type ReactNode } from 'react'
import { usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { isGoalPagePath } from '@orbit/shared/utils'
import { AiConversation } from '@/components/chat/conversation'
import { Composer } from '@/components/shell/composer'
import { ShellComposerMargin } from '@/components/shell/shell-composer-margin'
import { useChatComposer } from '@/hooks/use-chat-composer'
import { useShowGeneralOnToday } from '@/hooks/use-show-general-on-today'
import type { Profile } from '@orbit/shared/types/profile'
import type { UseChatComposerOptions } from '@/hooks/use-chat-composer-types'
import { useUIStore } from '@/stores/ui-store'
import { ChatComposerContext } from './chat-composer-context'

function useShellChat() {
  const chat = useContext(ChatComposerContext)
  if (!chat) throw new Error('A chat part needs ChatComposerProvider')
  return chat
}

// WHY: the shell arrives as `children`, so a draft or reply update renders only the context readers. https://overreacted.io/before-you-memo/
export function ChatComposerProvider({ children, showGeneralOnToday, ...options }: Readonly<Omit<UseChatComposerOptions, 'includeGeneral'> & { children: ReactNode; showGeneralOnToday?: Profile['showGeneralOnToday'] }>) {
  const includeGeneral = useShowGeneralOnToday(showGeneralOnToday)
  const chat = useChatComposer({ ...options, includeGeneral })
  return <ChatComposerContext.Provider value={chat}>{children}</ChatComposerContext.Provider>
}

/** `kind="habit"` is the page of one habit: one line that says "Review habit", with no suggestions over it. */
export function ShellChatComposer({ kind = 'chat' }: Readonly<{ kind?: 'chat' | 'habit' }>) {
  const { t } = useTranslation()
  const { composerProps } = useShellChat()
  const setAiConversationOpen = useUIStore((state) => state.setAiConversationOpen)
  const goalPage = isGoalPagePath(usePathname())
  const props = kind === 'habit' && composerProps.state !== 'atLimit'
    ? { ...composerProps, suggestions: [], words: { ...composerProps.words, placeholder: t('habits.detail.askAi'), placeholderShort: undefined } } as typeof composerProps
    : goalPage ? { ...composerProps, suggestions: [], words: { ...composerProps.words, placeholder: t('goals.detail.askAiEyebrow'), placeholderShort: undefined } } as typeof composerProps : composerProps
  return (
    <ShellComposerMargin>
      <Composer
        {...props}
        onOpenConversation={() => setAiConversationOpen(true)}
      />
    </ShellComposerMargin>
  )
}

export function ShellChatConversation() {
  return <SceneLayerContext.Provider value="conversation"><SceneStage><AiConversation chat={useShellChat()} /></SceneStage></SceneLayerContext.Provider>
}
