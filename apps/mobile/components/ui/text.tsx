import { useState, type ReactNode } from 'react'
import Animated, { type AnimatedStyle } from 'react-native-reanimated'
import { Text as NativeText, type StyleProp, type TextProps as NativeTextProps, type TextStyle } from 'react-native'
import { APPLE_SIGN_IN_BUTTON, emphasisWeight, typeRoles, type TypeRole, type TypeRoleColor, type TypeRoleName } from '@orbit/shared/theme'
import type { ThemeMode } from '@orbit/shared/types/profile'
import { brandThemeOf, createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

/** How a text holds its line. `label` is app copy: one line at its natural width, never shrunk and never cut. `prose` wraps. `user` is text that a person typed: it ends in an ellipsis after `lines` lines. */
export type TextFit = 'label' | 'prose' | 'user'

/** The colour tokens a text takes: the three foreground tones and the text colour of a bad status (a danger or an error line). */
export type TextTone = TypeRoleColor | 'statusBadText'

/** The colour tokens of a control label: a `TextTone`, the ink on the orange pill, the word of a careful action, and `appleInk`, the Sign in with Apple ink for the theme. */
export type ControlTextTone = TextTone | 'fgOnPrimary' | 'bg' | 'statusOverdueText' | 'appleInk'

const AnimatedNativeText = Animated.createAnimatedComponent(NativeText)

const FACES: Record<TypeRole['family'], Record<TypeRole['weight'], string>> = {
  sans: { 400: 'Geist_400Regular', 500: 'Geist_500Medium', 600: 'Geist_600SemiBold', 700: 'Geist_600SemiBold' },
  display: { 400: 'SpaceGrotesk_500Medium', 500: 'SpaceGrotesk_500Medium', 600: 'SpaceGrotesk_600SemiBold', 700: 'SpaceGrotesk_600SemiBold' },
  mono: { 400: 'GeistMono_500Medium', 500: 'GeistMono_500Medium', 600: 'GeistMono_500Medium', 700: 'GeistMono_500Medium' },
}
/** The type sizes of the `--fs-*` scale in `DESIGN.md` that a text takes in place of the size of its role. */
export type TextSize = 'xs' | 'note' | 'sm' | 'value' | 'base' | 'md' | 'xl' | '2xl'

/** `readable` is the line height of 1.4 that `DESIGN.md` sets for a text that wraps. */
export type TextLeading = 'readable'

const SIZE: Record<TextSize, number> = { xs: 12, note: 13, sm: 14, value: 15, base: 16, md: 17, xl: 22, '2xl': 28 }
const READABLE_LEADING = 1.4
const ALIGN = { start: 'left', center: 'center', end: 'right' } as const
const FIT_STYLE: Record<TextFit, TextStyle> = { label: { flexShrink: 0 }, prose: { flexShrink: 1 }, user: { flexShrink: 1, minWidth: 0 } }

interface Typography { role?: TypeRoleName; size?: TextSize; weight?: TypeRole['weight']; leading?: TextLeading; emphasis?: boolean }

export function typeStyle({ role, size, weight, leading, emphasis }: Typography): TextStyle {
  const declared: TypeRole | undefined = role ? typeRoles[role] : undefined
  if (!declared && !size && !weight && !leading && !emphasis) return {}
  const family = declared?.family ?? 'sans'
  const drawnSize = size ? SIZE[size] : declared?.size
  const drawnLeading = leading ? READABLE_LEADING : declared?.lineHeight
  const drawnWeight = weight ?? declared?.weight ?? 400
  return {
    fontFamily: FACES[family][emphasis ? emphasisWeight(drawnWeight) : drawnWeight], fontSize: drawnSize, lineHeight: drawnSize && drawnLeading ? drawnSize * drawnLeading : undefined,
    letterSpacing: drawnSize && declared?.letterSpacingEm ? drawnSize * declared.letterSpacingEm : undefined,
    fontVariant: declared?.tabularNums ? ['tabular-nums'] : undefined,
  }
}

/** What a text reports after it lays out: how many lines it takes and the height of its first line. */
export interface TextLines { count: number; firstLineHeight: number }

type TextHostProps = Omit<NativeTextProps, 'style' | 'children' | 'numberOfLines' | 'ellipsizeMode' | 'role'>
type TextProps = Readonly<TextHostProps & Typography & { slot?: string; fit: TextFit; onLines?: (lines: TextLines) => void; tone?: TextTone; align?: keyof typeof ALIGN; lines?: 1 | 2; underline?: boolean; struck?: boolean; legacyStyle?: StyleProp<TextStyle>; pressTint?: AnimatedStyle<TextStyle>; children: ReactNode }>

function useLineReport(user: boolean, onLines: ((lines: TextLines) => void) | undefined, onTextLayout: NativeTextProps['onTextLayout']) {
  const [taken, setTaken] = useState(1)
  const report: NativeTextProps['onTextLayout'] = user && !onTextLayout && !onLines ? undefined : (event) => {
    const measured = event.nativeEvent.lines
    if (!user) setTaken(measured.length)
    if (measured[0]) onLines?.({ count: measured.length, firstLineHeight: measured[0].height })
    onTextLayout?.(event)
  }
  return { taken, report }
}

/** `Text` for a control that renders without the app theme, such as the error screen button: it takes its own tokens. */
export function ThemedText({ tokens, themeMode, role, size, weight, leading, emphasis, fit, tone, align, lines = 1, underline = false, struck = false, slot, legacyStyle, pressTint, onLines, onTextLayout, children, ...host }: Readonly<Omit<TextProps, 'tone'> & { tone?: ControlTextTone; tokens: AppTokensV2; themeMode: ThemeMode }>) {
  const name = tone ?? (role ? typeRoles[role].colorToken : undefined)
  const user = fit === 'user'
  const color = name === 'appleInk' ? APPLE_SIGN_IN_BUTTON.colors[themeMode].ink : name ? tokens[name] : undefined
  const { taken, report } = useLineReport(user, onLines, onTextLayout)
  const drawn = typeStyle({ role, size, weight, leading, emphasis })
  const readable = !user && taken >= 2 ? { lineHeight: Math.max(drawn.lineHeight ?? 0, (drawn.fontSize ?? 14) * READABLE_LEADING) } : null
  const Host = (pressTint ? AnimatedNativeText : NativeText) as typeof AnimatedNativeText
  return (
    <Host {...host} {...(slot ? { 'data-slot': slot } : null)} data-fit={fit} numberOfLines={user ? lines : undefined} ellipsizeMode={user ? 'tail' : undefined}
      onTextLayout={report}
      style={[drawn, readable, FIT_STYLE[fit], color ? { color } : null, align || role ? { textAlign: ALIGN[align ?? 'start'] } : null, underline ? { textDecorationLine: 'underline' } : struck ? { textDecorationLine: 'line-through' } : null, legacyStyle, pressTint]}>
      {children}
    </Host>
  )
}

/** The one text element for app text. It takes a type role, a size, a weight, an emphasis, a leading, a colour token and a line fit, and no style, so no caller can break the line rules. */
export function Text(props: TextProps) {
  const { currentScheme, currentTheme } = useAppTheme()
  return <ThemedText {...props} tokens={createTokensV2(currentScheme, currentTheme)} themeMode={brandThemeOf(currentTheme)} />
}
