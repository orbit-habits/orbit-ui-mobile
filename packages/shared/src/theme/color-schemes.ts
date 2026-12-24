import type { ColorScheme, ColorSchemeDefinition, PaperMode, SchemeAccent } from './types'

const grantedAccent: Record<PaperMode, SchemeAccent> = {
  dark: {
    primary: '#C4530F',
    primaryHover: '#B74E12',
    primaryPressed: '#A24716',
    primarySoft: '#ED773E',
    primaryText: '#ED773E',
    primaryDim: '#261611',
    primaryRgb: '196,83,15',
  },
  light: {
    primary: '#C4530F',
    primaryHover: '#B74E12',
    primaryPressed: '#A24716',
    primarySoft: '#C15109',
    primaryText: '#9C3F09',
    primaryDim: '#F4DDD3',
    primaryRgb: '196,83,15',
  },
  orange: {
    primary: '#FFFFFF',
    primaryHover: '#FFE9DD',
    primaryPressed: '#FFD9C5',
    primarySoft: '#FFFFFF',
    primaryText: '#FFFFFF',
    primaryDim: '#A9450A',
    primaryRgb: '255,255,255',
  },
}
const grantedFgOnPrimary: Record<PaperMode, string> = {
  dark: '#FFFFFF',
  light: '#FFFFFF',
  orange: '#33150A',
}

export const schemes = {
  orange: {
    accent: grantedAccent,
    fgOnPrimary: grantedFgOnPrimary,
  },
} satisfies Partial<Record<ColorScheme, ColorSchemeDefinition>>
