'use client'

import { useEffect, useRef } from 'react'
import { getShellHeading } from '@/components/shell/shell-header'

const REPLACED_HEADING_HOLD_MS = 3000
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta'])

type FocusResult = { done: false } | { done: true, target: HTMLElement | null, provisional?: boolean }

function findHeading(): HTMLElement | null {
  return getShellHeading(document) ?? document.querySelector<HTMLElement>('main h1')
}

function isChosenControl(element: Element | null): boolean {
  return !!element && element !== document.body && !element.closest('[data-route-loading]')
}

function focusNewView(provisionalFocus: HTMLElement | null, movedByPerson: boolean): FocusResult {
  if (document.querySelector('[data-menu-trigger][aria-expanded="true"]')) return { done: true, target: null }
  const main = document.querySelector<HTMLElement>('main')
  const header = document.querySelector<HTMLElement>('[data-shell-header]')
  const heading = findHeading()
  const target = heading ?? main
  if (!target || target.closest('[data-route-loading]')) return { done: false }
  const provisional = heading === null
  if (document.activeElement === target) return { done: true, target, provisional }
  const active = document.activeElement
  const placed = main?.contains(active) || header?.contains(active) || (movedByPerson && isChosenControl(active))
  if (active !== provisionalFocus && placed) return { done: true, target: null }
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  return { done: true, target, provisional }
}

function focusIsIdle(): boolean {
  return !document.activeElement || document.activeElement === document.body
}

// WHY: a navigation starts with a click, a shortcut or browser history, never with Tab. A Tab after it is the person who chose another control, also before the address changes. https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html
function useTabbedSinceNavigationStart() {
  const tabbed = useRef(false)
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!MODIFIER_KEYS.has(event.key)) tabbed.current = event.key === 'Tab'
    }
    function forget() {
      tabbed.current = false
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('click', forget, true)
    window.addEventListener('popstate', forget)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('click', forget, true)
      window.removeEventListener('popstate', forget)
    }
  }, [])
  return tabbed
}

export function useRouteFocus(pathname: string) {
  const previousPathname = useRef(pathname)
  const tabbed = useTabbedSinceNavigationStart()
  useEffect(() => {
    if (previousPathname.current === pathname) return
    previousPathname.current = pathname
    let frame: number
    let held: HTMLElement | null = null
    let heldProvisional = false
    let provisionalFocus: HTMLElement | null = null
    let holdTimer: ReturnType<typeof setTimeout> | undefined
    const arrivalFocus = document.activeElement
    let pressed = false
    function onPress() {
      pressed = true
    }
    const observer = new MutationObserver(onMutation)
    function release() {
      held = null
      heldProvisional = false
      clearTimeout(holdTimer)
      observer.disconnect()
      document.removeEventListener('pointerdown', onPress, true)
      document.removeEventListener('focusout', onFocusOut, true)
      document.removeEventListener('pointerdown', release, true)
      document.removeEventListener('keydown', release, true)
    }
    function hold(target: HTMLElement, provisional: boolean) {
      held = target
      heldProvisional = provisional
      if (holdTimer === undefined) {
        holdTimer = setTimeout(release, REPLACED_HEADING_HOLD_MS)
        document.addEventListener('focusout', onFocusOut, true)
        document.addEventListener('pointerdown', release, true)
        document.addEventListener('keydown', release, true)
      }
    }
    function onMutation() {
      if (held) {
        const arrived = heldProvisional && document.activeElement === held ? findHeading() : null
        const headingArrived = arrived !== null && !arrived.closest('[data-route-loading]')
        if (!headingArrived && (held.isConnected || !focusIsIdle())) return
        provisionalFocus = headingArrived ? held : null
        held = null
        heldProvisional = false
      }
      scheduleFocus()
    }
    function onFocusOut(event: FocusEvent) {
      if (!held || event.target !== held || event.relatedTarget !== null) return
      requestAnimationFrame(() => {
        if (!held || !focusIsIdle()) return
        held = null
        heldProvisional = false
        scheduleFocus()
      })
    }
    function scheduleFocus() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const movedByPerson = tabbed.current || (pressed && document.activeElement !== arrivalFocus)
          const result = focusNewView(provisionalFocus, movedByPerson)
          provisionalFocus = null
          if (!result.done) return
          if (result.target) hold(result.target, result.provisional === true)
          else release()
        })
      })
    }
    observer.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('pointerdown', onPress, true)
    scheduleFocus()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      release()
    }
  }, [pathname, tabbed])
}
