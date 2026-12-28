interface ScrollPlace {
  top: number
  rowKey: string | null
  rowOffset: number
}

const SETTLE_MS = 4000
const MAX_PLACES = 50
const places = new Map<string, ScrollPlace>()
let poppedEntry: string | null = null
let shownEntry: string | null = null
let listening = false
let stopRestoring: (() => void) | null = null

function currentEntry(): string {
  return `${globalThis.location.pathname}${globalThis.location.search}`
}

function activeScroller(): HTMLElement | null {
  const pages = [...document.querySelectorAll<HTMLElement>('[data-shell-scroller] [data-page-viewport] .k-scroll')]
  return pages.find((page) => page.scrollHeight > page.clientHeight) ?? document.querySelector<HTMLElement>('[data-shell-scroller]')
}

function saveActive(entry: string | null) {
  const scroller = activeScroller()
  if (scroller && entry) save(scroller, entry)
}

// WHY: a browser restores only the scroll of the window, and each page of Orbit scrolls inside its own element: https://developer.mozilla.org/en-US/docs/Web/API/History/scrollRestoration
function listenForPop() {
  if (listening || typeof window === 'undefined') return
  listening = true
  const beforeInput = () => { shownEntry = currentEntry(); saveActive(shownEntry) }
  globalThis.addEventListener('pointerdown', beforeInput, { capture: true, passive: true })
  globalThis.addEventListener('keydown', beforeInput, { capture: true, passive: true })
  globalThis.addEventListener('popstate', () => {
    saveActive(shownEntry)
    poppedEntry = currentEntry()
    restoreScrollAfterPop()
  })
}

listenForPop()

function firstVisibleRow(scroller: HTMLElement): { key: string; offset: number } | null {
  const top = scroller.getBoundingClientRect().top
  for (const row of scroller.querySelectorAll<HTMLElement>('[data-row-key]')) {
    const rect = row.getBoundingClientRect()
    if (rect.height > 0 && rect.bottom > top) return { key: row.dataset.rowKey ?? '', offset: rect.top - top }
  }
  return null
}

function rowOf(scroller: HTMLElement, key: string): HTMLElement | null {
  return scroller.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(key)}"]`)
}

function save(scroller: HTMLElement, entry: string) {
  if (!scroller.isConnected) return
  const row = firstVisibleRow(scroller)
  places.delete(entry)
  places.set(entry, { top: scroller.scrollTop, rowKey: row?.key ?? null, rowOffset: row?.offset ?? 0 })
  if (places.size > MAX_PLACES) places.delete(places.keys().next().value!)
}

/** Gives a page that the person reached with back, by the arrow of the app or of the browser, the place where they left it. A new visit starts at the top. */
export function restoreScrollAfterPop(): void {
  const entry = currentEntry()
  shownEntry = entry
  if (poppedEntry !== entry) return
  poppedEntry = null
  const place = places.get(entry)
  if (!place || place.top <= 0) return
  stopRestoring?.()

  let frame = 0
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
  const stop = () => {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    for (const name of inputs) globalThis.removeEventListener(name, stop, { capture: true })
    if (stopRestoring === stop) stopRestoring = null
  }
  stopRestoring = stop
  for (const name of inputs) globalThis.addEventListener(name, stop, { capture: true, passive: true })

  const startedAt = performance.now()
  const settle = () => {
    if (currentEntry() !== entry) { stop(); return }
    const scroller = activeScroller()
    if (scroller) {
      const row = place.rowKey ? rowOf(scroller, place.rowKey) : null
      if (row) {
        const delta = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - place.rowOffset
        if (Math.abs(delta) > 1) scroller.scrollTop += delta
      } else if (Math.abs(scroller.scrollTop - place.top) > 1) {
        scroller.scrollTop = place.top
      }
    }
    if (performance.now() - startedAt < SETTLE_MS) frame = requestAnimationFrame(settle)
    else stop()
  }
  settle()
}
