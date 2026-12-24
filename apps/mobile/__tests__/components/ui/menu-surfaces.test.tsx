import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { Dimensions, StyleSheet, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native'
import { HabitRow } from '@/components/habits/habit-row'
import { TodayListMenu } from '@/components/today/today-top'
import { TrueSheet } from '@lodev09/react-native-true-sheet'
import * as Menu from '@/components/ui/dropdown-menu'
import { PortalHost } from '@rn-primitives/portal'
import { BackHandler, __resetTestHostConfig, __setWindowDimensions } from '@/test-mocks/react-native'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')

interface RenderedNode {
  props: { accessibilityLabel?: string; open?: boolean; items: { id: string }[]; onPress: () => void; onClose: () => void; onDidDismiss: () => void; onRequestClose: () => void }
  findAllByType: (type: string | typeof Menu.Content | typeof Menu.Root | typeof TrueSheet) => RenderedNode[]
}
interface RenderedTree {
  root: RenderedNode
  update: (element: React.ReactNode) => void
  unmount: () => void
  toJSON: () => unknown
}
vi.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))
const nativeDismiss = vi.hoisted(() => vi.fn(() => Promise.resolve()))
beforeEach(() => nativeDismiss.mockClear())
vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: class TrueSheet extends React.Component<{ children?: React.ReactNode; header?: React.ReactNode; footer?: React.ReactNode }> {
    present = vi.fn(() => Promise.resolve())
    dismiss = nativeDismiss
    render() { return <>{this.props.header}{this.props.children}{this.props.footer}</> }
  },
}))
afterEach(__resetTestHostConfig)

function TodayControls() {
  return <TodayListMenu moreLabel="List options" selectLabel="Select" collapseLabel="Collapse" allCollapsed={false}
    refreshLabel="Refresh" completedLabel="Completed" showCompleted={false} isFetching={false}
    onToggleSelect={vi.fn()} onToggleCollapse={vi.fn()} onRefresh={vi.fn()} onToggleCompleted={vi.fn()} />
}

function trigger(tree: RenderedTree, label: string): RenderedNode {
  return tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === label)!
}

function openMenus(tree: RenderedTree): RenderedNode[] {
  return tree.root.findAllByType(Menu.Root).filter((node) => node.props.open).map((node) => node.findAllByType(Menu.Content)[0]!)
}

const cases = (['sheet', 'anchored'] as const).flatMap((presentation) =>
  (['open', 'exiting', 'reopened'] as const).map((phase) => ({ presentation, phase })))

