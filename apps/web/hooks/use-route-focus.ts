'use client'

import { useEffect, useRef } from 'react'
import { getShellHeading } from '@/components/shell/shell-header'

const REPLACED_HEADING_HOLD_MS = 3000

type FocusResult = { done: false } | { done: true, target: HTMLElement | null }

const LOADING_BOUNDARY = '[data-route-loading]'

function focusNewView(origin: Element | null): FocusResult {
  if (document.querySelector('[data-menu-trigger][aria-expanded="true"]')) return { done: true, target: null }
  const scroller = document.querySelector<HTMLElement>('main') ?? document.querySelector<HTMLElement>('[data-shell-scroller]')
  const header = document.querySelector<HTMLElement>('[data-shell-header]')
  const heading = getShellHeading(document) ?? scroller?.querySelector<HTMLElement>('h1') ?? null
  // WHY: a loading boundary heading leaves the page when the real heading arrives, so focus waits for the real heading. https://developer.chrome.com/docs/lighthouse/accessibility/managed-focus
  if (heading?.closest(LOADING_BOUNDARY) || (!heading && document.querySelector(LOADING_BOUNDARY))) return { done: false }
  const target = heading ?? scroller
  if (!target) return { done: false }
  const active = document.activeElement
  if (active === target) return { done: true, target }
  // WHY: a control that the person moves to after arrival, anywhere outside the loading boundary, keeps focus. https://developer.chrome.com/docs/lighthouse/accessibility/managed-focus
  const moved = active !== null && active !== document.body && active !== origin
  const placed = (scroller?.contains(active) || header?.contains(active) || moved) && !active?.closest(LOADING_BOUNDARY)
  if (placed) return { done: true, target: null }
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
    let firstPending = true
    let origin: Element | null = null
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
      if (firstPending) return
      if (held) {
        if (held.isConnected || !focusIsIdle()) return
        held = null
      }
      scheduleFocus()
    }
    function attempt() {
      const result = focusNewView(origin)
      if (!result.done) return
      if (result.target) hold(result.target)
      else release()
    }
    function scheduleFocus() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(attempt)
      })
    }
    observer.observe(document.body, { childList: true, subtree: true })
    frame = requestAnimationFrame(() => {
      firstPending = false
      origin = document.activeElement
      attempt()
    })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      release()
    }
  }, [pathname])
}
