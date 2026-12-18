import { expect, it } from 'vitest'
import { isShortPromptWindow } from '../contracts/overlay'

it('draws Orbit at 48 only in a window less than 600 tall', () => {
  expect([568, 599, 600, 667, 800].map(isShortPromptWindow)).toEqual([true, true, false, false, false])
})
