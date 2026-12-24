import { describe, it, expect } from 'vitest'
import { BUTTON_SIZES, type ButtonSize } from '../theme'

const SIZES: ButtonSize[] = ['sm', 'md']

describe('button geometry', () => {
  it('exposes the sm/md size scale', () => {
    expect(Object.keys(BUTTON_SIZES).sort((left, right) => left.localeCompare(right))).toEqual([
      'md',
      'sm',
    ])
  })

  it('keeps the medium pill geometry with an allowed icon size', () => {
    expect(BUTTON_SIZES.md).toEqual({
      height: 48,
      paddingX: 24,
      fontSize: 16,
      iconSize: 20,
      gap: 9,
    })
  })

  it('scales height, padding, font, and gap monotonically sm < md, with one icon size', () => {
    expect(BUTTON_SIZES.sm.iconSize).toBe(BUTTON_SIZES.md.iconSize)
    const keys = ['height', 'paddingX', 'fontSize', 'gap'] as const
    for (const key of keys) {
      expect(BUTTON_SIZES.sm[key]).toBeLessThan(BUTTON_SIZES.md[key])
    }
  })

  it('gives every size a complete, positive spec', () => {
    for (const size of SIZES) {
      const spec = BUTTON_SIZES[size]
      for (const value of Object.values(spec)) {
        expect(value).toBeGreaterThan(0)
      }
    }
  })
})
