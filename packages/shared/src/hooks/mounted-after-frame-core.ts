import type { StateHook } from './state-adapter'

interface MountedAfterFrameAdapters {
  useState: StateHook
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  requestFrame: (callback: () => void) => unknown
}

/**
 * Holds a heavy subtree back until the first frame of its screen is drawn: a task after the next frame, as
 * https://web.dev/articles/optimize-inp yields to paint. A frame never comes in a hidden page, so a 100 ms timer
 * mounts it too, as https://github.com/vercel-labs/await-interaction-response does.
 */
export function createUseMountedAfterFrame({ useState, useEffect, requestFrame }: MountedAfterFrameAdapters) {
  return function useMountedAfterFrame(deferred: boolean): boolean {
    const [mounted, setMounted] = useState(!deferred)
    useEffect(() => {
      if (mounted) return undefined
      let cancelled = false
      const mount = () => { if (!cancelled) setMounted(true) }
      const floor = setTimeout(mount, 100)
      requestFrame(() => setTimeout(mount, 0))
      return () => { cancelled = true; clearTimeout(floor) }
    }, [mounted])
    return mounted
  }
}
