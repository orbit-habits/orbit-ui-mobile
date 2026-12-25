import type { ChecklistItem } from '../types/habit'
import { MAX_CHECKLIST_ITEMS } from '../validation/constants'

/** The list with one more item, or null for an empty text or a full list. */
export function addChecklistItem(items: readonly ChecklistItem[], draft: string): ChecklistItem[] | null {
  const text = draft.trim()
  if (!text || items.length >= MAX_CHECKLIST_ITEMS) return null
  return [...items, { text, isChecked: false }]
}

export function removeChecklistItem(items: readonly ChecklistItem[], index: number): ChecklistItem[] {
  return items.filter((_, i) => i !== index)
}

export function updateChecklistItemText(items: readonly ChecklistItem[], index: number, text: string): ChecklistItem[] {
  return items.map((item, i) => (i === index ? { ...item, text } : item))
}

/** The list with an unchecked copy below the item, or null for an unknown item or a full list. */
export function duplicateChecklistItem(items: readonly ChecklistItem[], index: number): ChecklistItem[] | null {
  const item = items[index]
  if (!item || items.length >= MAX_CHECKLIST_ITEMS) return null
  return [...items.slice(0, index + 1), { text: item.text, isChecked: false }, ...items.slice(index + 1)]
}
