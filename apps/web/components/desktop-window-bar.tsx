'use client'

import { useSyncExternalStore } from 'react'
import { desktopWindowPlatform } from '@/lib/desktop-window'
import { onDemand } from '@/lib/on-demand'

function subscribeToShell() { return () => {} }
function serverPlatform() { return null }

// WHY: only the desktop shell draws this bar, so a browser never loads it. https://webpack.js.org/guides/code-splitting/#dynamic-imports
const { useModule: useWindowBarModule } = onDemand(() => import('./desktop-window-bar-frame'))

/** The one Orbit-drawn top bar of the desktop shell. It renders only where the shell has no native title bar. */
export function DesktopWindowBar() {
  const platform = useSyncExternalStore(subscribeToShell, desktopWindowPlatform, serverPlatform)
  const { module: frame } = useWindowBarModule(platform !== null)
  return platform && frame ? <frame.WindowBar platform={platform} /> : null
}
