const PALETTE_DIALOG = '/components/command/command-palette-dialog.tsx'
const PALETTE_DIALOG_DELAY_MS = 1500

/**
 * Makes the import of the palette dialog cost more than the 1000 ms default findBy budget, so a test that finds the
 * palette without `waitForLazyContent` fails on every run and not only on a slow runner.
 * The delay shares the first source line, so line numbers and coverage stay the same.
 */
export function delayPaletteDialog() {
  return {
    name: 'delay-palette-dialog',
    enforce: 'pre',
    transform(source, moduleId) {
      if (!moduleId.split('?')[0].replaceAll('\\', '/').endsWith(PALETTE_DIALOG)) return
      return `await new Promise((resolve) => setTimeout(resolve, ${PALETTE_DIALOG_DELAY_MS})); ${source}`
    },
  }
}
