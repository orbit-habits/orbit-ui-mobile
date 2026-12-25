import { hasOpenPromptBlockingOverlay } from '../stores/ui-store'
import type { UIStoreState } from '../stores/ui-store'

export interface PromptOverlayReservationAdapters {
  useId: () => string
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useUIStore: {
    <Selected>(selector: (state: UIStoreState) => Selected): Selected
    getState: () => UIStoreState
  }
}

/** Reserves the overlay place for one prompt while it wants to open. It is true while the prompt has the place. */
export function createUsePromptOverlayReservation({ useId, useEffect, useUIStore }: PromptOverlayReservationAdapters) {
  return function usePromptOverlayReservation(scopedKey: string | null, isOpen: boolean): boolean {
    const promptId = useId()
    const anotherOverlayOpen = useUIStore(hasOpenPromptBlockingOverlay)
    const openOverlayIds = useUIStore((state) => state.openOverlayIds)
    const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)
    const reservationId = `${promptId}:${scopedKey ?? ''}`
    const reserved = openOverlayIds.includes(reservationId)
    useEffect(() => {
      if (!isOpen) {
        if (reserved) unregisterOpenOverlay(reservationId)
        return
      }
      if (!reserved && !anotherOverlayOpen) useUIStore.getState().tryReservePromptOverlay(reservationId)
    }, [anotherOverlayOpen, isOpen, reservationId, reserved, unregisterOpenOverlay])
    useEffect(() => {
      return () => unregisterOpenOverlay(reservationId)
    }, [reservationId, unregisterOpenOverlay])
    return isOpen && reserved
  }
}
