import { useEffect, useRef } from 'react'
import { getShellHeading } from './shell-header'

const LOADING_BOUNDARY = '[data-route-loading]'
const SCROLLER = '[data-shell-scroller]'

function focusQuietly(target: HTMLElement) {
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1
  target.focus({ preventScroll: true })
}

function followFocusToRealHeading(initial: HTMLElement): () => void {
  const scroller = document.querySelector<HTMLElement>(SCROLLER)
  const fallback = initial === scroller
  if (!fallback && !initial.closest(LOADING_BOUNDARY)) return () => {}

  let target = initial
  const roots = [scroller, document.querySelector<HTMLElement>('[data-shell-header]')]
    .filter((root): root is HTMLElement => root !== null)
  const observer = new MutationObserver(() => {
    const active = document.activeElement
    const held = target.isConnected && active === target
    const dropped = !target.isConnected && (active === null || active === document.body)
    if (!dropped && !held) {
      stop()
      return
    }
    if (held && target !== scroller) return
    const next = getShellHeading(document)
    if (!next || next === target) return
    target = next
    focusQuietly(next)
    if (!next.closest(LOADING_BOUNDARY)) stop()
  })
  const onFocusIn = (event: FocusEvent) => {
    if (event.target !== target) stop()
  }
  function stop() {
    observer.disconnect()
    document.removeEventListener('focusin', onFocusIn)
  }
  for (const root of roots) observer.observe(root, { childList: true, subtree: true, attributeFilter: ['hidden', 'inert'] })
  document.addEventListener('focusin', onFocusIn)
  return stop
}

export function useArrivalFocus(pathname: string) {
  const previousPathname = useRef(pathname)
  useEffect(() => {
    if (previousPathname.current === pathname) return
    previousPathname.current = pathname
    let stopFollowing = () => {}
    const frame = requestAnimationFrame(() => {
      if (document.querySelector('[data-menu-trigger][aria-expanded="true"]')) return
      const target = getShellHeading(document) ?? document.querySelector<HTMLElement>(SCROLLER)
      if (!target) return
      focusQuietly(target)
      stopFollowing = followFocusToRealHeading(target)
    })
    return () => {
      cancelAnimationFrame(frame)
      stopFollowing()
    }
  }, [pathname])
}
