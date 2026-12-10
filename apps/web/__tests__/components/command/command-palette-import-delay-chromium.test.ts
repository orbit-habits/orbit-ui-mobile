import { expect, it } from 'vitest'
import type {} from '@/__tests__/support/chromium'
import { paletteDialogImportTimers } from '@/__tests__/support/palette-dialog-import-timers'

it('delays the palette dialog import past the findBy budget in the chromium project', async () => {
  expect(await paletteDialogImportTimers()).toContain(1500)
})
