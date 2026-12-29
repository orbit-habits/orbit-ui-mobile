import { readAppNavigationHistory } from '@/lib/app-navigation-history'

interface ScrollPlace {
  top: number
  key?: string
  offset: number
}

const SETTLE_MS = 4000
const STOP_INPUTS = ['wheel', 'touchstart', 'pointerdown', 'keydown']
const places = new Map<string, ScrollPlace>()
let stopRestoring = () => {}

const here = () => location.pathname + location.search

function pageScroller(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>('[data-shell-scroller] [data-page-viewport] .k-scroll')].find((page) => page.scrollHeight > page.clientHeight)
    ?? document.querySelector<HTMLElement>('[data-shell-scroller]')
}

function save(entry: string | undefined) {
  const page = pageScroller()
  if (!page || !entry) return
  const top = page.getBoundingClientRect().top
  const row = [...page.querySelectorAll<HTMLElement>('[data-row-key]')].find((item) => {
    const rect = item.getBoundingClientRect()
    return rect.height > 0 && rect.bottom > top
  })
  places.set(entry, { top: page.scrollTop, key: row?.dataset.rowKey, offset: row ? row.getBoundingClientRect().top - top : 0 })
}

function restore(entry: string) {
  const place = places.get(entry)
  if (!place?.top) return
  let frame = 0
  const startedAt = performance.now()
  const stop = () => {
    cancelAnimationFrame(frame)
    for (const name of STOP_INPUTS) removeEventListener(name, stop, true)
  }
  stopRestoring()
  stopRestoring = stop
  for (const name of STOP_INPUTS) addEventListener(name, stop, { capture: true, passive: true })
  const settle = () => {
    if (here() !== entry || performance.now() - startedAt > SETTLE_MS) return stop()
    const page = pageScroller()
    const row = place.key ? page?.querySelector(`[data-row-key="${CSS.escape(place.key)}"]`) : null
    if (page) {
      const delta = row ? row.getBoundingClientRect().top - page.getBoundingClientRect().top - place.offset : place.top - page.scrollTop
      if (Math.abs(delta) > 1) page.scrollTop += delta
    }
    frame = requestAnimationFrame(settle)
  }
  settle()
}

// WHY: a browser restores only the scroll of the window, and each page of Orbit scrolls inside its own element. The place of the page that the person leaves is kept at the press that leaves it, and at popstate the app history still names that page: https://developer.mozilla.org/en-US/docs/Web/API/History/scrollRestoration
if (typeof window !== 'undefined') {
  const keep = () => save(here())
  addEventListener('pointerdown', keep, { capture: true, passive: true })
  addEventListener('keydown', keep, { capture: true, passive: true })
  addEventListener('popstate', () => {
    const { entries, index } = readAppNavigationHistory()
    save(entries[index])
    restore(here())
  })
}
