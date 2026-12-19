import { expect, it } from 'vitest'
import { isShortPromptWindow, promptSheetOrbit, promptSheetOrbitFor } from '../contracts/overlay'

it('draws Orbit at 48 only in a window less than 624 tall', () => {
  expect([568, 623, 624, 667, 800].map(isShortPromptWindow)).toEqual([true, true, false, false, false])
})

it.each([
  { height: 568, extra: false, size: 48, inHeader: false },
  { height: 667, extra: false, size: 96, inHeader: false },
  { height: 700, extra: false, size: 96, inHeader: false },
  { height: 701, extra: false, size: 96, inHeader: false },
  { height: 568, extra: true, size: 48, inHeader: true },
  { height: 667, extra: true, size: 48, inHeader: true },
  { height: 700, extra: true, size: 48, inHeader: true },
  { height: 701, extra: true, size: 96, inHeader: false },
])('places Orbit at $size, in the header: $inHeader, in a window $height tall with extra content: $extra', ({ height, extra, size, inHeader }) => {
  expect(promptSheetOrbit(height, extra)).toEqual({ size, inHeader })
  expect(promptSheetOrbitFor(height < 624, height <= 700, extra)).toEqual({ size, inHeader })
})
