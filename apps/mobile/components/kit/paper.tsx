import { useMemo, type ReactNode } from 'react'
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'
import type { PaperProps } from '@orbit/shared/contracts/kit'
import { resolvePaper, type PaperTone } from '@orbit/shared/theme'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { PaperThemeProvider } from '@/lib/theme-provider'
import { useAppTheme } from '@/lib/use-app-theme'

/** The colors of the paper that this part stands on. */
export function usePaperTokens(): AppTokensV2 {
  const { currentScheme, currentTheme } = useAppTheme()
  return createTokensV2(currentScheme, currentTheme)
}

/** The colors inside a sheet, for a screen that draws the content of the sheet itself: a sheet stands on the opposite paper. */
export function useSheetTokens(): AppTokensV2 {
  const { currentScheme, currentTheme, savedTheme } = useAppTheme()
  const paper = resolvePaper('flip', savedTheme, currentTheme)
  return useMemo(() => createTokensV2(currentScheme, paper), [currentScheme, paper])
}

/** Changes the colors of its children and draws nothing. */
export function PaperScope({ tone, children }: Readonly<{ tone: PaperTone; children: ReactNode }>) {
  const theme = useAppTheme()
  return <PaperThemeProvider theme={theme} paper={resolvePaper(tone, theme.savedTheme, theme.currentTheme)}>{children}</PaperThemeProvider>
}

function Sheet({ children, style, ...props }: Readonly<ViewProps>) {
  return <View {...props} style={[{ backgroundColor: usePaperTokens().bg }, style]}>{children}</View>
}

/** Changes the paper of a part. The colors of each part inside follow it. */
export function Paper({ tone, children, ...props }: Readonly<PaperProps & Omit<ViewProps, 'children' | 'style'> & { style?: StyleProp<ViewStyle> }>) {
  return <PaperScope tone={tone}><Sheet {...props}>{children}</Sheet></PaperScope>
}
