'use client'

import { useEffect, useRef } from 'react'
import { getShellHeading } from '@/components/shell/shell-header'

const REPLACED_HEADING_HOLD_MS = 3000

type FocusResult = { done: false } | { done: true, target: HTMLElement | null }

function focusNewView(): FocusResult {
  if (document.querySelector('[data-menu-trigger][aria-expanded="true"]')) return { done: true, target: null }
  const main = document.querySelector<HTMLElement>('main')
  const header = document.querySelector<HTMLElement>('[data-shell-header]')
  const target = getShellHeading(document) ?? main?.querySelector<HTMLElement>('h1') ?? main
  if (!target || target.closest('[data-route-loading]')) return { done: false }
  if (document.activeElement === target) return { done: true, target }
  if (main?.contains(document.activeElement) || header?.contains(document.activeElement)) return { done: true, target: null }
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  return { done: true, target }
}

function focusIsIdle(): boolean {
  return !document.activeElement || document.activeElement === document.body
}

export function useRouteFocus(pathname: string) {
  const previousPathname = useRef(pathname)
  useEffect(() => {
    if (previousPathname.current === pathname) return
    previousPathname.current = pathname
    let frame: number
    let held: HTMLElement | null = null
    let holdTimer: ReturnType<typeof setTimeout> | undefined
    const observer = new MutationObserver(onMutation)
    function release() {
      held = null
      clearTimeout(holdTimer)
      observer.disconnect()
      document.removeEventListener('pointerdown', release, true)
      document.removeEventListener('keydown', release, true)
    }
    function hold(target: HTMLElement) {
      held = target
      if (holdTimer === undefined) {
        holdTimer = setTimeout(release, REPLACED_HEADING_HOLD_MS)
        document.addEventListener('pointerdown', release, true)
        document.addEventListener('keydown', release, true)
      }
    }
    function onMutation() {
      if (held) {
        if (held.isConnected || !focusIsIdle()) return
        held = null
      }
      scheduleFocus()
    }
    function scheduleFocus() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const result = focusNewView()
          if (!result.done) return
          if (result.target) hold(result.target)
          else release()
        })
      })
    }
    observer.observe(document.body, { childList: true, subtree: true })
    scheduleFocus()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      release()
    }
  }, [pathname])
}
