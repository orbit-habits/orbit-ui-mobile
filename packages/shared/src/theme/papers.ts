import type { PaperMode, SchemeMode } from './types'

/**
 * `page` is the theme of the person, `flip` is its opposite and carries each choice, and `moment` is the orange
 * paper of a celebration, a first step or a change that waits for a yes.
 */
export type PaperTone = 'page' | 'flip' | 'moment'

/** The colors of a paper. On the orange paper a choice is on the light one. */
export function resolvePaper(tone: PaperTone, theme: SchemeMode, over: PaperMode = theme): PaperMode {
  if (tone === 'moment') return 'orange'
  if (tone === 'page') return theme
  return over === 'orange' || over === 'dark' ? 'light' : 'dark'
}

/** The side margin of a screen. A phone as small as 360 by 640 gets the small one. */
export const SCREEN_MARGIN = { small: 22, phone: 26, wide: 40 } as const

export const SMALL_SCREEN = { width: 375, height: 700 } as const

export function isSmallScreen(width: number, height: number): boolean {
  return width < SMALL_SCREEN.width || height < SMALL_SCREEN.height
}

/** The corner of a desk and of a sheet. */
export const DESK_RADIUS = 30
