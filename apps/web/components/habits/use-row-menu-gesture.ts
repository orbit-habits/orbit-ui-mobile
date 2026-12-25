import { useEffect, type RefObject } from 'react'

const HOLD = 500
const STILL = 8

/** Opens the menu of a habit row with the right button, or with a long press of one still finger. A finger that moves scrolls the list or drags the row. */
export function useRowMenuGesture(anchor: RefObject<HTMLElement | null>, enabled: boolean, open: () => void) {
  useEffect(() => {
    const row = anchor.current?.closest<HTMLElement>('[data-testid="habit-row"]')
    if (!row || !enabled) return
    const events = new AbortController()
    const { signal } = events
    let timer: ReturnType<typeof setTimeout> | undefined
    let from = { x: 0, y: 0 }
    let held = false
    const release = () => clearTimeout(timer)
    row.addEventListener('contextmenu', (event) => { release(); event.preventDefault(); open() }, { signal })
    row.addEventListener('pointerdown', (event) => {
      release()
      held = false
      if (event.pointerType !== 'touch') return
      from = { x: event.clientX, y: event.clientY }
      // WHY: Safari on iPhone and iPad sends no contextmenu event for a long press, so the row times the press itself. https://developer.mozilla.org/docs/Web/API/Element/contextmenu_event#browser_compatibility
      timer = setTimeout(() => { held = true; open() }, HOLD)
    }, { signal })
    row.addEventListener('pointermove', (event) => { if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > STILL) release() }, { signal })
    row.addEventListener('pointerup', release, { signal })
    row.addEventListener('pointercancel', release, { signal })
    row.addEventListener('click', (event) => {
      if (!held) return
      held = false
      event.preventDefault()
      event.stopPropagation()
    }, { capture: true, signal })
    return () => { release(); events.abort() }
  }, [anchor, enabled, open])
}
