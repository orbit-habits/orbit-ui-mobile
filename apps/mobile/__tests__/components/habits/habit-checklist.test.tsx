import { SPACING } from '@orbit/shared/theme'
import { createElement, useState, type ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native'

import { HabitChecklist } from '@/components/habits/habit-checklist'
import { i18n } from '@/lib/i18n'
import { createTokensV2, radius } from '@/lib/theme'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { MAX_CHECKLIST_ITEMS } from '@orbit/shared/validation'
import { pressableStyle, seenPaint, shownIconColor } from '@/__tests__/support/press-feedback'
import { expectInsetHairlineRing } from '@/__tests__/support/inset-hairline-ring'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { __focusHost, __getFocusedNativeTag, __getNativeHost, __setTouchMode } from '@/test-mocks/react-native'

interface RenderedNode {
  findAll: (predicate: (node: { type: unknown; props: Record<string, unknown> }) => boolean) => { type: unknown; props: Record<string, unknown> }[]
  type: unknown
  props: Record<string, unknown>
  parent: RenderedNode | null
}

interface RenderedInput extends RenderedNode {
  props: {
    accessibilityLabel?: string
    onChangeText: (value: string) => void
    onFocus: (event: unknown) => void
    onSubmitEditing: () => void
    editable: boolean
    style: readonly unknown[]
    value: string
  }
}

interface RenderedTree {
  root: {
    findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[]
    findAllByType: (type: string) => RenderedInput[]
  }
  toJSON: () => unknown
}

const TestRenderer: {
  act: (callback: () => void) => void
  create: (element: ReactElement) => RenderedTree
} = require('react-test-renderer')

const translationMockState = vi.hoisted(() => ({
  translate: (key: string, _params?: Record<string, unknown>) => key,
}))

const themeState = vi.hoisted(() => ({ mode: 'dark' }))
beforeEach(async () => {
  themeState.mode = 'dark'
  await i18n.changeLanguage('en')
})
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: themeState.mode }),
}))

translationMockState.translate = (key, params) => i18n.t(key, params)

vi.mock('react-i18next', () => ({
  initReactI18next: {
    type: '3rdParty',
    init: () => {},
  },
  useTranslation: () => ({
    t: translationMockState.translate,
    i18n: { language: i18n.language },
  }),
}))

vi.mock('lucide-react-native', () => {
  const icon = (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props)

  return {
    Check: icon('Check'),
    ChevronDown: icon('ChevronDown'),
    ChevronUp: icon('ChevronUp'),
    Copy: icon('Copy'),
    Plus: icon('Plus'),
    RotateCcw: icon('RotateCcw'),
    X: icon('X'),
  }
})

const INITIAL_ITEMS: ChecklistItem[] = [
  { text: 'First item', isChecked: false },
  { text: 'Second item', isChecked: false },
]

let setHarnessItems: ((items: ChecklistItem[]) => void) | undefined

function ProposedChecklistHarness() {
  const [items, setItems] = useState<ChecklistItem[]>([{ text: 'Proposed step', isChecked: false }])
  const [proposedCount, setProposedCount] = useState(1)
  return <HabitChecklist items={items} editable proposedItemCount={proposedCount} onItemsChange={(next) => { setProposedCount(0); setItems(next) }} />
}

function ChecklistHarness() {
  const [items, setItems] = useState(INITIAL_ITEMS)
  setHarnessItems = setItems
  return <HabitChecklist items={items} editable onItemsChange={setItems} />
}

function renderChecklist() {
  let tree: RenderedTree | undefined
  TestRenderer.act(() => {
    tree = TestRenderer.create(<ChecklistHarness />)
  })
  if (!tree) throw new Error('Checklist did not render')
  return tree
}

function itemInputs(tree: RenderedTree) {
  return tree.root
    .findAllByType('TextInput')
    .filter((input) => input.props.value !== '')
}

