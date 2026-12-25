'use client'

import { useRouter } from 'next/navigation'
import { useCallback } from 'react'
import { useUIStore } from '@/stores/ui-store'

type Press = Readonly<{ button?: number; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }>

/** A press with a modifier key or another button opens the link in a new tab or window, so the conversation of this page stays open. */
export function closeChatForNavigation(press?: Press) {
  if (press && ((press.button ?? 0) !== 0 || press.metaKey || press.ctrlKey || press.shiftKey || press.altKey)) return
  useUIStore.getState().setAstraConversationOpen(false)
}

export function useChatNavigation() {
  const router = useRouter()
  return useCallback((destination: Parameters<typeof router.push>[0]) => {
    closeChatForNavigation()
    router.push(destination)
  }, [router])
}
