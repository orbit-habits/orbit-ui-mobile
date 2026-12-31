import { createContext, createElement, useContext, useMemo, type ReactNode } from 'react'
import type { PaperMode } from '@orbit/shared/theme'

interface TestShadow {
  shadowColor: string
  shadowOffset: { width: number; height: number }
  shadowOpacity: number
  shadowRadius: number
}

export interface ThemeContextValue {
  currentScheme: 'orange'
  currentTheme: PaperMode
  savedTheme: 'dark' | 'light'
  shadows: { sm: TestShadow; md: TestShadow; lg: TestShadow }
}

const PaperContext = createContext<ThemeContextValue | null>(null)

export function PaperThemeProvider({ theme, paper, children }: Readonly<{ theme: ThemeContextValue; paper: PaperMode; children?: ReactNode }>) {
  const value = useMemo(() => theme.currentTheme === paper ? theme : { ...theme, currentTheme: paper }, [theme, paper])
  return createElement(PaperContext.Provider, { value }, children)
}

export function useThemeContext(): ThemeContextValue | null {
  return useContext(PaperContext)
}
