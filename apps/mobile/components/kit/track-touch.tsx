import type { ReactElement } from 'react'
import { GestureDetector, GestureHandlerRootView, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler'
import { TRACK_DRAG_START } from '@orbit/shared/theme'

interface TrackTouchProps {
  onPlace: (x: number) => void
  onHold?: (held: boolean) => void
  disabled?: boolean
  children: ReactElement
}

const ROOT = {}

/**
 * Reads a press and a sideways drag on the track inside it. A finger that moves up or down scrolls the page and changes nothing:
 * the drag fails before it starts, and one that started sideways holds the scroll. It has its own gesture root, because a track
 * is also in a `Modal` and in a sheet, which are other native windows. Inside another root this one does nothing.
 * `onPlace` gets the place of the finger from the left edge of the track.
 */
export function TrackTouch({ onPlace, onHold, disabled = false, children }: Readonly<TrackTouchProps>) {
  const drag = usePanGesture({
    enabled: !disabled,
    runOnJS: true,
    activeOffsetX: [-TRACK_DRAG_START, TRACK_DRAG_START],
    failOffsetY: [-TRACK_DRAG_START, TRACK_DRAG_START],
    onBegin: () => onHold?.(true),
    onActivate: (event) => onPlace(event.x),
    onUpdate: (event) => onPlace(event.x),
    onFinalize: () => onHold?.(false),
  })
  const press = useTapGesture({
    enabled: !disabled,
    runOnJS: true,
    maxDistance: TRACK_DRAG_START,
    maxDuration: 2 ** 31 - 1,
    onDeactivate: (event) => { if (!event.canceled) onPlace(event.x) },
  })
  const touch = useCompetingGestures(drag, press)
  return <GestureHandlerRootView style={ROOT}><GestureDetector gesture={touch}>{children}</GestureDetector></GestureHandlerRootView>
}
