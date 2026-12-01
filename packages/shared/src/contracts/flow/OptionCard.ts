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
  /** The label is not app copy: a name that a person typed, such as a tag, or a system name, such as a time zone. It ends in an ellipsis after two lines, or after one line in a wide option. Every other label is app copy and holds one whole line. */
  personal?: boolean
  /** Answers and, on a single-choice step, advances in one press. */
  onSelect: () => void
  /** Reports pointer or keyboard focus on the option, so Orbit can look at it. */
  onHighlight?: (highlighted: boolean) => void
  /** The option is Orbit's guess, not yet the person's answer: the card draws the dashed proposed outline inside its own edge, keeps its size, and announces the label. */
  proposed?: { label: string }
}
