/** The prompt moment: one screen in which Orbit offers one thing. Orbit, a title, one sentence, a filled action over a ghost action. */
export interface PromptMomentProps {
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
  /** Pinned in the footer, above the actions. */
  notice?: React.ReactNode
  onClose?: () => void
  /** Receives dismissal attempts while the host blocks closing. */
  onAttemptDismiss?: () => void
  /** Extra content that a prompt already has, under the sentence. */
  children?: React.ReactNode
}
