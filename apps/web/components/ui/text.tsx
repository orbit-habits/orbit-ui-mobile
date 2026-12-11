import type { ComponentProps, CSSProperties, ReactNode } from 'react'
import { emphasisWeight, typeRoles, type TypeRole, type TypeRoleColor, type TypeRoleName } from '@orbit/shared/theme'

/** How a text holds its line. `label` is app copy: one line at its natural width, never shrunk and never cut. It wraps between words only when large root text leaves no room. `prose` wraps. `user` is text that a person typed: it ends in an ellipsis after `lines` lines. */
export type TextFit = 'label' | 'prose' | 'user'

/** The colour tokens a text takes: the three foreground tones, the text colour of a bad status (a danger or an error line), and `inherit`, which takes the colour of the control that holds the text, such as a pill whose fill sets its ink. */
export type TextTone = TypeRoleColor | 'statusBadText' | 'inherit'

const FAMILY: Record<TypeRole['family'], string> = { sans: 'var(--font-sans)', display: 'var(--font-display)', mono: 'var(--font-mono)' }
const TONE: Record<TextTone, string> = { fg1: 'var(--fg-1)', fg2: 'var(--fg-2)', fg3: 'var(--fg-3)', statusBadText: 'var(--status-bad-text)', inherit: 'inherit' }
const FIT_CLASS = { label: 'block max-w-full shrink-0', prose: 'block min-w-0 max-w-full', user: { 1: 'block min-w-0 max-w-full truncate', 2: 'min-w-0 max-w-full line-clamp-2 break-words' } } as const

/** The type sizes of the `--fs-*` scale in `DESIGN.md` that a text takes in place of the size of its role. */
export type TextSize = 'xs' | 'sm' | 'base' | 'md' | 'xl' | '2xl'

/** `readable` is the line height of 1.4 that `DESIGN.md` sets for a text that wraps. */
export type TextLeading = 'readable'

const SIZE: Record<TextSize, string> = { xs: '0.75rem', sm: '0.875rem', base: '1rem', md: '1.0625rem', xl: '1.375rem', '2xl': '1.75rem' }
const READABLE_LEADING = 1.4

interface Typography { role?: TypeRoleName; size?: TextSize; weight?: TypeRole['weight']; leading?: TextLeading; emphasis?: boolean }

function typeStyle({ role, size, weight, leading, emphasis }: Typography): CSSProperties {
  const declared: TypeRole | undefined = role ? typeRoles[role] : undefined
  const drawnWeight = weight ?? declared?.weight
  return {
    fontFamily: declared ? FAMILY[declared.family] : undefined, fontWeight: emphasis && drawnWeight ? emphasisWeight(drawnWeight) : drawnWeight,
    fontSize: size ? SIZE[size] : declared?.size ? `${declared.size / 16}rem` : undefined, lineHeight: leading ? READABLE_LEADING : declared?.lineHeight,
    letterSpacing: declared?.letterSpacingEm ? `${declared.letterSpacingEm}em` : undefined,
    textTransform: declared?.uppercase ? 'uppercase' : undefined, fontVariantNumeric: declared?.tabularNums ? 'tabular-nums' : undefined,
  }
}

type TextHostProps = Omit<ComponentProps<'span'>, 'style' | 'className' | 'children' | 'role' | 'color'>

/** The one text element for app text. It takes a type role, a size, a weight, an emphasis, a leading, a colour token and a line fit, and no style or class, so no caller can break the line rules. `fill` takes the full width of the line. `inset` keeps 4px of room at each side. */
export function Text({ role, size, weight, leading, emphasis, fit, tone, align, lines = 1, fill = false, inset = false, legacyClassName = '', legacyStyle, children, ...host }: Readonly<TextHostProps & Typography & { fit: TextFit; tone?: TextTone; align?: 'start' | 'center' | 'end'; lines?: 1 | 2; fill?: boolean; inset?: boolean; legacyClassName?: string; legacyStyle?: CSSProperties; children: ReactNode }>) {
  const name = tone ?? (role ? typeRoles[role].colorToken : undefined)
  const shape = fit === 'user' ? FIT_CLASS.user[lines] : FIT_CLASS[fit]
  return (
    <span {...host} data-fit={fit} className={`${shape} ${fill ? 'w-full' : ''} ${inset ? 'px-1' : ''} ${legacyClassName}`}
      style={{ ...typeStyle({ role, size, weight, leading, emphasis }), color: name ? TONE[name] : undefined, textAlign: align ?? (role ? 'start' : undefined), ...legacyStyle }}>
      {children}
    </span>
  )
}
