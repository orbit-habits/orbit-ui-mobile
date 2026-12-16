import { expect } from 'vitest'
import { pressableStyle } from './press-feedback'

interface SlotNode {
  type: unknown
  props: Record<string, unknown>
  children?: unknown[]
  findAll(predicate: (node: SlotNode) => boolean): SlotNode[]
}

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object' || !('children' in node)) return ''
  return ((node as { children?: unknown[] }).children ?? []).map(textOf).join('')
}

function isButton(node: SlotNode): boolean {
  if (typeof node.type !== 'string') return false
  return node.props.accessibilityRole === 'button' || node.type.startsWith('PillButton')
}

/**
 * Names every button the sheet double renders in one slot, in order: the body scrolls,
 * the actions slot is the pinned footer. A button's name is its label, else its text.
 * A test that stubs `PillButton` as a `PillButton*` host still counts it as a button.
 */
export function sheetSlotButtons(root: unknown, slot: 'SheetBody' | 'SheetActions'): string[] {
  const container = (root as SlotNode).findAll((node) => node.type === slot)[0]
  if (!container) throw new Error(`Expected the ${slot} slot`)
  return container
    .findAll(isButton)
    .map((node) => (typeof node.props.accessibilityLabel === 'string' ? node.props.accessibilityLabel : typeof node.props.label === 'string' ? node.props.label : textOf(node)))
}

/** Whether the footer groups its actions in `ActionRow`. */
export function sheetActionsUseActionPair(root: unknown): boolean {
  const container = (root as SlotNode).findAll((node) => node.type === 'SheetActions')[0]
  if (!container) throw new Error('Expected the SheetActions slot')
  return container.findAll((node) => typeof node.type === 'string' && node.props.testID === 'action-row').length > 0
}

export function expectSmallSheetActions(root: unknown): void {
  const footer = (root as SlotNode).findAll((node) => node.type === 'SheetActions')[0]!
  const buttons = footer.findAll(isButton)
  expect(buttons.length).toBeGreaterThan(0)
  for (const button of buttons) {
    if (/^button-/.test(String(button.props.testID))) {
      expect(button.props.testID).toMatch(/-sm$/)
      expect(pressableStyle(button, false).width).toBeUndefined()
      expect(textOf(button)).not.toBe('')
    } else {
      expect(button.props.size).toBe('sm')
      expect(button.props.matchedWidth).toBeFalsy()
    }
  }
  const variant = (button: SlotNode) => button.props.variant ?? String(button.props.testID).split('-')[1]
  if (buttons.length > 1) {
    expect(variant(buttons[0]!)).toBe('ghost')
    expect(variant(buttons.at(-1)!)).not.toBe('ghost')
  }
}

/** The prompt sheet footer: a filled action over ghost actions, all `sm`, each the full width of the stack. */
export function expectStackedSheetActions(root: unknown): void {
  const footer = (root as SlotNode).findAll((node) => node.type === 'SheetActions')[0]!
  const buttons = footer.findAll(isButton)
  expect(buttons.length).toBeGreaterThan(0)
  for (const button of buttons) {
    if (/^button-/.test(String(button.props.testID))) {
      expect(button.props.testID).toMatch(/-sm$/)
      expect(pressableStyle(button, false).width).toBe('100%')
      expect(textOf(button)).not.toBe('')
    } else {
      expect(button.props.size).toBe('sm')
      expect(button.props.matchedWidth).toBe(true)
    }
  }
  const variant = (button: SlotNode) => button.props.variant ?? String(button.props.testID).split('-')[1]
  expect(variant(buttons[0]!)).not.toBe('ghost')
  for (const button of buttons.slice(1)) expect(variant(button)).toBe('ghost')
}
