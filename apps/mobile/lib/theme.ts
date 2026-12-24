import {
  DESK_RADIUS,
  motionEasings,
  neutralColors,
  elevatedControlHoverFill,
  schemes,
  selectionAlpha,
  statusConstants,
  resolveResponsiveTypeRole,
  type ResponsiveTypeRoleName,
  type ColorScheme,
  type PaperMode,
} from '@orbit/shared/theme'
import type { ThemeMode } from '@orbit/shared/types/profile'
import type { TextStyle } from 'react-native'

export function responsiveTypeStyle(name: ResponsiveTypeRoleName, width: number): TextStyle {
  const role = resolveResponsiveTypeRole(name, width)
  return {
    fontFamily: DISPLAY,
    fontSize: role.size,
    lineHeight: role.size * role.lineHeight,
    letterSpacing: role.size * role.letterSpacingEm,
    ...(role.tabularNums ? { fontVariant: ['tabular-nums'] as TextStyle['fontVariant'] } : {}),
  }
}

const DISPLAY = 'SpaceGrotesk_600SemiBold'

/** The texts of the redesign. A color comes from the paper, never from here. */
export const kitType = {
  sentence: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 27, lineHeight: 44, letterSpacing: -0.945 },
  sentenceSmall: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 23, lineHeight: 40, letterSpacing: -0.805 },
  sentenceLong: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 20, lineHeight: 37, letterSpacing: -0.7 },
  lead: { fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 23 },
  note: { fontFamily: 'Geist_400Regular', fontSize: 13, lineHeight: 19 },
  row: { fontFamily: 'Geist_500Medium', fontSize: 16, lineHeight: 21, letterSpacing: -0.16 },
  value: { fontFamily: 'Geist_400Regular', fontSize: 15, lineHeight: 21 },
  answer: { fontFamily: 'Geist_500Medium', fontSize: 17, lineHeight: 24 },
  pill: { fontFamily: 'Geist_500Medium', fontSize: 16, lineHeight: 22 },
  pillLarge: { fontFamily: DISPLAY, fontSize: 20, lineHeight: 24, letterSpacing: -0.6 },
  tile: { fontFamily: 'Geist_500Medium', fontSize: 13, lineHeight: 16, textAlign: 'center' },
  section: { fontFamily: DISPLAY, fontSize: 17, lineHeight: 22, letterSpacing: -0.34 },
  view: { fontFamily: DISPLAY, fontSize: 22, lineHeight: 28, letterSpacing: -0.77 },
  pickTitle: { fontFamily: 'Geist_600SemiBold', fontSize: 15, lineHeight: 21 },
  sheetTitle: { fontFamily: DISPLAY, fontSize: 22, lineHeight: 26, letterSpacing: -0.77 },
  bandTitle: { fontFamily: DISPLAY, fontSize: 23, lineHeight: 27, letterSpacing: -0.8 },
  front: { fontFamily: DISPLAY, fontSize: 24, lineHeight: 27, letterSpacing: -0.84 },
  fact: { fontFamily: DISPLAY, fontSize: 24, lineHeight: 28, letterSpacing: -0.96 },
  number: { fontFamily: DISPLAY, fontSize: 46, lineHeight: 52, letterSpacing: -2.3 },
  huge: { fontFamily: DISPLAY, fontSize: 104, lineHeight: 104, letterSpacing: -7.28 },
  ringNumber: { fontFamily: DISPLAY, fontSize: 96, lineHeight: 100, letterSpacing: -6 },
  dayNumber: { fontFamily: DISPLAY, fontSize: 19, lineHeight: 21, letterSpacing: -0.34 },
  frontPart: { fontFamily: DISPLAY, fontSize: 21, lineHeight: 24, letterSpacing: -0.84 },
  emoji: { fontSize: 19, lineHeight: 24 },
  frontEmoji: { fontSize: 36, lineHeight: 44 },
  objectEmoji: { fontSize: 56, lineHeight: 72 },
} as const satisfies Record<string, TextStyle>

/** A large title: its size comes from `fitTitle`. */
export function titleStyle(size: number): TextStyle {
  return { fontFamily: DISPLAY, fontSize: size, lineHeight: Math.round(size * 1.12), letterSpacing: -0.045 * size }
}

/** The letters of the app grow to this scale and no more, so that no word of a control is cut. */
export const KIT_FONT_SCALE = 1.3

