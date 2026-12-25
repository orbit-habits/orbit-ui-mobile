import { describe, expect, it } from 'vitest'
import { menuLayout, type MenuItem } from '../contracts/overlay/Menu'

const row = (id: string, more: Partial<MenuItem> = {}): MenuItem => ({ id, label: id, ...more })

describe('the shape of a menu in a sheet', () => {
  it.each([
    ['words', 'each item is one value of a choice', [row('a', { checked: true }), row('b', { checked: false })]],
    ['grid', 'more than three actions, and each one has an icon', ['a', 'b', 'c', 'd'].map((id) => row(id, { icon: 'pencil' }))],
    ['rows', 'three actions with icons or fewer', ['a', 'b', 'c'].map((id) => row(id, { icon: 'pencil' }))],
    ['rows', 'one of the actions has no icon', [row('a', { icon: 'pencil' }), row('b', { icon: 'pencil' }), row('c', { icon: 'pencil' }), row('d')]],
    ['rows', 'one switch stands among actions', [row('a', { checked: true }), row('b')]],
    ['rows', 'there is no item', []],
  ] as const)('is %s when %s', (layout, _reason, items) => {
    expect(menuLayout(items)).toBe(layout)
  })

  const actions = (...labels: string[]) => labels.map((label) => row(label, { label, icon: 'pencil' }))
  it.each([
    ['grid', 'each label fits in half of the sheet', actions('Editar', 'Pular', 'Mover para depois', 'Apagar'), { width: 338 }],
    ['rows', 'a label would break in half of the sheet', actions('Editar', 'Pular', 'Mover para outro hábito', 'Apagar'), { width: 338 }],
    ['rows', 'the screen is small', actions('Editar', 'Pular', 'Mover para depois', 'Apagar'), { width: 316 }],
    ['rows', 'the person made the letters larger', actions('Editar', 'Pular', 'Mover para depois', 'Apagar'), { width: 338, fontScale: 1.3 }],
  ] as const)('is %s when %s', (layout, _reason, items, room) => {
    expect(menuLayout(items, room)).toBe(layout)
  })
})
