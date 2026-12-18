/** A window shorter than this draws the Orbit of the prompt sheet at 48, so that the sheet fits with no scroll. */
export const PROMPT_SHEET_SHORT_WINDOW_HEIGHT = 600

/** True when a window of this height draws the Orbit of the prompt sheet at 48. */
export function isShortPromptWindow(windowHeight: number): boolean {
  return windowHeight < PROMPT_SHEET_SHORT_WINDOW_HEIGHT
}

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