/** The orange paper has the brand marks of the dark theme. */
export function brandThemeOf(paper: PaperMode): ThemeMode {
  return paper === 'light' ? 'light' : 'dark'
}

type ThemeRuntime = {
  scheme: ColorScheme
  themeMode: ThemeMode
}

export interface AppRadius {
  sm: number
  md: number
  lg: number
  xl: number
  '2xl': number
  sheet: number
  full: number
}

export interface ShadowValue extends Record<string, unknown> {
  shadowColor: string
  shadowOffset: { width: number; height: number }
  shadowOpacity: number
  shadowRadius: number
}

export interface AppShadows {
  sm: ShadowValue
  md: ShadowValue
  lg: ShadowValue
  cardParent: ShadowValue
  cardParentHover: ShadowValue
  cardChild: ShadowValue
}

export interface AppSurfaceLayer {
  backgroundColor: string
  borderColor: string
  shadow: ShadowValue
  elevation: number
}

export interface AppSurfaces {
  screen: {
    backgroundColor: string
  }
  elevated: AppSurfaceLayer
  overlay: AppSurfaceLayer
  sheet: AppSurfaceLayer
}

let runtimeTheme: ThemeRuntime = {
  scheme: 'orange',
  themeMode: 'dark',
}

export function setRuntimeTheme(next: Partial<ThemeRuntime>) {
  runtimeTheme = {
    scheme: 'orange',
    themeMode: next.themeMode ?? runtimeTheme.themeMode,
  }
}

export function getRuntimeTheme() {
  return runtimeTheme
}

export const radius: AppRadius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  '2xl': 20,
  sheet: DESK_RADIUS,
  full: 9999,
} as const

/** Raw bezier control points for use with Easing.bezier(...) */
export const easings = {
  out: motionEasings.enter,
  smooth: motionEasings.standard,
}

export interface AppTokensV2 {
  bg: string
  /** Card fill — dark translucency ladder step 0.04; opaque white on light. */
  bgCard: string
  /** Field fill (dark ladder step 0.05; scheme-tinted sunk on light). */
  bgField: string
  /** Emoji-well fill (dark ladder step 0.06; scheme-tinted sunk on light). */
  bgWell: string
  bgElev: string
  bgElev2: string
  bgHover: string
  bgHoverOpaque: string
  bgRowAction: string
  bgElevHover: string
  /** Solid sheet/dialog panel — elev alpha pre-blended over the canvas. */
  bgSheet: string
  bgSunk: string
  hairline: string
  borderControl: string
  hairlineGhost: string
  hairlineStrong: string
  scrim: string
  /** The first line of a large title. On the orange paper it is the dark ink. */
  title: string
  fg1: string
  fg2: string
  fg3: string
  fg4: string
  trackEmpty: string
  fgOnPrimary: string
  primary: string
  primaryHover: string
  primaryPressed: string
  /** "r, g, b" channels of `primary` for alpha tints (never hardcode accent channels). */
  primaryRgb: string
  /** Soft accent foreground resolved for the active canvas. */
  primarySoft: string
  /** Accent foreground resolved for raised surfaces. */
  primaryText: string
  primaryDim: string
  statusDone: string
  statusEmpty: string
  statusFrozen: string
  statusOverdue: string
  statusBad: string
  /** AA text variant of `statusOverdue` — use for status-colored text. */
  statusOverdueText: string
  /** AA text variant of `statusBad` — use for status-colored text. */
  statusBadText: string
  /** Foreground for text/icons painted on a `statusBad` fill (ink dark, white light). */
  fgOnBad: string
  /** Foreground for text/icons painted on a `statusOverdue` (amber) fill: fixed canvas ink both modes (white fails AA on amber). */
  fgOnOverdue: string
  selectionBg: string
}

export interface AppShadowV2 extends Record<string, unknown> {
  shadowColor: string
  shadowOffset: { width: number; height: number }
  shadowOpacity: number
  shadowRadius: number
  elevation: number
}

export interface AppShadowsV2 {
  shadow1: AppShadowV2
  shadow2: AppShadowV2
  shadow3: AppShadowV2
}

