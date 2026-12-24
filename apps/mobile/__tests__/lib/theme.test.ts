import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createSurfaces,
  createTokensV2,
  getRuntimeTheme,
  setRuntimeTheme,
  tintFromPrimary,
  tokens,
  responsiveTypeStyle,
} from '@/lib/theme'

type Rgb = readonly [number, number, number]

const SCHEMES = ['orange'] as const
const MODES = ['dark', 'light'] as const

function tokenBlock(heading: string): string {
  const design = readFileSync(resolve(process.cwd(), '../../DESIGN.md'), 'utf8')
  const section = design.slice(design.indexOf(heading))
  const blockStart = section.indexOf('```') + 3
  const blockEnd = section.indexOf('```', blockStart)
  return section.slice(blockStart, blockEnd)
}

function documentedTokenNames(): string[] {
  const blocks = [
    tokenBlock('### Dark mode (the primary theme, byte-exact)'),
    tokenBlock('### Light mode (MANDATORY, ships with every surface)'),
  ]
  const cssTokens = [...new Set(blocks.flatMap((block) =>
    [...block.matchAll(/--[a-z0-9-]+/g)].map(([token]) => token),
  ))]
  return cssTokens.map((token) => token
    .slice(2)
    .replace(/-([a-z0-9])/g, (_, character: string) => character.toUpperCase()))
}

function parseColor(color: string): { channels: Rgb; alpha: number } {
  if (color.startsWith('#')) {
    return {
      channels: [1, 3, 5].map((offset) =>
        Number.parseInt(color.slice(offset, offset + 2), 16),
      ) as unknown as Rgb,
      alpha: 1,
    }
  }
  const channels = color.match(/[\d.]+/g)?.map(Number)
  if (!channels || channels.length < 3) throw new Error(`Unsupported color: ${color}`)
  return {
    channels: channels.slice(0, 3) as unknown as Rgb,
    alpha: channels[3] ?? 1,
  }
}

function composite(color: string, background: Rgb): Rgb {
  const { channels, alpha } = parseColor(color)
  return channels.map((channel, index) =>
    Math.round(channel * alpha + background[index]! * (1 - alpha)),
  ) as unknown as Rgb
}

