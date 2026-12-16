export type TypeRoleFamily = 'sans' | 'display' | 'mono'

export type TypeRoleColor = 'fg1' | 'fg2' | 'fg3'

export interface TypeRole {
  readonly family: TypeRoleFamily
  readonly size?: number
  readonly weight: 400 | 500 | 600 | 700
  readonly lineHeight?: number
  readonly letterSpacingEm?: number
  readonly uppercase?: boolean
  readonly tabularNums?: boolean
  readonly colorToken: TypeRoleColor
}

export const SECONDARY_TEXT_SIZE = 14

/**
 * The 11 semantic type roles of the orbital system (Geist Sans = sans,
 * Space Grotesk = display, Geist Mono = mono). Web maps these to .t-* classes,
 * mobile to RN TextStyles, the widget to XML attrs.
 */
export const typeRoles = {
  eyebrow: {
    family: 'sans',
    size: 12,
    weight: 500,
    letterSpacingEm: 0.08,
    uppercase: true,
    colorToken: 'fg3',
  },
  display: {
    family: 'sans',
    size: 44,
    weight: 500,
    lineHeight: 1.15,
    letterSpacingEm: -0.01,
    colorToken: 'fg1',
  },
  hero: {
    family: 'display',
    size: 60,
    weight: 700,
    lineHeight: 1.15,
    letterSpacingEm: -0.02,
    colorToken: 'fg1',
  },
  h1: {
    family: 'sans',
    size: 28,
    weight: 500,
    lineHeight: 1.3,
    letterSpacingEm: -0.01,
    colorToken: 'fg1',
  },
  h2: {
    family: 'sans',
    size: 22,
    weight: 500,
    lineHeight: 1.3,
    letterSpacingEm: -0.01,
    colorToken: 'fg1',
  },
  row: {
    family: 'sans',
    size: 17,
    weight: 400,
    lineHeight: 1.3,
    colorToken: 'fg1',
  },
  body: {
    family: 'sans',
    size: 16,
    weight: 400,
    lineHeight: 1.55,
    colorToken: 'fg1',
  },
  secondary: {
    family: 'sans',
    size: SECONDARY_TEXT_SIZE,
    weight: 400,
    lineHeight: 1.55,
    colorToken: 'fg2',
  },
  meta: {
    family: 'mono',
    size: 12,
    weight: 400,
    letterSpacingEm: 0.02,
    tabularNums: true,
    colorToken: 'fg3',
  },
  num: {
    family: 'mono',
    weight: 500,
    tabularNums: true,
    colorToken: 'fg1',
  },
  numXl: {
    family: 'display',
    size: 44,
    weight: 700,
    lineHeight: 1,
    letterSpacingEm: -0.02,
    tabularNums: true,
    colorToken: 'fg1',
  },
} as const satisfies Record<string, TypeRole>

export type TypeRoleName = keyof typeof typeRoles

/** Emphasis within a role is one weight step up and never a size change (DESIGN.md, Typography). */
export function emphasisWeight(weight: TypeRole['weight']): TypeRole['weight'] {
  return weight === 400 ? 500 : weight === 500 ? 600 : 700
}

export const RESPONSIVE_TYPE_BREAKPOINT = 640

export const responsiveTypeRoles = {
  habitTitle: {
    family: 'display',
    weight: 500,
    letterSpacingEm: -0.02,
    colorToken: 'fg1',
    compact: { size: 22, lineHeight: 1.2 },
    wide: { size: 28, lineHeight: 1.15 },
  },
  displayHeading: {
    family: 'display',
    weight: 500,
    letterSpacingEm: -0.02,
    colorToken: 'fg1',
    compact: { size: 28, lineHeight: 1.18 },
    wide: { size: 34, lineHeight: 1.15 },
  },
  allowance: {
    family: 'display',
    weight: 600,
    letterSpacingEm: -0.02,
    colorToken: 'fg1',
    tabularNums: true,
    compact: { size: 34, lineHeight: 1.05 },
    wide: { size: 44, lineHeight: 1.02 },
  },
} as const satisfies Record<string, TypeRole & {
  compact: { size: number; lineHeight: number }
  wide: { size: number; lineHeight: number }
}>

export type ResponsiveTypeRoleName = keyof typeof responsiveTypeRoles

export function resolveResponsiveTypeRole(name: ResponsiveTypeRoleName, width: number): TypeRole & {
  family: 'display'; weight: 500 | 600; size: number; lineHeight: number; letterSpacingEm: number
} {
  const { compact, wide, ...role } = responsiveTypeRoles[name]
  return { ...role, ...(width >= RESPONSIVE_TYPE_BREAKPOINT ? wide : compact) }
}
