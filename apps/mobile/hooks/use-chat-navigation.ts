import { useRouter } from 'expo-router'
import { useCallback } from 'react'
import { useUIStore } from '@/stores/ui-store'

export function useChatNavigation() {
  const router = useRouter()
  return useCallback((destination: Parameters<typeof router.push>[0]) => {
    useUIStore.getState().setAiConversationOpen(false)
    router.push(destination)
  }, [router])
}
