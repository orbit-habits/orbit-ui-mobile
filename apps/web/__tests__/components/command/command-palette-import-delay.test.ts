import { expect, it } from 'vitest'
import { paletteDialogImportTimers } from '@/__tests__/support/palette-dialog-import-timers'

it('delays the palette dialog import past the findBy budget in the jsdom project', async () => {
  expect(await paletteDialogImportTimers()).toContain(1500)
})
