import type { NormalizedHabit } from '../types/habit'

export function getHabitChecklistProgress({ checklistItems }: Pick<NormalizedHabit, 'checklistItems'>): { done: number; total: number } | undefined {
  if (checklistItems.length === 0) return undefined
  return {
    done: checklistItems.filter((item) => item.isChecked).length,
    total: checklistItems.length,
  }
}

/** The text of one checklist item. The field wraps a long text, but the item stays one line of text. */
export function singleLineText(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ')
}
