import { describe, expect, it } from 'vitest'
import { schemes } from '../theme/color-schemes'
import { neutralColors, statusConstants } from '../theme/neutral-ramp'
import { contrastOnSurface } from './contrast'
import { lightHoverTextSurfaces } from './light-hover-surfaces'

const coloredForegrounds = [
  ['destructive text', statusConstants.light.badText],
  ['overdue text', statusConstants.light.overdueText],
  ['raised accent text', schemes.orange.accent.light.primaryText],
] as const

describe('light hover foregrounds', () => {
  for (const { name, layers } of lightHoverTextSurfaces) {
    it.each(coloredForegrounds)('keeps %s readable on ' + name, (_role, restingColor) => {
      expect(contrastOnSurface(restingColor, layers)).toBeGreaterThanOrEqual(4.5)
    })
  }

  it('keeps the muted text that a light hover promotes readable on each surface', () => {
    for (const { layers } of lightHoverTextSurfaces) {
      expect(contrastOnSurface(neutralColors.light.fg2, layers)).toBeGreaterThanOrEqual(4.5)
    }
  })
})
