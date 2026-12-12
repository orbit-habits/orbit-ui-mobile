import { vi } from 'vitest'
import { delayLazyModules } from './delay-lazy-modules.mjs'
// WHY: the collection pays the cold transform and package load, so a timed import pays only the evaluation and the delay. https://github.com/thomasluizon/orbit-tickets/issues/2553
import '@/components/ui/dropdown-menu-content'

const realNow = performance.now.bind(performance)

async function importDuration(load: () => Promise<unknown>) {
  vi.resetModules()
  const start = realNow()
  await load()
  return realNow() - start
}

/** Real time of a fresh import of the lazy menu content, which the delay plugin holds back. */
export function menuContentImportDuration() {
  return importDuration(() => import('@/components/ui/dropdown-menu-content'))
}

/** Real time of a fresh import of a component that the delay plugin leaves alone. */
export function undelayedImportDuration() {
  return importDuration(() => import('@/components/ui/badge'))
}

/** The source that the delay plugin gives the palette dialog. A real import costs a cold transform of 108 modules inside the test. */
export function paletteDialogTransform() {
  return delayLazyModules().transform('export {}', '/repo/apps/web/components/command/command-palette-dialog.tsx')
}
