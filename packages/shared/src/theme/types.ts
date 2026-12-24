export type { ColorScheme } from '../types/profile'

export type SchemeMode = 'dark' | 'light'

/** The three papers of the app: the two themes, and the orange one of a moment. */
export type PaperMode = SchemeMode | 'orange'

export interface SchemeAccent {
  primary: string
  primaryHover: string
  primaryPressed: string
  primarySoft: string
  primaryText: string
  primaryDim: string
  primaryRgb: string
}

export interface ColorSchemeDefinition {
  accent: Record<PaperMode, SchemeAccent>
  fgOnPrimary: Record<PaperMode, string>
}
