import { SPACING } from '@orbit/shared/theme'
import { createContext, useContext } from 'react'

/** The air below the last part of a page. Nothing floats over a page. */
export const SHELL_SCROLLER_CLEARANCE = SPACING.s32
export const ShellScrollerClearanceContext = createContext(0)

export function useShellScrollerClearance() {
  return useContext(ShellScrollerClearanceContext)
}

