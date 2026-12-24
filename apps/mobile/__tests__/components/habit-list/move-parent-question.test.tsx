import React from 'react'
import type { ReactTestInstance } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { MoveParentDialog, type MoveParentOption } from '@/components/habit-list/move-parent-dialog'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))

const option = (overrides: Partial<MoveParentOption>): MoveParentOption => ({ id: 'option', label: 'Option', emoji: null, depth: 0, childCount: 0, disabled: false, reason: null, ...overrides })
const destinations = [option({ id: null, label: 'habits.moveParent.toRoot' }), option({ id: 'parent', label: 'Parent' }), option({ id: 'other', label: 'Other' })]

function renderDialog(overrides: Partial<Parameters<typeof MoveParentDialog>[0]> = {}) {
  const props = {
    t: (key: string) => key, visible: true, isPending: false, movingHabitTitle: 'Exercise' as string | null, movingHabitParentId: 'parent',
    options: destinations, selectedMoveParentId: null, canSubmit: true, onClose: vi.fn(), onConfirm: vi.fn(), onSelectOption: vi.fn(), ...overrides,
  }
  let tree!: ReturnType<typeof TestRenderer.create>
  void TestRenderer.act(() => { tree = TestRenderer.create(<MoveParentDialog {...props} />) })
  return { tree, props }
}
const screenLabel = (tree: ReturnType<typeof TestRenderer.create>) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'flow-screen')[0]!.props.accessibilityLabel as string
const questionTitles = (tree: ReturnType<typeof TestRenderer.create>) => tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === 'habits.moveParent.destinations')
const buttonsNamed = (tree: ReturnType<typeof TestRenderer.create>, name: string) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel === name || node.findAll((child) => typeof child.props.children === 'string').some((child) => (child.props.children as string).includes(name))))
const questionLabels = (tree: ReturnType<typeof TestRenderer.create>) => tree.root.findAll((node) => String(node.type) === 'Text' && node.props.importantForAccessibility === 'no-hide-descendants' && node.props.children === 'habits.moveParent.destinations')
const descriptions = (tree: ReturnType<typeof TestRenderer.create>) => tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === 'habits.moveParent.description')
const radios = (tree: ReturnType<typeof TestRenderer.create>): ReactTestInstance[] => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'radio')

describe('Android move-parent dialog as one question', () => {
  it('names the screen for the move and asks where the habit goes once, with the destinations as the options', () => {
    enableTestFlags('orbit_guided_flows')
    const { tree, props } = renderDialog()
    expect(screenLabel(tree)).toBe('habits.moveParent.title')
    expect(questionTitles(tree)).toHaveLength(1)
    expect(questionLabels(tree)).toHaveLength(0)
    expect(descriptions(tree)).toHaveLength(0)
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'radiogroup' && node.props.accessibilityLabel === 'habits.moveParent.destinations').length).toBeGreaterThan(0)
    expect(radios(tree)).toHaveLength(3)
    void TestRenderer.act(() => { (radios(tree)[2]!.props.onPress as () => void)() })
    expect(props.onSelectOption).toHaveBeenCalledWith('other')
    expect(tree.root.findAll((node) => node.props.testID === 'orbit-mascot')).toHaveLength(0)
  })

  it('keeps the confirm way on the page and the back button in the top bar', () => {
    enableTestFlags('orbit_guided_flows')
    const { tree, props } = renderDialog({ selectedMoveParentId: 'other' })
    expect(buttonsNamed(tree, 'common.back').length).toBeGreaterThan(0)
    expect(buttonsNamed(tree, 'habits.moveParent.confirm').length).toBeGreaterThan(0)
    void TestRenderer.act(() => { (buttonsNamed(tree, 'common.back')[0]!.props.onPress as () => void)() })
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('names the group of habits under the question for a bulk move', () => {
    enableTestFlags('orbit_guided_flows')
    const { tree } = renderDialog({ movingHabitTitle: null, movingHabitCount: 3 })
    expect(screenLabel(tree)).toBe('habits.moveParent.titleMany')
    expect(questionTitles(tree)).toHaveLength(1)
  })

  it('keeps the parent picker of the editor as it is', () => {
    enableTestFlags('orbit_guided_flows')
    const { tree } = renderDialog({ selectionOnly: true })
    expect(screenLabel(tree)).toBe('habits.form.parentHabit')
    expect(questionTitles(tree)).toHaveLength(1)
    expect(buttonsNamed(tree, 'habits.moveParent.confirm')).toHaveLength(0)
  })

})
