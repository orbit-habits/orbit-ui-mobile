import type { ReactNode } from 'react'
import { Text as NativeText, type TextStyle } from 'react-native'
import { APPLE_SIGN_IN_BUTTON, emphasisWeight, typeRoles, type TypeRole, type TypeRoleColor, type TypeRoleName } from '@orbit/shared/theme'
import type { ThemeMode } from '@orbit/shared/types/profile'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

/** How a text holds its line. `label` is app copy: one line at its natural width, never shrunk and never cut. `prose` wraps. `user` is text that a person typed: it ends in an ellipsis after `lines` lines. */
export type TextFit = 'label' | 'prose' | 'user'

/** The colour tokens a text takes: the three foreground tones and the text colour of a bad status (a danger or an error line). */
export type TextTone = TypeRoleColor | 'statusBadText'

/** The colour tokens of a control label: a `TextTone`, the `on` tones that are the ink on a filled pill, and `appleInk`, the Sign in with Apple ink for the theme. */
export type ControlTextTone = TextTone | 'fgOnPrimary' | 'bg' | 'fgOnBad' | 'fgOnOverdue' | 'appleInk'

const FACES: Record<TypeRole['family'], Record<TypeRole['weight'], string>> = {
  sans: { 400: 'Geist_400Regular', 500: 'Geist_500Medium', 600: 'Geist_600SemiBold', 700: 'Geist_600SemiBold' },
  display: { 400: 'SpaceGrotesk_500Medium', 500: 'SpaceGrotesk_500Medium', 600: 'SpaceGrotesk_600SemiBold', 700: 'SpaceGrotesk_600SemiBold' },
  mono: { 400: 'GeistMono_400Regular', 500: 'GeistMono_500Medium', 600: 'GeistMono_500Medium', 700: 'GeistMono_500Medium' },
}
const ALIGN = { start: 'left', center: 'center', end: 'right' } as const
const FIT_STYLE: Record<TextFit, TextStyle> = { label: { flexShrink: 0 }, prose: { flexShrink: 1 }, user: { flexShrink: 1, minWidth: 0 } }

function roleStyle({ family, weight, size, lineHeight, letterSpacingEm, uppercase, tabularNums }: TypeRole, emphasis: boolean): TextStyle {
  return {
    fontFamily: FACES[family][emphasis ? emphasisWeight(weight) : weight], fontSize: size, lineHeight: size && lineHeight ? size * lineHeight : undefined, letterSpacing: size && letterSpacingEm ? size * letterSpacingEm : undefined,
    textTransform: uppercase ? 'uppercase' : undefined, fontVariant: tabularNums ? ['tabular-nums'] : undefined,
  }
}

interface TextProps { slot?: string; weight?: TypeRole['weight']; role: TypeRoleName; fit: TextFit; tone?: TextTone; align?: keyof typeof ALIGN; lines?: 1 | 2; emphasis?: boolean; accessibilityLabel?: string; children: ReactNode }

/** `Text` for a control that renders without the app theme, such as the error screen button: it takes its own tokens. */
export function ThemedText({ tokens, themeMode, role, fit, tone, align = 'start', lines = 1, weight, emphasis = false, slot, accessibilityLabel, children }: Readonly<Omit<TextProps, 'tone'> & { tone?: ControlTextTone; tokens: AppTokensV2; themeMode: ThemeMode }>) {
  const declared: TypeRole = typeRoles[role]
  const drawn: TypeRole = weight ? { ...declared, weight } : declared
  const user = fit === 'user'
  const name = tone ?? declared.colorToken
  return (
    <NativeText data-fit={fit} data-slot={slot} accessibilityLabel={accessibilityLabel} numberOfLines={user ? lines : undefined} ellipsizeMode={user ? 'tail' : undefined}
      style={[roleStyle(drawn, emphasis), FIT_STYLE[fit], { color: name === 'appleInk' ? APPLE_SIGN_IN_BUTTON.colors[themeMode].ink : tokens[name], textAlign: ALIGN[align] }]}>
      {children}
    </NativeText>
  )
}

/** The one text element for app text. It takes a type role, a colour token and a line fit, and no style, so no caller can break the line rules. */
export function Text(props: Readonly<TextProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  return <ThemedText {...props} tokens={createTokensV2(currentScheme, currentTheme)} themeMode={currentTheme} />
}
