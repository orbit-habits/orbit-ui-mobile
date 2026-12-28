'use client'

import { useLayoutEffect, useSyncExternalStore } from 'react'

const hosts: HTMLElement[] = []
const listeners = new Set<() => void>()
const readTopHost = () => hosts.at(-1) ?? null
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const announce = () => { for (const listener of listeners) listener() }

/**
 * A modal flow makes the page behind it inert, so the notice of an ended session goes into the newest open flow.
 * https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/inert
 */
export function useSessionNoticeHost(element: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!element) return
    hosts.push(element)
    announce()
    return () => {
      hosts.splice(hosts.indexOf(element), 1)
      announce()
    }
  }, [element])
}

/** The element of the newest open flow, or null when the page holds the notice. */
export function useSessionNoticeTarget(): HTMLElement | null {
  return useSyncExternalStore(subscribe, readTopHost, () => null)
}
