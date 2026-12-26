/** What one step shows. A step owner returns it and the flow host draws it. */
export interface FlowStepView {
  question: string
  /** The Orbit line. Absent when no job applies, and the block closes up. */
  line?: string | null
  /** A question inside the step, such as the template question of the checklist step. */
  stepKey?: string
  options?: React.ReactNode
  /** The free path: a labelled field plus the picker for the value. */
  free?: React.ReactNode
  primary?: {
    label: string
    /** The step only goes on: the action is an arrow at the right, and its label is what a screen reader says. */
    next?: boolean
    onPress: () => void
    loading?: boolean
    /** Off while the step cannot act yet, such as an edit whose stored values did not load. The step states the reason. */
    disabled?: boolean
    hint?: string
    variant?: 'caution' | 'destructive' | 'ghost'
    /** Keeps the place of the action and shows nothing, so the block does not move when the action arrives. */
    reserved?: boolean
  }
  /** One secondary action beside the primary: a tool pill with its icon. */
  secondary?: {
    label: string
    onPress: () => void
    icon?: React.ComponentType<{ size?: number; strokeWidth?: number; color?: string }>
  }
  /** Back inside the step. When present, the host calls it instead of its own back. */
  onBack?: () => void
  /** Asks before the step drops a text that is typed and not added. The host sends its own back and each word of the sentence through it. */
  leave?: (then: () => void) => void
}
