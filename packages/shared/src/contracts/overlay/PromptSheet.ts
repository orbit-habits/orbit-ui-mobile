import { SHORT_PHONE_HEIGHT } from '../../theme/breakpoints'

/** A window shorter than this draws the Orbit of the prompt sheet at 48, so that the sheet fits with no scroll. */
export const PROMPT_SHEET_SHORT_WINDOW_HEIGHT = 624

/** True when a window of this height draws the Orbit of the prompt sheet at 48. */
export function isShortPromptWindow(windowHeight: number): boolean {
  return windowHeight < PROMPT_SHEET_SHORT_WINDOW_HEIGHT
}

/** Where Orbit sits in a prompt sheet and how large it is. */
export interface PromptOrbitPlacement {
  size: 48 | 96
  /** True when Orbit moves to the header row, beside the close control, so that extra content keeps its room. */
  inHeader: boolean
}

/** The placement from the two window facts: under 624 tall, and 700 or less tall. A sheet with extra content moves Orbit, at 48, into the header row in a window 700 or less tall. */
export function promptSheetOrbitFor(underShortWindow: boolean, atShortPhone: boolean, hasExtraContent: boolean): PromptOrbitPlacement {
  const inHeader = hasExtraContent && atShortPhone
  return { size: inHeader || underShortWindow ? 48 : 96, inHeader }
}

/** The placement of Orbit for a window height. Mobile passes the height minus the top and bottom safe area insets when the sheet has extra content. */
export function promptSheetOrbit(windowHeight: number, hasExtraContent: boolean): PromptOrbitPlacement {
  return promptSheetOrbitFor(isShortPromptWindow(windowHeight), windowHeight <= SHORT_PHONE_HEIGHT, hasExtraContent)
}

/** The media query of a window 700 or less tall. */
export const PROMPT_SHEET_SHORT_PHONE_QUERY = `(max-height: ${SHORT_PHONE_HEIGHT}px)`

/** The prompt sheet: a sheet in which Orbit offers one thing. Orbit, a title, one sentence, a filled action over a ghost action, all on one centre line. */
export interface PromptSheetProps {
  title: string
  /** One sentence. */
  sentence?: string
  primaryLabel: string
  onPrimary: () => void
  /** Shows the waiting face on the filled action and disables it. */
  primaryBusy?: boolean
  secondaryLabel?: string
  onSecondary?: () => void
  secondaryBusy?: boolean
  /** A third, quiet action under the ghost action, for the one prompt that offers two ways to act. */
  tertiaryLabel?: string
  onTertiary?: () => void
  /** Takes the slot of the sentence while it is set, announced as an alert. It never adds a block. */
  sentenceError?: string
  /** Feliz after a milestone. Parado in every other offer. */
  orbitState?: 'parado' | 'feliz'
  /** Pinned in the footer, above the actions. */
  notice?: React.ReactNode
  onClose?: () => void
  /** Receives dismissal attempts while the host blocks closing. */
  onAttemptDismiss?: () => void
  /** Extra content that a prompt already has, under the sentence. */
  children?: React.ReactNode
}
