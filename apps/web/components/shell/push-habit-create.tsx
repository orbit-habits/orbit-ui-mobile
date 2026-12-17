'use client'

import { useEffect } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { HABIT_CREATE_OVERLAY_ID, buildHabitCreateHref, resolveHabitDetailRouteDate } from '@orbit/shared/utils'
import { setRouteTransitionIntent } from '@/lib/motion/route-intent'
import { useUIStore } from '@/stores/ui-store'

/** Pushes the create screen inside the press that asks for it, wherever the press came from, and renders nothing on that press. */
export function PushHabitCreate() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  useEffect(() => useUIStore.getState().registerHabitCreateOpener(() => {
    const store = useUIStore.getState()
    const from = `${pathname}${searchParams.size ? `?${searchParams}` : ''}`
    const date = store.activeView === 'today' && pathname === '/' ? resolveHabitDetailRouteDate(searchParams.get('date')) : null
    const conversation = store.astraConversationOpen
    store.registerOpenOverlay(HABIT_CREATE_OVERLAY_ID)
    store.setAstraConversationOpen(false)
    setRouteTransitionIntent('forward')
    router.push(buildHabitCreateHref({ from, conversation, date }))
  }), [pathname, router, searchParams])
  return null
}
