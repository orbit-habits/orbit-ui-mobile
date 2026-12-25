import { useRef, type PointerEvent } from 'react'
import { TRACK_DRAG_START } from '@orbit/shared/theme'

/**
 * Reads a press and a sideways drag on a track. A finger that moves up or down scrolls the page and changes nothing, so the
 * track needs `touch-action: pan-y`: the browser then takes that finger and sends no pointer up.
 */
export function useTrackTouch(onPlace: (event: PointerEvent) => void) {
  const start = useRef<number | null>(null)
  return {
    onPointerDown: (event: PointerEvent) => {
      event.currentTarget.setPointerCapture(event.pointerId)
      start.current = event.pointerType === 'mouse' ? null : event.clientX
      if (start.current === null) onPlace(event)
    },
    onPointerMove: (event: PointerEvent) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
      if (start.current !== null && Math.abs(event.clientX - start.current) < TRACK_DRAG_START) return
      start.current = null
      onPlace(event)
    },
    onPointerUp: (event: PointerEvent) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) onPlace(event)
    },
  }
}
