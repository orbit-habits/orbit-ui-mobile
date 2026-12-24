import { useState } from 'react'
import { useRouter } from 'expo-router'
import { buildHabitCreateHref } from '@orbit/shared/utils'
import { useOffline } from '@/hooks/use-offline'

/** Creates a habit from the calendar on the chosen day. Offline, it refuses and says why. */
export function useCalendarCreateHabit() {
  const router = useRouter()
  const { isOnline } = useOffline()
  const [attempted, setAttempted] = useState(false)
  const create = (date?: string) => {
    if (!isOnline) { setAttempted(true); return }
    router.push(buildHabitCreateHref({ date, from: '/calendar' }))
  }
  return { create, refused: attempted && !isOnline }
}
