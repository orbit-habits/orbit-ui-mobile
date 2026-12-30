'use client'

import { HABIT_CREATE_OVERLAY_ID } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'

import { useLayoutEffect, type ReactNode } from 'react'
import { useHabitCreateNavigationGuard } from '@/hooks/use-habit-create-navigation-guard'
import { FlowScreen } from '@/components/ui/flow-screen'

interface HabitCreateFrameProps {
  presentation: 'sheet' | 'screen'
  leaving: boolean
  title?: string
  children: ReactNode
  onClose?: () => void
  onAttemptDismiss?: () => void
  onNavigate: (action: () => void) => void
  onReturn: () => void
}

/** The window of the create flow: a full screen over the app, or the route when the page is the create page. */
export function HabitCreateFrame({ presentation, children, title, leaving, onAttemptDismiss, onNavigate, onReturn, onClose }: Readonly<HabitCreateFrameProps>) {
  const label = title ?? ''
  const dismiss = () => onAttemptDismiss?.()
  if (presentation === 'sheet') return <FlowScreen label={label} onDismiss={dismiss}>{children}</FlowScreen>
  return <HabitCreateScreen leaving={leaving} dirty={!onClose} onNavigate={onNavigate} onReturn={onReturn}><FlowScreen presentation="route" routeNotice label={label} onDismiss={dismiss}>{children}</FlowScreen></HabitCreateScreen>
}

function HabitCreateScreen({ children, leaving, dirty, onNavigate, onReturn }: Readonly<{ children: ReactNode; leaving: boolean; dirty: boolean; onNavigate: (action: () => void) => void; onReturn: () => void }>) {
  useLayoutEffect(() => {
    useUIStore.getState().registerOpenOverlay(HABIT_CREATE_OVERLAY_ID)
    return () => useUIStore.getState().unregisterOpenOverlay(HABIT_CREATE_OVERLAY_ID)
  }, [])
  useHabitCreateNavigationGuard({ active: true, dirty, leaving, onNavigate, onReturn })
  return <div data-habit-create-screen="" data-guided="" data-page-viewport="" className="flex min-h-0 w-full flex-1 flex-col">{children}</div>
}
