import type { ChecklistItem } from '../../types/habit'

export interface ChecklistStepProps {
  items: ChecklistItem[]
  onItemsChange: (items: ChecklistItem[]) => void
  proposedItemCount?: number
  pendingItemText?: string
  onPendingItemChange?: (text: string) => void
  /** Leaves the step: the host returns to the summary or the list of optional questions. */
  onContinue: () => void
}

export type ChecklistQuestion = 'items' | 'templates' | 'save'
