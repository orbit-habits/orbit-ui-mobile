import { useThemeContext, type ThemeContextValue } from './theme-provider'

export type TestAppTheme = ThemeContextValue

const DARK: TestAppTheme = {
  currentScheme: 'orange',
  currentTheme: 'dark',
  savedTheme: 'dark',
  shadows: {
    sm: { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.4, shadowRadius: 3 },
    md: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 12 },
    lg: { shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.6, shadowRadius: 40 },
  },
}

export function useAppTheme(): TestAppTheme {
  return useThemeContext() ?? DARK
}
