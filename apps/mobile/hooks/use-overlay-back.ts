import { useEffect, useId, useRef } from 'react'
import { useOrbitScreenFocused } from '@/components/ui/orbit-screen-focus'
import { registerOverlay, unregisterOverlay } from '@/lib/overlay-stack'

/**
 * Registers a non-Modal blocking layer (level-up) in the shared overlay
 * stack while it is active, so the root hardware-back handler dismisses the
 * top-most layer LIFO and returns true instead of falling through to
 * navigation. A layer on a screen that is not in front never takes the back
 * of the screen in front. Surfaces backed by a RN Modal use onRequestClose instead.
 */
export function useOverlayBack(active: boolean, onDismiss: () => void): void {
  const overlayId = useId()
  const inFront = useOrbitScreenFocused()
  const onDismissRef = useRef(onDismiss)

  useEffect(() => {
    onDismissRef.current = onDismiss
  }, [onDismiss])

  useEffect(() => {
    if (!active || !inFront) return

    registerOverlay({
      id: overlayId,
      dismiss: () => {
        onDismissRef.current()
        return true
      },
    })

    return () => unregisterOverlay(overlayId)
  }, [active, inFront, overlayId])
}
