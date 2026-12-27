'use client'

import { createContext, useContext } from 'react'
import type { useChatComposer } from '@/hooks/use-chat-composer'

export const ChatComposerContext = createContext<ReturnType<typeof useChatComposer> | null>(null)

export function useOptionalShellChat() {
  return useContext(ChatComposerContext)
}