function pressMoveUp(tree: RenderedTree) {
  const moveUpLabel = i18n.t('habits.form.moveChecklistItemUp')
  const buttons = tree.root.findAll(
    (node) =>
      node.type === 'Pressable' &&
      node.props.accessibilityLabel === moveUpLabel &&
      !node.props.disabled,
  )
  const button = buttons[0]
  if (!button) throw new Error('Enabled move-up button was not rendered')

  TestRenderer.act(() => {
    const onPress = button.props.onPress as () => void
    onPress()
  })
}

function pressPaint(node: RenderedNode, pressed: boolean) {
  return seenPaint(node, pressed)
}

describe('HabitChecklist press paint', () => {
  it('omits every host spacing slot for an empty reading checklist', () => {
    let tree!: RenderedTree
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitChecklist items={[]} interactive />) })
    expect(tree.root.findAll((node) => typeof node.type === 'string')).toHaveLength(0)
    expect(itemInputs(renderChecklist())).toHaveLength(2)
  })

  it.each(['dark', 'light'] as const)('keeps checked and unchecked text above the floor at rest and during press in %s', (mode) => {
    themeState.mode = mode
    const tokens = createTokensV2('purple', mode)
    for (const checked of [false, true]) {
      let tree!: RenderedTree
      TestRenderer.act(() => { tree = TestRenderer.create(<HabitChecklist items={[{ text: 'Read', isChecked: checked }]} interactive />) })
      const control = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'Read')[0]!
      const textColor = () => StyleSheet.flatten(tree.root.findAll((node) => node.type === 'Text' && node.props.children === 'Read')[0]!.props.style as TextStyle).color as string
      expect(textColor()).toBe(checked ? tokens.fg3 : tokens.fg1)
      expect(contrastOnSurface(textColor(), [tokens.bg, tokens.bgCard])).toBeGreaterThanOrEqual(4.5)
      TestRenderer.act(() => { (control.props.onPressIn as () => void)() })
      expect(textColor()).toBe(tokens.fg2)
      expect(contrastOnSurface(textColor(), [tokens.bg, tokens.bgCard, pressPaint(control, true).backgroundColor as string])).toBeGreaterThanOrEqual(4.5)
      TestRenderer.act(() => { (control.props.onPressOut as () => void)() })
      expect(textColor()).toBe(checked ? tokens.fg3 : tokens.fg1)
    }
  })

  it.each(['dark', 'light'] as const)('uses the hover role for editable actions in %s', (mode) => {
    themeState.mode = mode
    const tokens = createTokensV2('purple', mode)
    const tree = renderChecklist()
    for (const key of ['moveChecklistItemUp', 'moveChecklistItemDown', 'duplicateChecklistItem', 'removeChecklistItem']) {
      const controls = tree.root.findAll((node) =>
        node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t(`habits.form.${key}`),
      )
      expect(controls).toHaveLength(2)
      for (const control of controls) {
        expect(pressPaint(control, false).backgroundColor ?? 'transparent').toBe('transparent')
        expect(pressPaint(control, true).backgroundColor ?? 'transparent').toBe(control.props.disabled ? 'transparent' : tokens.bgHover)
        expect(pressPaint(control, true).overflow).toBe('hidden')
      }
    }
    const clear = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('habits.form.clearChecklist'))[0]!
    expect(pressPaint(clear, false).backgroundColor).toBe('transparent')
    expect(pressPaint(clear, true)).toMatchObject({ backgroundColor: 'transparent', overflow: 'hidden', borderRadius: radius.full, height: 44, width: 44 })
    expect(pressPaint(clear, true).transform[0].scale).toBeLessThan(1)
    expect(Number(pressPaint(clear, true).height) + 2 * Number(clear.props.hitSlop)).toBeGreaterThanOrEqual(48)
    expect(Number(pressPaint(clear, true).width) + 2 * Number(clear.props.hitSlop)).toBeGreaterThanOrEqual(48)
    themeState.mode = 'dark'
  })

  it.each(['dark', 'light'] as const)('paints reset feedback in %s', (mode) => {
    themeState.mode = mode
    const tokens = createTokensV2('purple', mode)
    let tree!: RenderedTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitChecklist items={[{ text: 'Read', isChecked: true }]} interactive />)
    })
    for (const key of ['resetChecklist']) {
      const controls = tree.root.findAll((node) =>
        node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t(`habits.form.${key}`),
      )
      expect(controls).toHaveLength(1)
      const control = controls[0]!
      expect(pressPaint(control, false).backgroundColor ?? 'transparent').toBe('transparent')
      expect(pressPaint(control, true)).toMatchObject({ backgroundColor: tokens.bgHover, overflow: 'hidden' })
      if (key === 'resetChecklist') {
        expect(shownIconColor(control)).toBe(tokens.primary)
        TestRenderer.act(() => (control.props.onPressIn as () => void)())
        expect(shownIconColor(control)).toBe(tokens.fg2)
        TestRenderer.act(() => (control.props.onPressOut as () => void)())
      }
    }
    themeState.mode = 'dark'
  })
})

