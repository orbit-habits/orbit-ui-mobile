import { vi } from 'vitest'

const realNow = performance.now.bind(performance)

async function importDuration(load: () => Promise<unknown>) {
  vi.resetModules()
  const start = realNow()
  await load()
  return realNow() - start
}

/** Real time of a fresh import of the palette dialog, which the delay plugin holds back. */
export function paletteDialogImportDuration() {
  return importDuration(() => import('@/components/command/command-palette-dialog'))
}

/** Real time of a fresh import of the lazy menu content, which the delay plugin holds back. */
export function menuContentImportDuration() {
  return importDuration(() => import('@/components/ui/dropdown-menu-content'))
}

/** Real time of a fresh import of a component that the delay plugin leaves alone. */
export function undelayedImportDuration() {
  return importDuration(() => import('@/components/ui/badge'))
}
