import { DATE_SWIPE_EDGE } from '@orbit/shared/utils/date-swipe'
import { useWindowDimensions } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import { usePanGesture } from 'react-native-gesture-handler'
import { scheduleOnRN } from 'react-native-worklets'
import { CALENDAR_HORIZONTAL_SWIPE_DIRECTION_RATIO } from '@orbit/shared/utils'

interface UseHorizontalSwipeOptions {
  onSwipeLeft?: () => void
  onSwipeRight: () => void
  enabled?: boolean
  activationDistance?: number
  excludeTop?: number
  minDistance?: number
  edgeExclusion?: number
  minVelocity?: number
}

export function useHorizontalSwipe({
  onSwipeLeft,
  onSwipeRight,
  enabled = true,
  minDistance = 50,
  activationDistance = minDistance,
  excludeTop = 0,
  edgeExclusion = DATE_SWIPE_EDGE,
  minVelocity = 0.2,
}: Readonly<UseHorizontalSwipeOptions>) {
  const { width: screenWidth } = useWindowDimensions()

  const origin = useSharedValue<{ x: number; y: number } | null>(null)
  return usePanGesture({
    enabled,
    maxPointers: 1,
    hitSlop: { left: -edgeExclusion, right: -edgeExclusion, top: -excludeTop },
    activeOffsetX: [-activationDistance, activationDistance],
    failOffsetY: [-activationDistance, activationDistance],
    onBegin: (event) => {
      'worklet'
      origin.value = { x: event.absoluteX, y: event.absoluteY }
    },
    onDeactivate: (event) => {
      'worklet'
      if (event.canceled) return
      const first = origin.value
      const startX = first?.x ?? event.absoluteX - event.translationX

      if (startX <= edgeExclusion) return
      if (screenWidth > 0 && startX >= screenWidth - edgeExclusion) return

      const dx = event.absoluteX - startX
      const dy = first ? event.absoluteY - first.y : event.translationY
      const vx = event.velocityX / 1000

      if (Math.abs(dx) <= Math.abs(dy) * CALENDAR_HORIZONTAL_SWIPE_DIRECTION_RATIO) return
      if (Math.abs(dx) <= minDistance) return
      if (Math.abs(vx) < minVelocity) return

      if (dx <= -minDistance && onSwipeLeft) {
        scheduleOnRN(onSwipeLeft)
      } else if (dx >= minDistance) {
        scheduleOnRN(onSwipeRight)
      }
    },
  })
}
