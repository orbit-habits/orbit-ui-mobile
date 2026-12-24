import { useCallback, useRef } from 'react'

export interface SheetHandle {
  /**
   * Closes the sheet and runs `exitAction` once the exit transition completes.
   * Without an `exitAction` the sheet's own `onClose` runs instead.
   */
  requestClose: (exitAction?: () => void) => void
}

/**
 * The one close path a sheet host may use. Never flip the open state directly: the sheet has
 * to finish its exit before it is unmounted, and any navigation has to run after that, so
 * both platforms share one close path.
 */
export function useSheetHost() {
  const sheetRef = useRef<SheetHandle>(null)

  const closeSheet = useCallback((exitAction?: () => void) => {
    const handle = sheetRef.current
    if (handle) handle.requestClose(exitAction)
    else exitAction?.()
  }, [])

  return { sheetRef, closeSheet }
}
