'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { reportModuleLoadError } from '@/lib/report-module-load-error'

interface OnDemandState<T> {
  module: T | null
  failed: boolean
}

/** A module that a screen loads the first time it needs it. `useModule(wanted)` holds no module until it is there, and loads it once `wanted` turns true. `failed` says that the last load ended with no module and no other load runs. A load that fails runs again when the connection returns, and `retry` runs it at once. */
export interface OnDemand<T> {
  useModule: (wanted: boolean) => OnDemandState<T> & { retry: () => void }
  load: () => Promise<T>
  /** The module when a load ended with it, or null. */
  loaded: () => T | null
}

const everyLoad = new Set<() => Promise<unknown>>()

/**
 * Keeps a module out of the first script of a page: Today must stay inside its speed budget (apps/web/perf/config.json).
 * The server and the first frame draw what they draw without it, and the page draws it again when it is there.
 * https://react.dev/reference/react/useSyncExternalStore
 */
export function onDemand<T>(importModule: () => Promise<T>): OnDemand<T> {
  const nothing: OnDemandState<T> = { module: null, failed: false }
  let state = nothing
  let loading: Promise<T> | null = null
  const waiting = new Set<() => void>()
  const change = (next: OnDemandState<T>) => {
    state = next
    for (const wake of waiting) wake()
  }
  const load = () => {
    if (loading) return loading
    if (state.failed) change(nothing)
    loading = importModule().then((module) => {
      change({ module, failed: false })
      return module
    }, (error: unknown) => {
      loading = null
      change({ module: null, failed: true })
      throw error
    })
    return loading
  }
  const retry = () => { load().catch(reportModuleLoadError) }
  const subscribe = (wake: () => void) => {
    waiting.add(wake)
    return () => { waiting.delete(wake) }
  }
  const read = () => state
  const readOnServer = () => nothing
  everyLoad.add(load)
  function useModule(wanted: boolean) {
    const current = useSyncExternalStore(subscribe, read, readOnServer)
    const missing = wanted && !current.module
    useEffect(() => {
      if (!missing) return
      retry()
      window.addEventListener('online', retry)
      return () => window.removeEventListener('online', retry)
    }, [missing])
    return { ...current, retry }
  }
  return { useModule, load, loaded: () => state.module }
}

/** Loads every module that a screen loads on demand, for a test that starts with a warm page. */
export function loadEveryOnDemand() {
  return Promise.allSettled([...everyLoad].map((load) => load()))
}