describe('HabitChecklist reading card', () => {
  it('draws the card hairline inside its edge, so the rows start at the web inset', () => {
    themeState.mode = 'dark'
    let tree!: RenderedTree
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitChecklist items={INITIAL_ITEMS} interactive />) })
    const card = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'habit-checklist-items')[0]!
    expectInsetHairlineRing(card.props.style as ViewStyle, createTokensV2('purple', 'dark').hairline)
    const measured = measureProfileRow(tree.toJSON() as Parameters<typeof measureProfileRow>[0], 412, 1)
    const frame = measured.boxes.find((box) => box.testID === 'habit-checklist-items')!
    const first = measured.texts.find((text) => text.label === INITIAL_ITEMS[0]!.text)!
    expect(first.left, 'the first label follows the 4 dp row padding and the 8 dp target padding').toBe(frame.left + SPACING.s4 + SPACING.s8)
  })
})

describe('HabitChecklist checked rows', () => {
  it('paints each checklist icon action in its whole target', () => {
    const tree = renderChecklist()
    const labels = new Set(['moveChecklistItemUp', 'moveChecklistItemDown', 'duplicateChecklistItem', 'removeChecklistItem'].map((key) => i18n.t(`habits.form.${key}`)))
    const buttons = tree.root.findAll((node) => node.type === 'Pressable' && labels.has(String(node.props.accessibilityLabel)))
    expect(buttons.length).toBeGreaterThanOrEqual(6)
    for (const button of buttons) {
      const pressed = pressableStyle(button, true)
      expect(button.props.hitSlop).toBeUndefined()
      expect(pressed).toMatchObject({ width: 48, height: 48 })
      if (!button.props.disabled) expect(pressed.backgroundColor).toBe(createTokensV2('purple', 'dark').bgHover)
    }
  })

  it('dims a checked label without striking it', () => {
    let tree: RenderedTree | undefined
    TestRenderer.act(() => {
      tree = TestRenderer.create(
        <HabitChecklist items={[{ text: 'Done task', isChecked: true }]} interactive />,
      )
    })
    const label = tree!.root.findAll((node) =>
      node.type === 'Text' && (node as RenderedNode & { children?: unknown[] }).children?.includes('Done task') === true,
    )[0]
    expect(label).toBeDefined()
    const style = StyleSheet.flatten(label!.props.style) as Record<string, unknown>
    expect(style.color).toBe(createTokensV2('purple', 'dark').fg3)
    expect(style.textDecorationLine).not.toBe('line-through')
  })
})

