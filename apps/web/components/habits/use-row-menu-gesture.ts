import { menuKey, menuPosition, type MenuPosition } from '@/components/ui/menu-position'
import { useEffect, type RefObject } from 'react'

const HOLD = 500
const STILL = 8

/** Opens the menu of a habit row with the right button, or with a long press of one still finger. A finger that moves scrolls the list or drags the row. */
export function useRowMenuGesture(anchor: RefObject<HTMLElement | null>, enabled: boolean, open: (position?: MenuPosition) => void) {
  useEffect(() => {
    const row = anchor.current?.closest<HTMLElement>('[data-testid="habit-row"]')
    if (!row || !enabled) return
    let touch: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let held = false
    const release = () => clearTimeout(timer)
    const onMenu = (event: MouseEvent) => {
      release()
      event.preventDefault()
      open(menuPosition(event))
    }
    const onKey = (event: KeyboardEvent) => menuKey(event, open)
    const onPress = (event: PointerEvent) => {
      release()
      touch?.abort()
      held = false
      if (event.pointerType !== 'touch') return
      const from = { x: event.clientX, y: event.clientY }
      // WHY: a list mounts many rows in one step, so a row listens to a finger only while a finger is on it. https://web.dev/articles/optimize-long-tasks
      touch = new AbortController()
      const { signal } = touch
      row.addEventListener('pointermove', (moved) => { if (Math.hypot(moved.clientX - from.x, moved.clientY - from.y) > STILL) release() }, { signal })
      row.addEventListener('pointerup', release, { signal })
      row.addEventListener('pointercancel', release, { signal })
      row.addEventListener('click', (click) => {
        if (!held) return
        held = false
        click.preventDefault()
        click.stopPropagation()
      }, { capture: true, signal })
      // WHY: Safari on iPhone and iPad sends no contextmenu event for a long press, so the row times the press itself. https://developer.mozilla.org/docs/Web/API/Element/contextmenu_event#browser_compatibility
      timer = setTimeout(() => { held = true; open() }, HOLD)
    }
    row.addEventListener('keydown', onKey)
    row.addEventListener('contextmenu', onMenu)
    row.addEventListener('pointerdown', onPress)
    return () => {
      release()
      touch?.abort()
      row.removeEventListener('keydown', onKey)
      row.removeEventListener('contextmenu', onMenu)
      row.removeEventListener('pointerdown', onPress)
    }
  }, [anchor, enabled, open])
}
