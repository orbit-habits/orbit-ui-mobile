import type { ReactNode } from 'react'
import { View } from 'react-native'
import { GestureDetector } from 'react-native-gesture-handler'
import { hasOpenPromptBlockingOverlay } from '@orbit/shared/stores'
import { WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { CALENDAR_MONTH_SWIPE_THRESHOLD } from '@orbit/shared/utils'
import { DATE_DRAG_START } from '@orbit/shared/utils/date-swipe'
import { useHorizontalSwipe } from '@/hooks/use-horizontal-swipe'
import { useUIStore } from '@/stores/ui-store'
import { SIZES } from './sizes'
import { useTopInset } from './top-inset'
import { useScreen } from './use-screen'

interface DateSwipeProps {
  children: ReactNode
  enabled?: boolean
  headHeight?: number
  onPrevious: () => void
  onNext?: () => void
}

export function DateSwipe({ children, enabled = true, headHeight = 0, onPrevious, onNext }: Readonly<DateSwipeProps>) {
  const { small, width } = useScreen()
  const inset = useTopInset()
  const blocked = useUIStore(state => enabled && hasOpenPromptBlockingOverlay(state))
  const gesture = useHorizontalSwipe({
    onSwipeLeft: onNext,
    onSwipeRight: onPrevious,
    enabled: enabled && !blocked && width < WIDE_DESKTOP_BREAKPOINT,
    excludeTop: inset + headHeight + (small ? SIZES.top.heightSmall : SIZES.top.height),
    activationDistance: DATE_DRAG_START,
    minDistance: CALENDAR_MONTH_SWIPE_THRESHOLD,
    minVelocity: 0,
  })
  return <GestureDetector gesture={gesture}><View collapsable={false} style={{ flex: 1 }}>{children}</View></GestureDetector>
}
