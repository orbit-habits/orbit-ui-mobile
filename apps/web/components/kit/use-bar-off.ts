'use client'

import { useEffect } from 'react'
import { useUIStore } from '@/stores/ui-store'

/** Asks the shell to hide its tab bar while the calling screen is open. */
export function useBarOff(off: boolean) {
  useEffect(() => {
    if (!off) return undefined
    useUIStore.getState().holdBarOff()
    return () => useUIStore.getState().releaseBar()
  }, [off])
}