describe('HabitChecklist editable rows', () => {
  it('keeps the add plus in the row of the field, under one bottom line', () => {
    const tree = renderChecklist()
    const input = tree.root.findAllByType('TextInput').find((node) => node.props.value === '')
    if (!input) throw new Error('Expected checklist add input')
    expect(input.props.accessibilityLabel).toBe(i18n.t('habits.form.checklistPlaceholder'))
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === i18n.t('common.add') && typeof node.props.onPress === 'function').length, 'the plus stands in the row of the field').toBeGreaterThan(0)
    const control = tree.root.findAll((node) => node.type === 'View' && node.props.testID === 'input-control')[0]!
    expect(StyleSheet.flatten(control.props.style as ViewStyle)).toMatchObject({ borderBottomWidth: 1.5, position: 'relative' })
  })

  it('shows the whole text of a long item on more lines, and keeps it one logical line', () => {
    const tree = renderChecklist()
    const field = itemInputs(tree)[0]!
    expect(field.props).toMatchObject({ multiline: true, scrollEnabled: false, submitBehavior: 'blurAndSubmit' })
    TestRenderer.act(() => field.props.onChangeText('Pack\nthe bag'))
    expect(itemInputs(tree)[0]!.props.value).toBe('Pack the bag')
  })

  it.each(['dark', 'light'] as const)('uses a disabled ghost small pill and adds trimmed text by press and keyboard in %s', (mode) => {
    themeState.mode = mode
    const tree = renderChecklist()
    const input = tree.root.findAllByType('TextInput').find((node) => node.props.value === '')!
    const add = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('common.add'))[0]!
    expect(add.props.testID).toBe('button-ghost-sm')
    expect(add.props.disabled).toBe(true)
    expect(add.props.accessibilityState).toMatchObject({ disabled: true })
    expect(pressPaint(add, false)).toMatchObject({ width: 44, height: 44, borderRadius: radius.full, backgroundColor: 'transparent', opacity: 0.4 })
    TestRenderer.act(() => input.props.onChangeText('   '))
    TestRenderer.act(() => input.props.onSubmitEditing())
    expect(itemInputs(tree).filter((node) => node !== input)).toHaveLength(2)
    expect(add.props.disabled).toBe(true)
    TestRenderer.act(() => input.props.onChangeText('  Prepare coffee  '))
    expect(add.props.disabled).toBe(false)
    expect(pressPaint(add, true).transform[0].scale).toBeLessThan(1)
    TestRenderer.act(() => (add.props.onPress as () => void)())
    expect(itemInputs(tree).map((node) => node.props.value)).toEqual(['First item', 'Second item', 'Prepare coffee'])
    expect(input.props.value).toBe('')
    expect(add.props.disabled).toBe(true)
    TestRenderer.act(() => input.props.onChangeText('  Wash cup  '))
    TestRenderer.act(() => input.props.onSubmitEditing())
    expect(itemInputs(tree).map((node) => node.props.value)).toEqual(['First item', 'Second item', 'Prepare coffee', 'Wash cup'])
    expect(input.props.value).toBe('')
    themeState.mode = 'dark'
  })

  it.each(['en', 'pt-BR'])('names the add input and pill in %s', async (language) => {
    await i18n.changeLanguage(language)
    const tree = renderChecklist()
    const input = tree.root.findAllByType('TextInput').find((node) => node.props.value === '')!
    expect(input.props.accessibilityLabel).toBe(i18n.t('habits.form.checklistPlaceholder'))
    const add = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('common.add'))
    expect(add).toHaveLength(1)
    expect(add[0]!.props.accessibilityLabel).toBe(i18n.t('common.add'))
    await i18n.changeLanguage('en')
  })

  it('disables the field and add pill at capacity and rejects keyboard submission', () => {
    const onItemsChange = vi.fn()
    const items = Array.from({ length: MAX_CHECKLIST_ITEMS }, (_, index) => ({ text: `Step ${index + 1}`, isChecked: false }))
    let tree!: RenderedTree
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitChecklist items={items} editable onItemsChange={onItemsChange} />) })
    const input = tree.root.findAllByType('TextInput').find((node) => node.props.value === '')!
    const add = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('common.add'))[0]!
    expect(input.props.editable).toBe(false)
    expect(add.props.disabled).toBe(true)
    TestRenderer.act(() => input.props.onChangeText('Extra step'))
    TestRenderer.act(() => input.props.onSubmitEditing())
    expect(onItemsChange).not.toHaveBeenCalled()
  })

  it('keeps a draft with its row through an optimistic reorder and rollback', () => {
    const tree = renderChecklist()
    const secondInput = itemInputs(tree)[1]!
    TestRenderer.act(() => {
      secondInput.props.onFocus({})
      secondInput.props.onChangeText('Draft second item')
    })
    TestRenderer.act(() => setHarnessItems?.([INITIAL_ITEMS[1]!, INITIAL_ITEMS[0]!]))
    expect(itemInputs(tree)[0]).toBe(secondInput)
    expect(itemInputs(tree)[0]?.props.value).toBe('Draft second item')
    TestRenderer.act(() => setHarnessItems?.(INITIAL_ITEMS))
    expect(itemInputs(tree)[1]).toBe(secondInput)
    expect(itemInputs(tree)[1]?.props.value).toBe('Draft second item')
  })

  it('keeps a draft with its row after a rejected positional removal', () => {
    const tree = renderChecklist()
    const secondInput = itemInputs(tree)[1]!
    TestRenderer.act(() => {
      secondInput.props.onFocus({})
      secondInput.props.onChangeText('Draft second item')
    })
    const removeLabel = i18n.t('habits.form.removeChecklistItem')
    const removeButtons = tree.root.findAll((node) =>
      node.type === 'Pressable' && node.props.accessibilityLabel === removeLabel,
    )
    TestRenderer.act(() => (removeButtons[0]?.props.onPress as () => void)())
    expect(itemInputs(tree)[0]).toBe(secondInput)
    TestRenderer.act(() => setHarnessItems?.(INITIAL_ITEMS))
    expect(itemInputs(tree)[1]).toBe(secondInput)
    expect(itemInputs(tree)[1]?.props.value).toBe('Draft second item')
  })

  it('moves a focused row without replacing either item text', () => {
    const tree = renderChecklist()
    const secondInput = itemInputs(tree)[1]
    if (!secondInput) throw new Error('Second checklist input was not rendered')

    TestRenderer.act(() => {
      secondInput.props.onFocus({})
    })
    pressMoveUp(tree)

    expect(itemInputs(tree).map((input) => input.props.value)).toEqual([
      'Second item',
      'First item',
    ])
  })

  it('keeps an in-progress edit with its row when moved', () => {
    const tree = renderChecklist()
    const secondInput = itemInputs(tree)[1]
    if (!secondInput) throw new Error('Second checklist input was not rendered')

    TestRenderer.act(() => {
      secondInput.props.onFocus({})
      secondInput.props.onChangeText('Edited second item')
    })
    pressMoveUp(tree)

    expect(itemInputs(tree).map((input) => input.props.value)).toEqual([
      'Edited second item',
      'First item',
    ])
  })

  it('gives editable item text horizontal breathing room', () => {
    const tree = renderChecklist()
    const firstInput = itemInputs(tree)[0]
    if (!firstInput) throw new Error('First checklist input was not rendered')
    const style = firstInput.props.style

    expect(StyleSheet.flatten(style)).toMatchObject({ paddingHorizontal: 8 })
  })

  it('shows the count and clear action in a header above the first item, confirms before clearing, keeps items on cancel, and omits the header when empty', () => {
    const tree = renderChecklist()
    type SubtreeNode = RenderedNode & { findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[] }
    const header = tree.root.findAll((node) => node.type === 'View' && node.props.testID === 'checklist-header')[0] as SubtreeNode | undefined
    const addRow = tree.root.findAll((node) => node.type === 'View' && node.props.testID === 'checklist-add-row')[0] as SubtreeNode | undefined
    expect(header).toBeDefined()
    expect(addRow).toBeDefined()
    expect(StyleSheet.flatten(header!.props.style as ViewStyle)).toMatchObject({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 })
    expect(header!.findAll((node) => node.type === 'Text' && node.props.children === i18n.t('habits.form.templateItemCount', { count: 2 }))).toHaveLength(1)
    expect(header!.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('habits.form.clearChecklist'))).toHaveLength(1)
    expect(addRow!.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('habits.form.clearChecklist'))).toHaveLength(0)

    const pressLabel = (label: string) => {
      const button = tree.root.findAll((node) => node.type === 'Pressable' && (
        node.props.accessibilityLabel === label ||
        (node as SubtreeNode).findAll((child) => child.type === 'Text' && child.props.children === label).length > 0
      ))[0]!
      TestRenderer.act(() => { (button.props.onPress as () => void)() })
    }

    pressLabel(i18n.t('habits.form.clearChecklist'))
    expect(itemInputs(tree)).toHaveLength(2)
    const sheet = tree.root.findAll((node) => node.type === 'Sheet')[0] as SubtreeNode | undefined
    expect(sheet?.props.title).toBe(i18n.t('habits.form.clearChecklistConfirmTitle'))
    expect(sheet!.findAll((node) => node.type === 'Text' && node.props.children === i18n.t('habits.form.clearChecklistConfirmMessage', { count: 2 }))).toHaveLength(1)

    pressLabel(i18n.t('common.cancel'))
    expect(tree.root.findAll((node) => node.type === 'Sheet')).toHaveLength(0)
    expect(itemInputs(tree)).toHaveLength(2)

    pressLabel(i18n.t('habits.form.clearChecklist'))
    pressLabel(i18n.t('common.clear'))
    expect(itemInputs(tree)).toHaveLength(0)
    expect(tree.root.findAll((node) => node.type === 'View' && node.props.testID === 'checklist-header')).toHaveLength(0)
    expect(tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('habits.form.clearChecklist'))).toHaveLength(0)

    let empty!: RenderedTree
    TestRenderer.act(() => { empty = TestRenderer.create(<HabitChecklist items={[]} editable onItemsChange={vi.fn()} />) })
    expect(empty.root.findAll((node) => node.type === 'View' && node.props.testID === 'checklist-header')).toHaveLength(0)
    expect(empty.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('habits.form.clearChecklist'))).toHaveLength(0)
  })
})

