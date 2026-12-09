import type { CSSProperties, ReactNode } from 'react'
import { typeRoles, type TypeRole, type TypeRoleColor, type TypeRoleName } from '@orbit/shared/theme'

/** How a text holds its line. `label` is app copy: one line at its natural width, never shrunk and never cut. It wraps between words only when large root text leaves no room. `prose` wraps. `user` is text that a person typed: it ends in an ellipsis after `lines` lines. */
export type TextFit = 'label' | 'prose' | 'user'

/** The colour tokens a text takes: the three foreground tones and the text colour of a bad status (a danger or an error line). */
export type TextTone = TypeRoleColor | 'statusBadText'

const FAMILY: Record<TypeRole['family'], string> = { sans: 'var(--font-sans)', display: 'var(--font-display)', mono: 'var(--font-mono)' }
const TONE: Record<TextTone, string> = { fg1: 'var(--fg-1)', fg2: 'var(--fg-2)', fg3: 'var(--fg-3)', statusBadText: 'var(--status-bad-text)' }
const FIT_CLASS = { label: 'block max-w-full shrink-0', prose: 'block min-w-0', user: { 1: 'block min-w-0 truncate', 2: 'min-w-0 line-clamp-2 break-words' } } as const

function roleStyle({ family, weight, size, lineHeight, letterSpacingEm, uppercase, tabularNums }: TypeRole): CSSProperties {
  return {
    fontFamily: FAMILY[family], fontWeight: weight, fontSize: size ? `${size / 16}rem` : undefined, lineHeight, letterSpacing: letterSpacingEm ? `${letterSpacingEm}em` : undefined,
    textTransform: uppercase ? 'uppercase' : undefined, fontVariantNumeric: tabularNums ? 'tabular-nums' : undefined,
  }
}

/** The one text element for app text. It takes a type role, a colour token and a line fit, and no style or class, so no caller can break the line rules. */
export function Text({ role, fit, tone, align = 'start', lines = 1, weight, children }: Readonly<{ weight?: TypeRole['weight']; role: TypeRoleName; fit: TextFit; tone?: TextTone; align?: 'start' | 'center' | 'end'; lines?: 1 | 2; children: ReactNode }>) {
  const declared: TypeRole = typeRoles[role]
  return (
    <span data-fit={fit} className={fit === 'user' ? FIT_CLASS.user[lines] : FIT_CLASS[fit]}
      style={{ ...roleStyle(weight ? { ...declared, weight } : declared), color: TONE[tone ?? declared.colorToken], textAlign: align }}>
      {children}
    </span>
  )
}
