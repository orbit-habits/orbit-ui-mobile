'use client'

import { useEffect, useSyncExternalStore } from 'react'

/** A module that a screen loads the first time it needs it. `useModule(wanted)` is null until the module is there, and loads it once `wanted` turns true. */
export interface OnDemand<T> {
  useModule: (wanted: boolean) => T | null
  load: () => Promise<T>
}

const everyLoad = new Set<() => Promise<unknown>>()

/**
 * Keeps a module out of the first script of a page: Today must stay inside its speed budget (apps/web/perf/config.json).
 * The server and the first frame draw what they draw without it, and the page draws it again when it is there.
 * https://react.dev/reference/react/useSyncExternalStore
 */
export function onDemand<T>(importModule: () => Promise<T>): OnDemand<T> {
  let loaded: T | null = null
  let loading: Promise<T> | null = null
  const waiting = new Set<() => void>()
  const load = () => {
    loading ??= importModule().then((module) => {
      loaded = module
      for (const wake of waiting) wake()
      return module
    }, (error: unknown) => {
      loading = null
      throw error
    })
    return loading
  }
  const subscribe = (wake: () => void) => {
    waiting.add(wake)
    return () => { waiting.delete(wake) }
  }
  const read = () => loaded
  const readOnServer = () => null
  everyLoad.add(load)
  function useModule(wanted: boolean) {
    const value = useSyncExternalStore(subscribe, read, readOnServer)
    useEffect(() => { if (wanted && !value) void load() }, [wanted, value])
    return value
  }
  return { useModule, load }
}

/** Loads every module that a screen loads on demand, for a test that starts with a warm page. */
export function loadEveryOnDemand() {
  return Promise.allSettled([...everyLoad].map((load) => load()))
}
