import type { ReactNode } from 'react'
import { Text as NativeText, type TextStyle } from 'react-native'
import { typeRoles, type TypeRole, type TypeRoleColor, type TypeRoleName } from '@orbit/shared/theme'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

/** How a text holds its line. `label` is app copy: one line at its natural width, never shrunk and never cut. `prose` wraps. `user` is text that a person typed: it ends in an ellipsis after `lines` lines. */
export type TextFit = 'label' | 'prose' | 'user'

/** The colour tokens a text takes: the three foreground tones and the text colour of a bad status (a danger or an error line). */
export type TextTone = TypeRoleColor | 'statusBadText'

const FACES: Record<TypeRole['family'], Record<TypeRole['weight'], string>> = {
  sans: { 400: 'Geist_400Regular', 500: 'Geist_500Medium', 600: 'Geist_600SemiBold', 700: 'Geist_600SemiBold' },
  display: { 400: 'SpaceGrotesk_500Medium', 500: 'SpaceGrotesk_500Medium', 600: 'SpaceGrotesk_600SemiBold', 700: 'SpaceGrotesk_600SemiBold' },
  mono: { 400: 'GeistMono_400Regular', 500: 'GeistMono_500Medium', 600: 'GeistMono_500Medium', 700: 'GeistMono_500Medium' },
}
const ALIGN = { start: 'left', center: 'center', end: 'right' } as const
const FIT_STYLE: Record<TextFit, TextStyle> = { label: { flexShrink: 0 }, prose: { flexShrink: 1 }, user: { flexShrink: 1, minWidth: 0 } }

function roleStyle({ family, weight, size, lineHeight, letterSpacingEm, uppercase, tabularNums }: TypeRole): TextStyle {
  return {
    fontFamily: FACES[family][weight], fontSize: size, lineHeight: size && lineHeight ? size * lineHeight : undefined, letterSpacing: size && letterSpacingEm ? size * letterSpacingEm : undefined,
    textTransform: uppercase ? 'uppercase' : undefined, fontVariant: tabularNums ? ['tabular-nums'] : undefined,
  }
}

/** The one text element for app text. It takes a type role, a colour token and a line fit, and no style, so no caller can break the line rules. */
export function Text({ role, fit, tone, align = 'start', lines = 1, weight, slot, accessibilityLabel, children }: Readonly<{ slot?: string; weight?: TypeRole['weight']; role: TypeRoleName; fit: TextFit; tone?: TextTone; align?: keyof typeof ALIGN; lines?: 1 | 2; accessibilityLabel?: string; children: ReactNode }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const declared: TypeRole = typeRoles[role]
  const drawn: TypeRole = weight ? { ...declared, weight } : declared
  const user = fit === 'user'
  return (
    <NativeText data-fit={fit} data-slot={slot} accessibilityLabel={accessibilityLabel} numberOfLines={user ? lines : undefined} ellipsizeMode={user ? 'tail' : undefined}
      style={[roleStyle(drawn), FIT_STYLE[fit], { color: createTokensV2(currentScheme, currentTheme)[tone ?? declared.colorToken], textAlign: ALIGN[align] }]}>
      {children}
    </NativeText>
  )
}
