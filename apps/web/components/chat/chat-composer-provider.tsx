'use client'

import { useContext, useEffect, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { CHAT_TEXT_FILE_WEB_ACCEPT } from '@orbit/shared/chat'
import { isGoalPagePath } from '@orbit/shared/utils'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { loadConversation } from '@/components/chat/conversation-load'
import { TopBar } from '@/components/kit/top-bar'
import { focusOpenedConversation } from '@/components/shell/conversation-focus'
import { useChatComposer } from '@/hooks/use-chat-composer'
import type { UseChatComposerOptions } from '@/hooks/use-chat-composer-types'
import { useUIStore } from '@/stores/ui-store'
import { ChatComposerContext } from './chat-composer-context'
import './chat.css'

const AiConversation = dynamic(
  () => loadConversation().then((module) => module.AiConversation),
  { ssr: false, loading: () => <ConversationOpening /> },
)

const Composer = dynamic(() => import('@/components/shell/composer').then((module) => module.Composer), {
  loading: () => <div aria-hidden="true" className="min-h-[52px] border-0 border-t-[1.5px] border-solid border-[var(--fg-1)]" />,
})

function ConversationOpening() {
  const t = useTranslations()
  const setAiConversationOpen = useUIStore((state) => state.setAiConversationOpen)
  useEffect(() => () => { requestAnimationFrame(focusOpenedConversation) }, [])
  return <div data-conversation-opening="" className="cv">
    <div className="cv-top"><TopBar onBack={() => setAiConversationOpen(false)} backLabel={t('common.closeConversation')} /></div>
    <div className="cv-sky" />
    <div className="cv-ask"><PageSkeleton shape="talk" label={t('common.loading')} top={null} /></div>
    <section data-paper="flip" className="k-desk cv-desk"><div className="cv-desk-in k-load-part">{['58%', '40%', '52%', '72%'].map((width) => <span key={width} className="flex items-center" style={{ minHeight: 48 }}><i style={{ width, height: 14 }} /></span>)}</div></section>
  </div>}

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

/** `kind="habit"` is the page of one habit: one line that says "Review habit", with no suggestions over it. */
export function ShellChatComposer({ kind = 'chat' }: Readonly<{ kind?: 'chat' | 'habit' }>) {
  const t = useTranslations()
  const { composerProps, composerInputId } = useShellChat()
  const setAiConversationOpen = useUIStore((state) => state.setAiConversationOpen)
  const goalPage = isGoalPagePath(usePathname())
  const props = kind === 'habit' && composerProps.state !== 'atLimit'
    ? { ...composerProps, suggestions: [], words: { ...composerProps.words, placeholder: t('habits.detail.askAi'), inputLabel: t('habits.detail.askAi'), placeholderShort: undefined } } as typeof composerProps
    : goalPage ? { ...composerProps, suggestions: [], words: { ...composerProps.words, placeholder: t('goals.detail.askAiEyebrow'), inputLabel: t('goals.detail.askAiEyebrow'), placeholderShort: undefined } } as typeof composerProps : composerProps
  return (
    <Composer
      {...props}
      inputId={composerInputId}
      onOpenConversation={() => setAiConversationOpen(true)}
    />
  )
}

export function ShellChatConversation({ notice }: Readonly<{ notice?: ReactNode }>) {
  return <AiConversation chat={useShellChat()} notice={notice} />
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