function contrast(foreground: string, background: Rgb): number {
  const linear = (channel: number) => {
    const normalized = channel / 255
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4
  }
  const luminance = (channels: Rgb) =>
    0.2126 * linear(channels[0]) +
    0.7152 * linear(channels[1]) +
    0.0722 * linear(channels[2])
  const foregroundLuminance = luminance(parseColor(foreground).channels)
  const backgroundLuminance = luminance(background)
  return (
    (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
    (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)
  )
}

describe('mobile theme runtime', () => {
  it.each(MODES)('preserves resolved %s tokens when a partial update contains undefined', (themeMode) => {
    setRuntimeTheme({ scheme: 'orange', themeMode })
    const resolved = createTokensV2()

    setRuntimeTheme({ scheme: undefined, themeMode: undefined })

    expect(createTokensV2()).toEqual(resolved)
    expect(getRuntimeTheme()).toEqual({ scheme: 'orange', themeMode })
  })

  it.each([
    [412, 32, 34.56, -1.44, 34, 35.7, -1.53],
    [639.99, 32, 34.56, -1.44, 34, 35.7, -1.53],
    [640, 44, 47.52, -1.98, 44, 44.88, -1.98],
    [1416, 44, 47.52, -1.98, 44, 44.88, -1.98],
  ])('maps the granted type pairs to native metrics at %s', (width, headingSize, headingHeight, headingTracking, allowanceSize, allowanceHeight, allowanceTracking) => {
    const heading = responsiveTypeStyle('habitTitle', width)
    expect(heading.fontFamily).toBe('SpaceGrotesk_600SemiBold')
    expect(heading.fontSize).toBe(headingSize)
    expect(heading.lineHeight).toBeCloseTo(headingHeight)
    expect(heading.letterSpacing).toBeCloseTo(headingTracking)
    expect(heading.fontVariant).toBeUndefined()
    const allowance = responsiveTypeStyle('allowance', width)
    expect(allowance.fontFamily).toBe('SpaceGrotesk_600SemiBold')
    expect(allowance.fontSize).toBe(allowanceSize)
    expect(allowance.lineHeight).toBeCloseTo(allowanceHeight)
    expect(allowance.letterSpacing).toBeCloseTo(allowanceTracking)
    expect(allowance.fontVariant).toEqual(['tabular-nums'])
  })

  afterEach(() => {
    setRuntimeTheme({ scheme: 'orange', themeMode: 'dark' })
  })

  for (const scheme of SCHEMES) {
    for (const mode of MODES) {
      it(`${scheme} ${mode} emits every active token named in DESIGN.md`, () => {
        const resolved = createTokensV2(scheme, mode)
        for (const token of documentedTokenNames()) {
          expect(resolved, token).toHaveProperty(token)
          expect(resolved[token as keyof typeof resolved], token).not.toBe('')
        }
      })
    }
  }

  it('dark resolves the granted accent byte-exact', () => {
    const dark = createTokensV2('orange', 'dark')

    expect(dark.bg).toBe('#09090B')
    expect(dark.bgCard).toBe('rgba(9,9,11,0)')
    expect(dark.bgField).toBe('rgba(9,9,11,0)')
    expect(dark.bgWell).toBe('#1B1B1F')
    expect(dark.bgElev).toBe('#1B1B1F')
    expect(dark.bgElev2).toBe('#2A2A2F')
    expect(dark.bgHover).toBe('rgba(250,250,250,0.13)')
    expect(dark.bgSunk).toBe('#1B1B1F')
    expect(dark.hairline).toBe('rgba(255,255,255,0)')
    expect(dark.borderControl).toBe('#77777D')
    expect(dark.hairlineGhost).toBe('rgba(255,255,255,0)')
    expect(dark.hairlineStrong).toBe('rgba(255,255,255,0.16)')
    expect(dark.scrim).toBe('rgba(9,9,11,0.6)')
    expect(dark.fg1).toBe('#F4F4F6')
    expect(dark.fg2).toBe('#C2C2C7')
    expect(dark.fg3).toBe('#929298')
    expect(dark.fg4).toBe('#77777D')
    expect(dark.trackEmpty).toBe('#8B8B90')
    expect(dark.primary).toBe('#C4530F')
    expect(dark.primaryHover).toBe('#B74E12')
    expect(dark.primaryPressed).toBe('#A24716')
    expect(dark.primarySoft).toBe('#ED773E')
    expect(dark.primaryText).toBe('#ED773E')
    expect(dark.primaryDim).toBe('#261611')
    expect(dark.primaryRgb).toBe('196,83,15')
    expect(dark.fgOnPrimary).toBe('#FFFFFF')
    expect(dark.statusDone).toBe('#F4F4F6')
    expect(dark.statusEmpty).toBe('#8B8B90')
    expect(dark.statusFrozen).toBe('#C2C2C7')
    expect(dark.statusOverdue).toBe('#ED773E')
    expect(dark.statusBad).toBe('#FF8A80')
    expect(dark.fgOnBad).toBe('#09090B')
    expect(dark.fgOnOverdue).toBe('#09090B')
    expect(dark.selectionBg).toBe('rgba(196,83,15,0.32)')
  })

  it('renders every historical stored scheme with the granted accent', () => {
    for (const scheme of ['purple', 'blue', 'green', 'rose', 'orange', 'cyan'] as const) {
      expect(createTokensV2(scheme, 'dark').primary).toBe('#C4530F')
      expect(createTokensV2(scheme, 'light').primary).toBe('#C4530F')
      expect(createTokensV2(scheme, 'dark').fgOnPrimary).toBe('#FFFFFF')
      expect(createTokensV2(scheme, 'light').fgOnPrimary).toBe('#FFFFFF')
    }
  })

  it('normalizes a stored runtime scheme to orange', () => {
    setRuntimeTheme({ scheme: 'blue', themeMode: 'dark' })
    expect(getRuntimeTheme().scheme).toBe('orange')
    expect(tokens.primary).toBe('#C4530F')
  })

  for (const mode of MODES) {
    it(`${mode} keeps every accent contrast floor and completed status separate`, () => {
      const resolved = createTokensV2('orange', mode)
      const canvas = parseColor(resolved.bg).channels
      expect(contrast(resolved.fgOnPrimary, parseColor(resolved.primary).channels)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(resolved.primary, canvas)).toBeGreaterThanOrEqual(3)
      expect(contrast(resolved.primarySoft, canvas)).toBeGreaterThanOrEqual(4.5)
      expect(resolved.statusDone).not.toBe(resolved.primary)
    })
  }

  it('exposes AA status text variants alongside the base status colors', () => {
    const dark = createTokensV2('orange', 'dark')
    const light = createTokensV2('orange', 'light')

    expect(dark.statusOverdueText).toBe(dark.statusOverdue)
    expect(dark.statusBadText).toBe('#FF8A80')
    expect(light.statusBadText).toBe('#A8231B')
    expect(light.statusBadText).not.toBe(light.statusBad)
    expect(light.statusOverdue).toBe('#C4530F')
    expect(light.statusOverdueText).toBe('#9C3F09')
    expect(dark.fgOnBad).toBe('#09090B')
    expect(light.fgOnBad).toBe('#FFFFFF')
  })

  it('light uses the pale canvas and its granted accent variants', () => {
    const light = createTokensV2('orange', 'light')

    expect(light.bg).toBe('#FAFAFA')
    expect(light.bgCard).toBe('rgba(250,250,250,0)')
    expect(light.bgField).toBe('rgba(250,250,250,0)')
    expect(light.bgWell).toBe('#EDEDF0')
    expect(light.bgElev).toBe('#EDEDF0')
    expect(light.bgElev2).toBe('#DEDEE3')
    expect(light.bgHover).toBe('rgba(9,9,11,0.11)')
    expect(light.bgSunk).toBe('#EDEDF0')
    expect(light.hairline).toBe('rgba(9,9,11,0)')
    expect(light.borderControl).toBe('#85858B')
    expect(light.hairlineGhost).toBe('rgba(9,9,11,0)')
    expect(light.hairlineStrong).toBe('rgba(9,9,11,0.16)')
    expect(light.scrim).toBe('rgba(9,9,11,0.32)')
    expect(light.fg1).toBe('#1A1A1D')
    expect(light.fg2).toBe('#424247')
    expect(light.fg3).toBe('#66666C')
    expect(light.fg4).toBe('#85858B')
    expect(light.trackEmpty).toBe('#7E7E84')
    expect(light.primary).toBe('#C4530F')
    expect(light.primaryHover).toBe('#B74E12')
    expect(light.primaryPressed).toBe('#A24716')
    expect(light.primarySoft).toBe('#C15109')
    expect(light.primaryText).toBe('#9C3F09')
    expect(light.primaryDim).toBe('#F4DDD3')
    expect(light.primaryRgb).toBe('196,83,15')
    expect(light.fgOnPrimary).toBe('#FFFFFF')
    expect(light.statusDone).toBe('#1A1A1D')
    expect(light.statusEmpty).toBe('#7E7E84')
    expect(light.statusFrozen).toBe('#424247')
    expect(light.statusOverdue).toBe('#C4530F')
    expect(light.statusBad).toBe('#B3261E')
    expect(light.fgOnBad).toBe('#FFFFFF')
    expect(light.fgOnOverdue).toBe('#FFFFFF')
    expect(light.selectionBg).toBe('rgba(196,83,15,0.18)')
    expect(light.bg).not.toBe(createTokensV2('orange', 'dark').bg)
  })

  it('updates the exported tokens proxy when runtime theme changes', () => {
    setRuntimeTheme({ scheme: 'blue', themeMode: 'light' })

    expect(getRuntimeTheme()).toEqual({ scheme: 'orange', themeMode: 'light' })
    expect(tokens.bg).toBe(createTokensV2('blue', 'light').bg)
    expect(tokens.primary).toBe(createTokensV2('blue', 'light').primary)
  })

  it('derives primary tints from the granted accent channels', () => {
    const green = createTokensV2('green', 'dark')

    expect(tintFromPrimary(green, 0.18)).toBe('rgba(196,83,15,0.18)')
  })

  it('uses the opaque overlay role for dark sheets', () => {
    const dark = createTokensV2('orange', 'dark')
    const darkSurfaces = createSurfaces('orange', 'dark')

    expect(darkSurfaces.sheet.backgroundColor).toBe(dark.bgElev)
    expect(darkSurfaces.elevated.backgroundColor).toBe(dark.bgElev)
  })

  it('uses the opaque raised paper for light sheets', () => {
    const lightSurfaces = createSurfaces('orange', 'light')

    expect(lightSurfaces.sheet.backgroundColor).toBe('#EDEDF0')
    expect(lightSurfaces.elevated.backgroundColor).toBe('#EDEDF0')
  })

  it('keeps neutral text AA on every raised and tinted component surface', () => {
    for (const scheme of SCHEMES) {
      for (const mode of ['dark', 'light'] as const) {
        const resolved = createTokensV2(scheme, mode)
        const canvas = parseColor(resolved.bg).channels
        const card = composite(resolved.bgCard, canvas)
        const elevated = composite(resolved.bgElev, canvas)
        const sheet = parseColor(resolved.bgSheet).channels
        const tint = composite(tintFromPrimary(resolved, 0.12), card)

        for (const [foreground, background] of [
          [resolved.fg1, card],
          [resolved.fg1, elevated],
          [resolved.fg2, sheet],
          [resolved.fg1, tint],
        ] as const) {
          expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })
})
