'use client'

import { useEffect, useRef } from 'react'
import { useUIStore } from '@/stores/ui-store'

/**
 * Runs `reset` on each Hoje tap, so a mounted screen drops its local state with no remount.
 * A store subscription renders nothing by itself.
 * https://github.com/pmndrs/zustand#transient-updates-for-often-occurring-state-changes
 */
export function useResetOnTodayReset(reset: () => void): void {
  const latestReset = useRef(reset)
  useEffect(() => {
    latestReset.current = reset
  })
  useEffect(() => useUIStore.subscribe((state, previous) => {
    if (state.todayResetVersion !== previous.todayResetVersion) latestReset.current()
  }), [])
}
