import { motionDurations } from '../theme/motion'
import type { StateHook } from './state-adapter'

interface CheckPressAdapters {
  useState: StateHook
  requestFrame: (callback: () => void) => unknown
}

export interface CheckPressWrites {
  onLog?: () => unknown
  onUnlog?: () => unknown
}

export interface CheckPress {
  done: boolean
  toggle: (writes: CheckPressWrites, instant: boolean) => void
}

export interface SkipPress {
  leaving: boolean
  show: () => void
  release: () => void
  write: (skip: () => unknown) => void
}

// WHY: a frame never comes in a hidden page, so a 100 ms timer starts the write too, as https://github.com/vercel-labs/await-interaction-response does.
function startAfterFrame(requestFrame: CheckPressAdapters['requestFrame'], write: () => unknown, settled: () => void): void {
  let started = false
  const start = () => {
    if (started) return
    started = true
    void new Promise((resolve) => resolve(write())).finally(settled)
  }
  setTimeout(start, 100)
  requestFrame(() => setTimeout(start, 0))
}

/**
 * Fills a habit check on the frame of the press and starts the write after that frame, so the first frame never
 * waits on the list render that the write causes: https://reactnative.dev/docs/performance and
 * https://web.dev/articles/optimize-inp
 * `source` is the habit that the press read. A new object means that the caches answered, and they win.
 * The promise that `write` returns releases a press that changed no cache.
 */
export function createUseCheckPress({ useState, requestFrame }: CheckPressAdapters): (source: object, done: boolean) => CheckPress {
  return function useCheckPress(source: object, done: boolean): CheckPress {
    const [pressed, setPressed] = useState<{ source: object; done: boolean } | null>(null)
    if (pressed && pressed.source !== source) setPressed(null)
    const shown = pressed?.source === source ? pressed.done : done
    const toggle = (writes: CheckPressWrites, instant: boolean) => {
      const write = shown ? writes.onUnlog : writes.onLog
      if (!instant) {
        write?.()
        return
      }
      const mine = { source, done: !shown }
      setPressed(mine)
      const release = () => { setTimeout(() => setPressed((current) => current === mine ? null : current), 0) }
      startAfterFrame(requestFrame, () => write?.(), release)
    }
    return { done: shown, toggle }
  }
}

/**
 * Starts the exit of a skipped row on the frame of the press and writes the skip after that frame. A skipped row has no
 * state of its own: it leaves the day. A new `source` object means that the caches answered, and a row that stays shows again.
 * A row that did not change shows again only after its list exit time, so a fast answer cannot flash a row that leaves.
 */
export function createUseSkipPress({ useState, requestFrame }: CheckPressAdapters): (source: object) => SkipPress {
  return function useSkipPress(source: object): SkipPress {
    const [pressed, setPressed] = useState<{ source: object } | null>(null)
    if (pressed && pressed.source !== source) setPressed(null)
    const show = () => setPressed({ source })
    const release = () => setPressed(null)
    const write = (skip: () => unknown) => {
      const mine = { source }
      setPressed(mine)
      startAfterFrame(requestFrame, skip, () => { setTimeout(() => setPressed((current) => current === mine ? null : current), motionDurations.fast) })
    }
    return { leaving: pressed?.source === source, show, release, write }
  }
}