export function createTokensV2(
  _colorScheme: ColorScheme = runtimeTheme.scheme,
  themeMode: PaperMode = runtimeTheme.themeMode,
): AppTokensV2 {
  const accent = schemes.orange.accent[themeMode]
  const fgOnPrimary = schemes.orange.fgOnPrimary[themeMode]
  const neutral = neutralColors[themeMode]
  const status = statusConstants[themeMode]
  return {
    bg: neutral.bg,
    bgCard: neutral.bgCard,
    bgField: neutral.bgField,
    bgWell: neutral.bgWell,
    bgElev: neutral.bgElev,
    bgElev2: neutral.bgElev2,
    bgHover: neutral.bgHover,
    bgHoverOpaque: neutral.bgHoverOpaque,
    bgRowAction: neutral.bgRowAction,
    bgElevHover: elevatedControlHoverFill(themeMode),
    bgSheet: neutral.bgElev,
    bgSunk: neutral.bgSunk,
    hairline: neutral.hairline,
    borderControl: neutral.borderControl,
    hairlineGhost: neutral.hairlineGhost,
    hairlineStrong: neutral.hairlineStrong,
    scrim: neutral.scrim,
    title: neutral.title,
    fg1: neutral.fg1,
    fg2: neutral.fg2,
    fg3: neutral.fg3,
    fg4: neutral.fg4,
    trackEmpty: neutral.trackEmpty,
    fgOnPrimary,
    primary: accent.primary,
    primaryHover: accent.primaryHover,
    primaryPressed: accent.primaryPressed,
    primaryRgb: accent.primaryRgb,
    primarySoft: accent.primarySoft,
    primaryText: accent.primaryText,
    primaryDim: accent.primaryDim,
    statusDone: neutral.fg1,
    statusEmpty: neutral.trackEmpty,
    statusFrozen: neutral.fg2,
    statusOverdue: status.overdue,
    statusBad: status.bad,
    statusOverdueText: status.overdueText,
    statusBadText: status.badText,
    fgOnBad: status.fgOnBad,
    fgOnOverdue: status.fgOnOverdue,
    selectionBg: `rgba(${accent.primaryRgb},${selectionAlpha[themeMode]})`,
  }
}

export const tokens = new Proxy({} as AppTokensV2, {
  get: (_target, prop) => createTokensV2()[prop as keyof AppTokensV2],
})

/** rgba() tint of the scheme primary at the given alpha (handoff tint ladder). */
export function tintFromPrimary(appTokens: AppTokensV2, alpha: number): string {
  return `rgba(${appTokens.primaryRgb},${alpha})`
}

export const shadowsV2: AppShadowsV2 = {
  shadow1: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 1,
  },
  shadow2: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 4,
  },
  shadow3: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.45,
    shadowRadius: 40,
    elevation: 12,
  },
}

export const shadows: AppShadows = {
  sm: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  md: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
  },
  lg: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.45,
    shadowRadius: 40,
  },
  cardParent: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
  },
  cardParentHover: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
  },
  cardChild: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
  },
}

export function createSurfaces(
  colorScheme: ColorScheme = runtimeTheme.scheme,
  themeMode: PaperMode = runtimeTheme.themeMode,
): AppSurfaces {
  const appTokens = createTokensV2(colorScheme, themeMode)
  const isLight = themeMode === 'light'

  if (isLight) {
    return {
      screen: { backgroundColor: appTokens.bg },
      elevated: {
        backgroundColor: appTokens.bgElev,
        borderColor: appTokens.hairline,
        shadow: shadows.sm,
        elevation: 1,
      },
      overlay: {
        backgroundColor: appTokens.bgElev,
        borderColor: appTokens.hairlineStrong,
        shadow: shadows.md,
        elevation: 4,
      },
      sheet: {
        backgroundColor: appTokens.bgSheet,
        borderColor: appTokens.hairline,
        shadow: shadows.lg,
        elevation: 8,
      },
    }
  }

  return {
    screen: { backgroundColor: appTokens.bg },
    elevated: {
      backgroundColor: appTokens.bgElev,
      borderColor: appTokens.hairline,
      shadow: shadows.sm,
      elevation: 0,
    },
    overlay: {
      backgroundColor: appTokens.bgElev,
      borderColor: appTokens.hairlineStrong,
      shadow: shadows.md,
      elevation: 4,
    },
    sheet: {
      backgroundColor: appTokens.bgSheet,
      borderColor: appTokens.hairline,
      shadow: shadows.lg,
      elevation: 8,
    },
  }
}
