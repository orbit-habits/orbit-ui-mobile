import { describe, expect, it } from 'vitest'
import { addChecklistItem, duplicateChecklistItem, removeChecklistItem, updateChecklistItemText } from '../utils/checklist-edits'
import { MAX_CHECKLIST_ITEMS } from '../validation/constants'

const items = [{ text: 'Mat', isChecked: true }, { text: 'Water', isChecked: false }]
const full = Array.from({ length: MAX_CHECKLIST_ITEMS }, (_, index) => ({ text: `Item ${index}`, isChecked: false }))

describe('checklist edits', () => {
  it('adds a trimmed item, and nothing for an empty text or a full list', () => {
    expect(addChecklistItem(items, '  Towel ')).toEqual([...items, { text: 'Towel', isChecked: false }])
    expect(addChecklistItem(items, '   ')).toBeNull()
    expect(addChecklistItem(full, 'Towel')).toBeNull()
  })

  it('duplicates below the item with no check, and nothing for an unknown item or a full list', () => {
    expect(duplicateChecklistItem(items, 0)).toEqual([items[0], { text: 'Mat', isChecked: false }, items[1]])
    expect(duplicateChecklistItem(items, 2)).toBeNull()
    expect(duplicateChecklistItem(full, 0)).toBeNull()
  })

  it('removes and renames only the item of the index', () => {
    expect(removeChecklistItem(items, 0)).toEqual([items[1]])
    expect(updateChecklistItemText(items, 0, 'Rug')).toEqual([{ text: 'Rug', isChecked: true }, items[1]])
  })
})
