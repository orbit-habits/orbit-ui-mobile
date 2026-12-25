'use client'

import { Suspense, useDeferredValue, useId, useLayoutEffect, type ReactNode } from 'react'
import { useUIStore } from '@/stores/ui-store'

/** The press paints first, and then React builds the sheet in short pieces that another press can interrupt. A close is never late. */
export function DeferredModal({ open, children }: Readonly<{ open: boolean; children: ReactNode }>) {
  const modalId = `modal:deferred-${useId()}`
  const building = useDeferredValue(open) !== open && open
  useLayoutEffect(() => {
    if (!open) return
    const { registerOpenOverlay, unregisterOpenOverlay } = useUIStore.getState()
    registerOpenOverlay(modalId)
    return () => unregisterOpenOverlay(modalId)
  }, [modalId, open])
  return <Suspense fallback={null}>{building ? null : children}</Suspense>
}
