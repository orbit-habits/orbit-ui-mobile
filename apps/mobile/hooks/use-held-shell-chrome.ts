import { useEffect, useState, useSyncExternalStore } from 'react'
import { SHELL_ROOT_PATHS } from '@orbit/shared/utils'

const HOLD_LIMIT_WHEN_PUSH_NEVER_ENDS_MS = 3000

const openedScreens = new Map<string, number>()
const listeners = new Set<() => void>()

/** The root stack calls this when a screen has finished opening. */
export function reportScreenOpened(routeName: string) {
  openedScreens.set(routeName, (openedScreens.get(routeName) ?? 0) + 1)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * Keeps the top and tab bars of a destination until a screen without them has opened over it.
 * Hiding them at the press resizes Today under the screen that has not arrived yet and shifts its list: https://github.com/thomasluizon/orbit-tickets/issues/2944
 * The same holds for every screen that hides them: https://github.com/thomasluizon/orbit-tickets/issues/2962
 * Returns the destination that the bars still belong to, or null when they can go.
 */
export function useHeldShellChrome(pathname: string, withoutChrome: boolean, routeName: string): string | null {
  const opened = useSyncExternalStore(subscribe, () => openedScreens.get(routeName) ?? 0)
  const [state, setState] = useState<{ path: string; heldFrom: string | null; opened: number }>({ path: pathname, heldFrom: null, opened })
  if (state.path !== pathname) {
    setState({ path: pathname, heldFrom: withoutChrome && SHELL_ROOT_PATHS.includes(state.path) ? state.path : null, opened })
  }
  const heldFrom = withoutChrome && opened === state.opened ? state.heldFrom : null
  useEffect(() => {
    if (heldFrom === null) return undefined
    const timer = setTimeout(() => setState((current) => ({ ...current, heldFrom: null })), HOLD_LIMIT_WHEN_PUSH_NEVER_ENDS_MS)
    return () => clearTimeout(timer)
  }, [heldFrom])
  return heldFrom
}
