'use client'

import { useEffect, useRef } from 'react'
import { getShellHeading } from '@/components/shell/shell-header'

const LOADING_BOUNDARY = '[data-route-loading]'

function findTarget(): HTMLElement | null {
  const main = document.querySelector<HTMLElement>('main')
  return getShellHeading(document) ?? main?.querySelector<HTMLElement>('h1') ?? main
}

function isPlacedByOthers(active: Element | null, origin: Element | null): active is HTMLElement {
  if (!(active instanceof HTMLElement) || active === document.body || active.closest(LOADING_BOUNDARY)) return false
  const inView = document.querySelector('main')?.contains(active) || document.querySelector('[data-shell-header]')?.contains(active)
  return Boolean(inView) || active !== origin
}

export function useRouteFocus(pathname: string) {
  const previousPathname = useRef(pathname)
  useEffect(() => {
    if (previousPathname.current === pathname) return
    previousPathname.current = pathname
    const origin = document.activeElement
    let placed: HTMLElement | null = null
    let frame = 0
    const observer = new MutationObserver(() => {
      if (!placed?.isConnected) scheduleFocus()
    })
    function onFocusIn(event: FocusEvent) {
      if (placed && event.target !== placed) stop()
    }
    function stop() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      document.removeEventListener('focusin', onFocusIn)
    }
    function place() {
      const active = document.activeElement
      if (placed?.isConnected || (placed && active !== document.body && active !== null)) return
      placed = null
      if (document.querySelector('[data-menu-trigger][aria-expanded="true"]')) return stop()
      const target = findTarget()
      if (!target || target.closest(LOADING_BOUNDARY)) return
      if (isPlacedByOthers(active, origin)) {
        placed = active
        return
      }
      placed = target
      target.tabIndex = -1
      target.focus({ preventScroll: true })
    }
    function scheduleFocus() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(place)
      })
    }
    observer.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('focusin', onFocusIn)
    scheduleFocus()
    return stop
  }, [pathname])
}
