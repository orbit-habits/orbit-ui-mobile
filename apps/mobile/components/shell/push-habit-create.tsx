import { useEffect } from 'react'
import { useRouter } from 'expo-router'
import { HABIT_CREATE_OVERLAY_ID, buildHabitCreateHref } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'

/** Pushes the create screen inside the press that asks for it, wherever the press came from, and renders nothing on that press. */
export function PushHabitCreate({ pathname, date }: Readonly<{
  pathname: string
  date: string | null
}>) {
  const router = useRouter()
  useEffect(() => useUIStore.getState().registerHabitCreateOpener(() => {
    const store = useUIStore.getState()
    const conversation = store.astraConversationOpen
    store.registerOpenOverlay(HABIT_CREATE_OVERLAY_ID)
    store.setAstraConversationOpen(false)
    router.push(buildHabitCreateHref({ date, from: pathname, conversation }))
  }), [date, pathname, router])
  return null
}
