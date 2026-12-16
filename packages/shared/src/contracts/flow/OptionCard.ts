/** A quick option: one answer in the person's words, at most four words, on one line at 320. Selection takes the current-position ring in `--primary`; the `--fg-1` ring belongs to focus. */
export interface OptionCardProps {
  label: string
  selected?: boolean
  disabled?: boolean
  /** Text beside a disabled option that says why. A disabled option without a reason is not allowed. */
  disabledReason?: string
  /** The option waits for its own request: it keeps its label and its size, takes the skeleton face, and takes no press. */
  loading?: boolean
  /** Takes the whole row of the option grid: an answer that is one long token, such as a time zone name. */
  wide?: boolean
  /** The label is not app copy: a name that a person typed, a model-written option, or a time zone. It renders through `Text fit="user"` and ends in a tail ellipsis after two lines, or after one line when `wide` is set. */
  personal?: boolean
  /** Answers and, on a single-choice step, advances in one press. */
  onSelect: () => void
  /** Reports pointer or keyboard focus on the option, so Orbit can look at it. */
  onHighlight?: (highlighted: boolean) => void
  /** A decorative 20px icon before the label, 10 apart. It is hidden from assistive technology, so the accessible name stays `label`. */
  leading?: React.ReactNode
  /** The option is Orbit's guess, not yet the person's answer: the card draws the dashed proposed outline inside its own edge, keeps its size, and announces the label. */
  proposed?: { label: string }
}
