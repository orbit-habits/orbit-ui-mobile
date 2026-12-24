import { useMemo } from 'react'
import type { ThemeMode } from '@orbit/shared/types/profile'
import {
  createSurfaces,
  getRuntimeTheme,
  radius,
  shadows,
} from '@/lib/theme'
import { useThemeContext, type ThemeContextValue } from '@/lib/theme-provider'

export function useAppTheme(): ThemeContextValue {
  'use no memo' // WHY: React Compiler would cache the theme of the first render. https://react.dev/reference/react-compiler/directives/use-no-memo
  const themeContext = useThemeContext()

  return useMemo(() => {
    if (themeContext) return themeContext

    const { scheme, themeMode } = getRuntimeTheme()

    return {
      currentScheme: scheme,
      currentTheme: themeMode,
      savedTheme: themeMode,
      surfaces: createSurfaces(scheme, themeMode),
      radius,
      shadows,
      applyTheme: (_theme: ThemeMode) => {},
      toggleTheme: () => {},
    }
  }, [themeContext])
}
