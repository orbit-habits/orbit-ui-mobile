import { describe, expect, it } from 'vitest'
import {
  applyChecklistTemplate,
  createChecklistTemplate,
  deleteChecklistTemplate,
} from '../utils/checklist-templates'

describe('checklist template helpers', () => {
  it('creates a checklist template from unchecked items', () => {
    const template = createChecklistTemplate(
      ' Morning ',
      [
        { text: 'Wake up', isChecked: true },
        { text: 'Stretch', isChecked: false },
      ],
      () => 'template-1',
    )

    expect(template).toEqual({
      id: 'template-1',
      name: 'Morning',
      items: ['Wake up', 'Stretch'],
    })
  })

  it('returns null when the template name or items are invalid', () => {
    expect(createChecklistTemplate('', [{ text: 'A', isChecked: false }], () => 'x')).toBeNull()
    expect(createChecklistTemplate('Valid', [], () => 'x')).toBeNull()
  })

  it('applies a template into unchecked checklist items', () => {
    expect(applyChecklistTemplate({
      id: 'template-1',
      name: 'Morning',
      items: ['Wake up', 'Stretch'],
    })).toEqual([
      { text: 'Wake up', isChecked: false },
      { text: 'Stretch', isChecked: false },
    ])
  })

  it('deletes a template by id', () => {
    expect(deleteChecklistTemplate([
      { id: '1', name: 'A', items: ['One'] },
      { id: '2', name: 'B', items: ['Two'] },
    ], '1')).toEqual([
      { id: '2', name: 'B', items: ['Two'] },
    ])
  })
})
