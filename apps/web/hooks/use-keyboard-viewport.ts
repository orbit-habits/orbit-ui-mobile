'use client'

import { useLayoutEffect, type RefObject } from 'react'
import { afterPaint } from '@/lib/after-paint'

const subscriptions = new WeakMap<VisualViewport, {
  listeners: Set<() => void>
  cleanup: () => void
}>()

export function subscribeKeyboardViewport(viewport: VisualViewport, listener: () => void) {
  let subscription = subscriptions.get(viewport)
  if (!subscription) {
    const listeners = new Set<() => void>()
    const notify = () => listeners.forEach(callback => callback())
    // eslint-disable-next-line local/no-scroll-listener-motion -- Keyboard panning updates DOM clearance without driving React state https://github.com/thomasluizon/orbit-tickets/issues/1907
    viewport.addEventListener('scroll', notify)
    viewport.addEventListener('resize', notify)
    subscription = {
      listeners,
      cleanup: () => {
        viewport.removeEventListener('scroll', notify)
        viewport.removeEventListener('resize', notify)
      },
    }
    subscriptions.set(viewport, subscription)
  }
  subscription.listeners.add(listener)
  return () => {
    subscription.listeners.delete(listener)
    if (subscription.listeners.size) return
    subscriptions.delete(viewport)
    subscription.cleanup()
  }
}

const shortened = new WeakSet<VisualViewport>()
const watched = new WeakSet<VisualViewport>()

/**
 * Keeps the height of the window with no keyboard, for all the time that the app is open. The size is read one time and then only
 * when the browser tells that it changed, so a sheet or a page that opens never lays itself out to ask for it.
 */
export function watchKeyboardViewport(viewport: VisualViewport) {
  if (watched.has(viewport)) return
  watched.add(viewport)
  viewport.addEventListener('resize', () => { isKeyboardViewportOpen(viewport) })
  if (viewport.scale === 1) noteFullHeight(viewport)
}

function fitKeyboardViewport(viewport: VisualViewport, fit: () => void): () => void {
  watchKeyboardViewport(viewport)
  if (!shortened.has(viewport)) return afterPaint(fit)
  fit()
  return () => undefined
}

/**
 * Fits a part to the on-screen keyboard now and at each change of the keyboard. With no keyboard on the screen the size of the window is
 * read after the next picture, so a page that opens never lays itself out inside the press. Returns the function that ends it.
 */
export function followKeyboardViewport(viewport: VisualViewport, fit: () => void): () => void {
  const stop = fitKeyboardViewport(viewport, fit)
  const unsubscribe = subscribeKeyboardViewport(viewport, fit)
  return () => {
    stop()
    unsubscribe()
  }
}

export function needsKeyboardViewportResize(viewport: VisualViewport) {
  return viewport.scale === 1 && viewport.height < document.documentElement.clientHeight
}

const fullViewportHeights = new WeakMap<VisualViewport, { width: number, fullHeight: number }>()

function noteFullHeight(viewport: VisualViewport) {
  const { width, height } = viewport
  const record = fullViewportHeights.get(viewport)
  const fullHeight = record && record.width === width ? Math.max(record.fullHeight, height) : height
  fullViewportHeights.set(viewport, { width, fullHeight })
  return fullHeight
}

/**
 * Whether an on-screen keyboard covers part of the page at zoom 1: the visual viewport is shorter than the layout
 * viewport (iOS) or than the tallest zoom-1 height any caller saw at the current width (Android, where the keyboard
 * shortens both). Every call records that height, so a caller that mounts while the Android keyboard is open still
 * sees it open. A keyboard changes the height only, so a new width (a rotation or a window resize) starts a new record.
 */
export function isKeyboardViewportOpen(viewport: VisualViewport) {
  if (viewport.scale !== 1) return false
  const open = viewport.height < Math.max(noteFullHeight(viewport), document.documentElement.clientHeight)
  if (open) shortened.add(viewport)
  else shortened.delete(viewport)
  return open
}

function revealField(root: HTMLElement, viewport: VisualViewport) {
  const field = root.ownerDocument.activeElement
  if (!(field instanceof HTMLElement) || !root.contains(field)
    || !field.matches('input, textarea, [contenteditable="true"]')) return
  for (let parent = field.parentElement; parent && root.contains(parent); parent = parent.parentElement) {
    const style = getComputedStyle(parent)
    if (!/(auto|scroll)/.test(style.overflowY)) continue
    const bounds = field.getBoundingClientRect()
    const container = parent.getBoundingClientRect()
    // WHY: a scroller with a sticky foot (the main button of a desk) keeps its room in scroll-padding, so the field ends above that button. https://developer.mozilla.org/en-US/docs/Web/CSS/scroll-padding
    const top = Math.max(container.top + parent.clientTop, viewport.offsetTop) + Math.max(24, Number.parseFloat(style.scrollPaddingTop) || 0)
    const bottom = Math.min(
      container.top + parent.clientTop + parent.clientHeight,
      viewport.offsetTop + viewport.height,
    ) - Math.max(24, Number.parseFloat(style.scrollPaddingBottom) || 0)
    const delta = bounds.top < top || bounds.height > bottom - top
      ? bounds.top - top
      : Math.max(0, bounds.bottom - bottom)
    parent.scrollTop = Math.max(0, parent.scrollTop + (delta < 0 ? Math.floor(delta) : Math.ceil(delta)))
  }
}

function attachKeyboardViewport(root: HTMLElement, viewport: VisualViewport) {
  const update = () => {
    const resize = needsKeyboardViewportResize(viewport)
    root.style.height = resize ? `${viewport.height}px` : ''
    root.style.minHeight = resize ? `${viewport.height}px` : ''
    if (resize) {
      root.style.setProperty('--keyboard-viewport-height', `${viewport.height}px`)
    } else {
      root.style.removeProperty('--keyboard-viewport-height')
    }
    if (isKeyboardViewportOpen(viewport)) revealField(root, viewport)
  }
  const observer = new ResizeObserver(update)
  let stop = fitKeyboardViewport(viewport, update)
  const focus = (event: FocusEvent) => {
    observer.disconnect()
    observer.observe(root)
    if (event.target instanceof HTMLElement) observer.observe(event.target)
    stop()
    stop = fitKeyboardViewport(viewport, update)
  }
  const unsubscribe = subscribeKeyboardViewport(viewport, update)
  root.addEventListener('focusin', focus)
  return () => {
    stop()
    unsubscribe()
    observer.disconnect()
    root.removeEventListener('focusin', focus)
    root.style.height = ''
    root.style.minHeight = ''
    root.style.removeProperty('--keyboard-viewport-height')
  }
}

/** Sizes the root to the part of the window that an on-screen keyboard leaves, and scrolls the focused field of the root into that part. */
export function useKeyboardViewport(rootRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const root = rootRef.current
    const viewport = window.visualViewport
    if (!root || !viewport) return
    return attachKeyboardViewport(root, viewport)
  }, [rootRef])
}

/** The same as `useKeyboardViewport`, for a root that mounts after its owner, such as the popup of a portal. */
export function useKeyboardViewportOn(root: HTMLElement | null) {
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!root || !viewport) return
    return attachKeyboardViewport(root, viewport)
  }, [root])
}
