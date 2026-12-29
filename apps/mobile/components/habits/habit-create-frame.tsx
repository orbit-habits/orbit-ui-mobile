import { HABIT_CREATE_OVERLAY_ID } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import { useLayoutEffect, type ComponentType, type ReactNode } from 'react'
import { FlowScreen } from '@/components/ui/flow-screen'

interface HabitCreateFrameProps {
  presentation: 'sheet' | 'screen'
  leaving: boolean
  title?: string
  children: ReactNode
  discardSheet?: ReactNode
  result?: ReactNode
  leaveGuard?: ComponentType<{ leaving: boolean; requestLeave: () => void }>
  onAttemptDismiss?: () => void
  onBackPress: () => void
}

/** The window of the create flow: a full screen over the app, or the route when the page is the create page. */
export function HabitCreateFrame({ presentation, leaving, leaveGuard: LeaveGuard, title, children, discardSheet, result, onAttemptDismiss, onBackPress }: Readonly<HabitCreateFrameProps>) {
  useLayoutEffect(() => {
    if (presentation !== 'screen') return undefined
    useUIStore.getState().registerOpenOverlay(HABIT_CREATE_OVERLAY_ID)
    return () => useUIStore.getState().unregisterOpenOverlay(HABIT_CREATE_OVERLAY_ID)
  }, [presentation])
  const dismiss = () => onAttemptDismiss?.()
  if (presentation === 'sheet') return <FlowScreen label={title ?? ''} onDismiss={onBackPress} result={result}>{children}{discardSheet}</FlowScreen>
  return <FlowScreen presentation="route" routeNotice label={title ?? ''} onDismiss={dismiss} result={result}>
    {LeaveGuard ? <LeaveGuard leaving={leaving} requestLeave={dismiss} /> : null}
    {children}
    {discardSheet}
  </FlowScreen>
}