it('keeps the reset glyph above the graphic floor on a pressed card child', () => {
  let tree: RenderedTree | undefined
  TestRenderer.act(() => {
    tree = TestRenderer.create(<HabitChecklist items={[{ text: 'Read', isChecked: true }]} interactive onReset={vi.fn()} />)
  })
  const reset = tree!.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === i18n.t('habits.form.resetChecklist'))[0]!
  const fill = pressableStyle(reset, true).backgroundColor as string
  TestRenderer.act(() => (reset.props.onPressIn as () => void)())
  const color = String(shownIconColor(reset))
  const tokens = createTokensV2('orange', 'dark')
  expect(contrastOnSurface(color, [tokens.bg, tokens.bgCard, fill])).toBeGreaterThanOrEqual(3)
})

describe('HabitChecklist immediate body action', () => {
  it('checks the actual item body exactly once without reordering', () => {
    const onToggle = vi.fn()
    const onItemsChange = vi.fn()
    let tree!: RenderedTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitChecklist items={INITIAL_ITEMS} interactive onToggle={onToggle} onItemsChange={onItemsChange} />)
    })
    const body = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'First item' && node.props.accessibilityRole === 'button')[0]!
    TestRenderer.act(() => { (body.props.onPress as () => void)() })
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(0)
    expect(onItemsChange).not.toHaveBeenCalled()
  })

  it('keeps a proposed checklist input mounted and focused with all typed letters when edited', () => {
    __setTouchMode(false)
    try {
      let tree!: RenderedTree
      TestRenderer.act(() => { tree = TestRenderer.create(<ProposedChecklistHarness />) })
      const wrapper = tree.root.findAll((node) => node.props.testID === 'proposed-row')[0]!
      expect(StyleSheet.flatten(wrapper.props.style as ViewStyle)).toMatchObject({ borderStyle: 'dashed', borderWidth: 1 })
      const input = itemInputs(tree)[0]!
      const tag = (input.props as unknown as { __nativeTag: number }).__nativeTag
      TestRenderer.act(() => { __focusHost(tag); input.props.onFocus({}) })
      let typed = ''
      for (const letter of 'sexta') {
        const focused = __getFocusedNativeTag()
        const host = focused === null ? undefined : __getNativeHost(focused)
        if (!host?.props.onChangeText) break
        typed += letter
        TestRenderer.act(() => { (host.props.onChangeText as (v: string) => void)(typed) })
      }
      const inputAfter = itemInputs(tree)[0]!
      expect([inputAfter === input, __getFocusedNativeTag() === tag, inputAfter.props.value, wrapper.props.testID, StyleSheet.flatten(wrapper.props.style as ViewStyle).borderStyle]).toEqual([true, true, 'sexta', undefined, undefined])
    } finally {
      __setTouchMode(true)
    }
  })
})