describe('redesign menu ownership on Android', () => {
  it.each([1, 2].flatMap((fontScale) => [412, 900].map((screenHeight) => ({ fontScale, screenHeight }))))('bounds and scrolls every habit action in a short landscape window at font scale $fontScale on a $screenHeight screen', async ({ fontScale, screenHeight }) => {
    __setWindowDimensions({ width: 915, height: 412, scale: 1, fontScale })
    const screenDimensions = vi.spyOn(Dimensions, 'get').mockReturnValue({ width: 1280, height: screenHeight, scale: 1, fontScale })
    const actions = {
      onEdit: vi.fn(), onSkip: vi.fn(), onReschedule: vi.fn(), onAddSubHabit: vi.fn(), onMoveParent: vi.fn(),
      onDuplicate: vi.fn(), onEnterSelectMode: vi.fn(), onDrillInto: vi.fn(), onDelete: vi.fn(),
    }
    const expectedLabels = ['common.edit', 'habits.actions.skip', 'habits.actions.rescheduleAstra',
      'habits.actions.addSubHabit', 'habits.actions.moveUnder', 'habits.actions.duplicate', 'common.select',
      'habits.actions.openSubHabits', 'habits.actions.delete']
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = TestRenderer.create(<><PortalHost />
      <HabitRow habit={createMockHabit({ title: 'Read', isOverdue: true, isGeneral: false, hasSubHabits: true })}
        hasChildren actions={{ ...actions, onLongPressCard: vi.fn() }} />
    </>) })
    try {
      for (const [index, handler] of Object.values(actions).entries()) {
        const more = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'habits.actions.more')[0]!
        await TestRenderer.act(() => (more.props.onPress as () => void)())
        const panel = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'menu')[0]!
        const layout = panel.props.onLayout as (event: Pick<LayoutChangeEvent, 'nativeEvent'>) => void
        await TestRenderer.act(() => layout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 396 } } }))
        const position = StyleSheet.flatten(panel.props.style as StyleProp<ViewStyle>)
        expect(position.top).toBe(8)
        expect(position.left).toBe(8)
        const scrollers = tree.root.findAllByType('ScrollView')
        expect(scrollers).toHaveLength(1)
        const scroller = scrollers[0]!
        expect(StyleSheet.flatten(scroller.props.style as StyleProp<ViewStyle>).maxHeight).toBe(380)
        const rows = scroller.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'menuitem')
        expect(rows.map((row) => row.findAll((node) => String(node.type) === 'Text')[0]!.props.children)).toEqual(expectedLabels)
        for (const row of rows) {
          const label = row.findAll((node) => String(node.type) === 'Text')[0]!
          expect(label.props.numberOfLines).toBe(fontScale === 2 ? undefined : 1)
          expect(label.props.maxFontSizeMultiplier).toBeUndefined()
        }
        await TestRenderer.act(() => (rows[index]!.props.onPress as () => void)())
        expect(handler).toHaveBeenCalledOnce()
        expect(tree.root.findAllByType('ScrollView')).toHaveLength(0)
      }
      expect(Object.values(actions).every((handler) => handler.mock.calls.length === 1)).toBe(true)
    } finally {
      await TestRenderer.act(() => tree.unmount())
      screenDimensions.mockRestore()
    }
  })

  it.each(cases)('replaces the $phase $presentation controls menu with a row and back', async ({ presentation, phase }) => {
    __setWindowDimensions({ width: presentation === 'sheet' ? 412 : 1280, height: 915, scale: 1, fontScale: 1 })
    let tree!: RenderedTree
    await TestRenderer.act(() => { tree = TestRenderer.create(<><PortalHost />
      <TodayControls />
      <HabitRow habit={createMockHabit({ title: 'Read' })} actions={{ onEdit: vi.fn(), onLongPressCard: vi.fn() }} />
    </>) as unknown as RenderedTree })
    const pendingDismissals: (() => void)[] = []
    const prepare = async (label: string) => {
      await TestRenderer.act(() => trigger(tree, label).props.onPress())
      expect(openMenus(tree)).toHaveLength(1)
      if (phase === 'open') return
      if (presentation === 'sheet') {
        const complete = tree.root.findAllByType(TrueSheet)[0]!.props.onDidDismiss
        pendingDismissals.push(complete)
        await TestRenderer.act(() => trigger(tree, 'common.close').props.onPress())
        expect(nativeDismiss).toHaveBeenCalled()
        expect(openMenus(tree)).toHaveLength(1)
        if (phase === 'reopened') await TestRenderer.act(() => complete())
      } else {
        await TestRenderer.act(() => { BackHandler.emitBackPress() })
        expect(openMenus(tree)).toHaveLength(0)
      }
      if (phase === 'reopened') await TestRenderer.act(() => trigger(tree, label).props.onPress())
    }
    try {
      await prepare('List options')
      await prepare('habits.actions.more')
      if (phase !== 'exiting') {
        expect(openMenus(tree)).toHaveLength(1)
        expect(openMenus(tree)[0]!.props.items.map((item: { id: string }) => item.id)).toEqual(['edit'])
      }
      await TestRenderer.act(() => trigger(tree, 'List options').props.onPress())
      expect(openMenus(tree)).toHaveLength(1)
      expect(openMenus(tree)[0]!.props.items.map((item: { id: string }) => item.id)).toContain('select')
      expect(JSON.stringify(tree.toJSON())).not.toContain('common.edit')
      expect(tree.root.findAllByType('Modal')).toHaveLength(0)
      for (const complete of pendingDismissals) await TestRenderer.act(() => complete())
      expect(openMenus(tree)).toHaveLength(1)
      expect(openMenus(tree)[0]!.props.items.map((item: { id: string }) => item.id)).toContain('select')
    } finally {
      await TestRenderer.act(() => tree.unmount())
    }
  })

  it.each(cases)('replaces the $phase $presentation row menu and releases an unmounted owner', async ({ presentation, phase }) => {
    __setWindowDimensions({ width: presentation === 'sheet' ? 412 : 1280, height: 915, scale: 1, fontScale: 1 })
    function Rows({ showFirst }: { showFirst: boolean }) {
      return <>
        {showFirst ? <HabitRow key="a" habit={createMockHabit({ id: 'a', title: 'Read' })} actions={{ onEdit: vi.fn(), onLongPressCard: vi.fn() }} /> : null}
        <HabitRow key="b" habit={createMockHabit({ id: 'b', title: 'Run' })} actions={{ onDelete: vi.fn(), onLongPressCard: vi.fn() }} />
        <HabitRow key="c" habit={createMockHabit({ id: 'c', title: 'Walk' })} actions={{ onDuplicate: vi.fn(), onLongPressCard: vi.fn() }} />
      </>
    }
    let tree!: RenderedTree
    await TestRenderer.act(() => { tree = TestRenderer.create(<><Rows showFirst /><PortalHost /></>) as unknown as RenderedTree })
    let pendingDismissal: (() => void) | undefined
    const triggers = () => tree.root.findAllByType('Pressable').filter((node) => node.props.accessibilityLabel === 'habits.actions.more')
    try {
      await TestRenderer.act(() => triggers()[0]!.props.onPress())
      if (phase !== 'open') {
        if (presentation === 'sheet') {
          pendingDismissal = tree.root.findAllByType(TrueSheet)[0]!.props.onDidDismiss
          await TestRenderer.act(() => trigger(tree, 'common.close').props.onPress())
          expect(nativeDismiss).toHaveBeenCalled()
          expect(openMenus(tree)).toHaveLength(1)
          if (phase === 'reopened') await TestRenderer.act(() => pendingDismissal?.())
        } else {
          await TestRenderer.act(() => { BackHandler.emitBackPress() })
          expect(openMenus(tree)).toHaveLength(0)
        }
        if (phase === 'reopened') await TestRenderer.act(() => triggers()[0]!.props.onPress())
      }
      await TestRenderer.act(() => triggers()[1]!.props.onPress())
      expect(openMenus(tree)).toHaveLength(1)
      expect(JSON.stringify(tree.toJSON())).toContain('habits.actions.delete')
      expect(JSON.stringify(tree.toJSON())).not.toContain('common.edit')
      await TestRenderer.act(() => tree.update(<><Rows showFirst={false} /><PortalHost /></>))
      await TestRenderer.act(() => triggers()[1]!.props.onPress())
      expect(openMenus(tree)).toHaveLength(1)
      expect(JSON.stringify(tree.toJSON())).toContain('habits.actions.duplicate')
      expect(JSON.stringify(tree.toJSON())).not.toContain('habits.actions.delete')
      await TestRenderer.act(() => pendingDismissal?.())
      expect(openMenus(tree)).toHaveLength(1)
    } finally {
      await TestRenderer.act(() => tree.unmount())
    }
  })

  it('keeps frequency choices open and resets options after native dismissal', async () => {
    __setWindowDimensions({ width: 1280, height: 915, scale: 1, fontScale: 1 })
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = TestRenderer.create(<><TodayControls /><PortalHost /></>) })
    try {
      const more = () => tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'List options')[0]!
      await TestRenderer.act(() => (more().props.onPress as () => void)())
      const frequency = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'menuitem' && node.findAll((child) => String(child.type) === 'Text' && child.props.children === 'habits.frequencyFilter').length > 0)[0]!
      await TestRenderer.act(() => (frequency.props.onPress as () => void)())
      expect(tree.root.findAll((node) => node.type === Menu.Content)[0]!.props.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'Day' })]))
      await TestRenderer.act(() => { BackHandler.emitBackPress() })
      await TestRenderer.act(() => (more().props.onPress as () => void)())
      expect(tree.root.findAll((node) => node.type === Menu.Content)[0]!.props.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'refresh' })]))
    } finally { await TestRenderer.act(() => tree.update(<></>)) }
  })

  it('ignores native dismissal from a replaced sheet after the same row reopens', async () => {
    __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
    let tree!: RenderedTree
    await TestRenderer.act(() => { tree = TestRenderer.create(<><PortalHost />
      <TodayControls />
      <HabitRow habit={createMockHabit({ title: 'Read' })} actions={{ onEdit: vi.fn(), onLongPressCard: vi.fn() }} />
    </>) as unknown as RenderedTree })
    try {
      await TestRenderer.act(() => trigger(tree, 'habits.actions.more').props.onPress())
      const oldDismissal = tree.root.findAllByType(TrueSheet)[0]!.props.onDidDismiss
      await TestRenderer.act(() => trigger(tree, 'common.close').props.onPress())
      expect(nativeDismiss).toHaveBeenCalledOnce()
      expect(openMenus(tree)).toHaveLength(1)
      await TestRenderer.act(() => trigger(tree, 'List options').props.onPress())
      await TestRenderer.act(() => trigger(tree, 'habits.actions.more').props.onPress())
      await TestRenderer.act(() => oldDismissal())
      expect(openMenus(tree)).toHaveLength(1)
      expect(JSON.stringify(tree.toJSON())).toContain('common.edit')
      await TestRenderer.act(() => trigger(tree, 'List options').props.onPress())
      expect(openMenus(tree)).toHaveLength(1)
      expect(JSON.stringify(tree.toJSON())).not.toContain('common.edit')
    } finally {
      await TestRenderer.act(() => tree.unmount())
    }
  })

})
