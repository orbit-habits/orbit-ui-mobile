import { useEffect, useId, useRef, useSyncExternalStore } from 'react'
import { useOrbitScreenFocused } from '@/components/ui/orbit-screen-focus'
import { hasOpenOverlay, registerOverlay, subscribeOverlayStack, unregisterOverlay } from '@/lib/overlay-stack'

/**
 * Registers a non-Modal blocking layer in the shared overlay
 * stack while it is active, so the root hardware-back handler dismisses the
 * top-most layer LIFO and returns true instead of falling through to
 * navigation. A layer on a screen that is not in front never takes the back
 * of the screen in front. Surfaces backed by a RN Modal use onRequestClose instead.
 * On iOS the swipe from the left edge reads the same stack, so the layer answers that swipe too.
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

/** Whether a layer of the stack is open now, so the native swipe of the route below gives way to the swipe of the layer. */
export function useOverlayOpen(): boolean {
  return useSyncExternalStore(subscribeOverlayStack, hasOpenOverlay)
}
