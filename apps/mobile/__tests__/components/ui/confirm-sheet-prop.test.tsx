import { expectSmallSheetActions, sheetSlotButtons } from '@/__tests__/support/sheet-slots'
import React from 'react'
import { StyleSheet, type ViewStyle } from 'react-native'
import type { ReactTestInstance } from 'react-test-renderer'
import { BUTTON_SIZES } from '@orbit/shared/theme'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { PillButton } from '@/components/ui/pill-button'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { sheetTestControls } from '../../support/sheet-double'
import { pressableStyle } from '@/__tests__/support/press-feedback'
import { __setWindowDimensions } from '../../../test-mocks/react-native'

const TestRenderer = require('react-test-renderer')

vi.mock('@/components/ui/sheet', async () => await import('../../support/sheet-double'))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))

afterEach(() => { sheetTestControls.defer(false); __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 }) })

describe('ConfirmSheet controlled close', () => {
  it.each([false, true])('uses small intrinsic Cancel then Confirm actions with inlineActions=%s', (inlineActions) => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<ConfirmSheet open inlineActions={inlineActions} title="Delete habit" message="Permanent action" confirmLabel="Delete habit" onCancel={vi.fn()} onConfirm={vi.fn()} />) })
    expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['common.cancel', 'Delete habit'])
    expectSmallSheetActions(tree.root)
    const actions: ReactTestInstance[] = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && ['button-ghost-sm', 'button-primary-sm'].includes(String(node.props.testID)))
    const [cancel, confirm] = actions.map((node) => pressableStyle(node, false))
    expect(actions[0]!.findAll((node) => String(node.type) === 'Text' && node.props.children === 'common.cancel')).toHaveLength(1)
    const innerPadding = BUTTON_SIZES.sm.paddingX - 1.5
    expect(cancel).toMatchObject({ height: 44, paddingStart: innerPadding, paddingHorizontal: innerPadding, borderWidth: 1.5 })
    expect(confirm).toMatchObject({ paddingStart: BUTTON_SIZES.sm.paddingX, paddingHorizontal: BUTTON_SIZES.sm.paddingX })
    expect(cancel!.height).toBe(confirm!.height)
  })
  it.each([[undefined, 'common.notNow'], ['Agora não', 'Agora não']])('puts the dismiss answer first and the confirm answer last in the question form with cancelLabel=%s', (cancelLabel, first) => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<ConfirmSheet open quickOptions title="Log habit" message="" cancelLabel={cancelLabel} confirmLabel="Log habit" onCancel={vi.fn()} onConfirm={vi.fn()} />) })
    expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual([first, 'Log habit'])
    expectSmallSheetActions(tree.root)
  })
  it.each([[412, false, 'button-primary-sm'], [800, false, 'button-primary-sm'], [767, true, 'button-primary-sm'], [768, true, 'button-secondary-sm']] as const)('draws the confirm action at %i wide with inlineActions=%s as %s, as web does', (width, inlineActions, testID) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<ConfirmSheet open inlineActions={inlineActions} title="Clear alerts" message="" confirmLabel="Clear" onCancel={vi.fn()} onConfirm={vi.fn()} />) })
    const filled: ReactTestInstance[] = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && ['button-primary-sm', 'button-secondary-sm'].includes(String(node.props.testID)))
    expect(filled.map((node) => node.props.testID)).toEqual([testID])
  })

  it('draws no Orbit inside a destructive confirmation', () => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<ConfirmSheet open title="Delete habit" message="Permanent action" confirmLabel="Delete habit" onCancel={vi.fn()} onConfirm={vi.fn()} />) })
    expect(tree!.root.findAll((node: ReactTestInstance) => node.props.testID === 'orbit-mascot')).toHaveLength(0)
  })

  it('finishes native dismissal before unmounting when open becomes false', () => {
    sheetTestControls.defer(true)
    const props = {
      title: 'Delete habit', message: 'Permanent action', confirmLabel: 'Delete',
      onCancel: vi.fn(), onConfirm: vi.fn(),
    }
    let tree: any
    TestRenderer.act(() => { tree = TestRenderer.create(<ConfirmSheet open {...props} />) })

    TestRenderer.act(() => tree.update(<ConfirmSheet open={false} {...props} />))

    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(tree.root.findAll((node: any) => node.type === 'Sheet')).toHaveLength(1)
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree.root.findAll((node: any) => node.type === 'Sheet')).toHaveLength(0)
    expect(props.onConfirm).not.toHaveBeenCalled()

    TestRenderer.act(() => tree.update(<ConfirmSheet open {...props} />))
    expect(tree.root.findAll((node: any) => node.type === 'Sheet')).toHaveLength(1)
  })

  it('finishes a controlled close whose native dismissal rejects, so the revised confirmation is usable', () => {
    sheetTestControls.defer(true)
    const onNewConfirm = vi.fn()
    const props = {
      message: 'Permanent action', confirmLabel: 'Delete', destructive: true,
      onCancel: vi.fn(),
    }
    let tree: any
    TestRenderer.act(() => { tree = TestRenderer.create(<ConfirmSheet open title="Old preview" onConfirm={vi.fn()} {...props} />) })

    TestRenderer.act(() => tree.update(<ConfirmSheet open={false} title="New preview" onConfirm={onNewConfirm} {...props} />))
    TestRenderer.act(() => tree.update(<ConfirmSheet open title="New preview" onConfirm={onNewConfirm} {...props} />))
    TestRenderer.act(() => sheetTestControls.rejectDismissal())

    expect(tree.root.findAll((node: any) => node.type === 'Sheet')).toHaveLength(1)
    const confirm = tree.root.find((node: any) => node.type === 'Pressable' && node.props.testID === 'button-destructive-sm')
    TestRenderer.act(() => confirm.props.onPress())
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(onNewConfirm).toHaveBeenCalledTimes(1)
  })

  it('ignores exit actions and reopens the revised confirmation after dismissal', () => {
    sheetTestControls.defer(true)
    const onOldConfirm = vi.fn()
    const onNewConfirm = vi.fn()
    const props = {
      message: 'Permanent action', confirmLabel: 'Delete', destructive: true,
      onCancel: vi.fn(),
    }
    let tree: any
    TestRenderer.act(() => { tree = TestRenderer.create(<ConfirmSheet open title="Old preview" onConfirm={onOldConfirm} {...props} />) })

    TestRenderer.act(() => tree.update(<ConfirmSheet open={false} title="New preview" onConfirm={onNewConfirm} {...props} />))
    TestRenderer.act(() => tree.update(<ConfirmSheet open title="New preview" onConfirm={onNewConfirm} {...props} />))
    const confirm = tree.root.find((node: any) => node.type === 'Pressable' && node.props.testID === 'button-destructive-sm')
    TestRenderer.act(() => confirm.props.onPress())
    TestRenderer.act(() => sheetTestControls.completeDismissal())

    expect(onOldConfirm).not.toHaveBeenCalled()
    expect(onNewConfirm).not.toHaveBeenCalled()
    expect(tree.root.findAll((node: any) => node.type === 'Sheet' && node.props.open)).toHaveLength(1)

    TestRenderer.act(() => tree.update(<ConfirmSheet open={false} title="New preview" onConfirm={onNewConfirm} {...props} />))
    TestRenderer.act(() => tree.update(<ConfirmSheet open title="New preview" onConfirm={onNewConfirm} {...props} />))
    const dismiss = tree.root.find((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === 'attempt-dismiss')
    TestRenderer.act(() => dismiss.props.onPress())
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree.root.findAll((node: any) => node.type === 'Sheet' && node.props.open)).toHaveLength(1)
    expect(props.onCancel).not.toHaveBeenCalled()
  })
})

describe('DiscardChangesSheet', () => {
  it('uses the destructive pill and finishes the prompt exit before discarding', () => {
    sheetTestControls.defer(true)
    const onDiscard = vi.fn()
    const onKeepEditing = vi.fn()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<DiscardChangesSheet open onDiscard={onDiscard} onKeepEditing={onKeepEditing} />) })
    const pills = tree!.root.findAllByType(PillButton)
    const discard = pills.find((pill: { props: { children: string } }) => pill.props.children === 'common.discardChangesAction')
    expect(discard).toBeDefined()
    expect(discard!.props.variant).toBe('destructive')
    TestRenderer.act(() => discard!.props.onClick())
    expect(onDiscard).not.toHaveBeenCalled()
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree!.root.findAllByType(PillButton)).toHaveLength(0)
    expect(onDiscard).toHaveBeenCalledOnce()
    expect(onKeepEditing).not.toHaveBeenCalled()
  })
})
