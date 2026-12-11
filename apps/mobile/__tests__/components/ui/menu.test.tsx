import { sheetHeaderView } from '../../support/sheet-header'
import { PersonalText } from '@/components/ui/personal-text'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import React from 'react'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { Icon } from '@/components/ui/icon'
import { createTokensV2 } from '@/lib/theme'
import { AccessibilityInfo, findNodeHandle, StyleSheet, Text, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TrueSheet } from '@lodev09/react-native-true-sheet'
import { PortalHost } from '@rn-primitives/portal'
import * as Menu from '@/components/ui/dropdown-menu'
import { HabitRow } from '@/components/habits/habit-row'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HABIT_CREATE_OVERLAY_ID } from '@orbit/shared/utils'
import { HabitCreateFrame } from '@/components/habits/habit-create-frame'
import { OverlayHost } from '@/components/ui/overlay-host'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { Composer } from '@/components/shell/composer'
import { BackHandler, __focusHost, __getFocusedNativeTag, __setTouchMode, __setWindowDimensions } from '@/test-mocks/react-native'
import { Checkbox } from '@/components/ui/icons'
import { useUIStore } from '@/stores/ui-store'
import { withFocusProvenance } from '@/__tests__/support/focus-provenance'
import { deliverTitleLines } from '@/__tests__/support/sheet-title-layout'
import en from '@orbit/shared/i18n/en.json'

const theme = vi.hoisted<{ mode: 'dark' | 'light' }>(() => ({ mode: 'dark' }))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'orange', currentTheme: theme.mode }),
}))

vi.unmock('@/components/ui/sheet')
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))

vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: class TrueSheet extends React.Component<{ children?: React.ReactNode; footer?: React.ReactNode }> {
    present = vi.fn(() => Promise.resolve())
    dismiss = vi.fn(() => Promise.resolve())
    render() {
      return <>{this.props.children}{this.props.footer}</>
    }
  },
}))

const TestRenderer = require('react-test-renderer')

afterEach(() => __setWindowDimensions({ width: 412, height: 900, scale: 1, fontScale: 1 }))

const items = [
  { id: 'delete', label: 'Delete', destructive: true },
  { id: 'edit', label: 'Edit' },
] as const

function menuItemLabels(tree: any): string[] {
  return tree.root
    .findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityRole === 'menuitem')
    .map((node: any) => node.findByType('Text').props.children)
}

describe('Menu (mobile)', () => {
  it.each([en, ptBR].flatMap(messages => (['anchored', 'sheet'] as const).flatMap(presentation => [1, 2].map(fontScale => ({ messages, presentation, fontScale })))))(
    'shows an Astra action label with sibling row treatment in $presentation at font scale $fontScale',
    async ({ messages, presentation, fontScale }) => {
      __setWindowDimensions({ width: 480, height: 900, scale: 1, fontScale })
      const onSelect = vi.fn()
      const label = messages.habits.actions.rescheduleAstra
      let tree!: ReactTestRenderer
      await TestRenderer.act(() => { tree = TestRenderer.create(<><PortalHost /><Menu.Root open><Menu.Trigger accessibilityLabel="Menu trigger" />
        <Menu.Content presentation={presentation} title="Actions" onSelect={onSelect} items={[
          { id: 'edit', label: messages.common.edit, icon: 'pencil' },
          { id: 'reschedule', label, icon: 'astra' },
        ]} />
      </Menu.Root></>) })
      try {
        const rows = tree.root.findAll(node => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'menuitem')
        const sibling = rows[0]!
        const action = rows[1]!
        expect(action.findAll(node => String(node.type) === 'Text').map(node => node.props.children)).toEqual([label])
        expect(action.props.accessibilityLabel).toBeUndefined()
        expect(action.findAll(node => node.type === Icon).map(node => node.props.name)).toEqual(['astra'])
        const actionStyle = action.props.style as (state: { pressed: boolean }) => StyleProp<ViewStyle>
        const siblingStyle = sibling.props.style as (state: { pressed: boolean }) => StyleProp<ViewStyle>
        for (const pressed of [false, true]) {
          expect(StyleSheet.flatten(actionStyle({ pressed }))).toEqual(StyleSheet.flatten(siblingStyle({ pressed })))
        }
        await TestRenderer.act(() => (action.props.onPress as () => void)())
        if (presentation === 'sheet') {
          expect(onSelect).not.toHaveBeenCalled()
          const sheet = tree.root.findAll(node => node.type === TrueSheet)[0]!
          await TestRenderer.act(() => (sheet.props.onDidDismiss as () => void)())
        }
        expect(onSelect).toHaveBeenCalledExactlyOnceWith('reschedule')
      } finally { await TestRenderer.act(() => tree.update(<></>)) }
    },
  )

  it('focuses Cancel after a destructive confirmation is presented', async () => {
    let tree!: ReactTestRenderer
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ConfirmSheet open destructive title="Delete" message="Clear alerts" confirmLabel="Delete" onCancel={vi.fn()} onConfirm={vi.fn()} />)
    })
    try {
      const sheet = tree.root.findAll((node) => node.type === TrueSheet)[0]!
      await TestRenderer.act(() => {
        const onDidPresent = sheet.props.onDidPresent
        if (typeof onDidPresent === 'function') onDidPresent({ nativeEvent: { index: 0, position: 400, detent: 1 } })
      })
      const cancel = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.testID === 'button-ghost-sm')[0]!
      expect(__getFocusedNativeTag()).toBe(cancel.props.__nativeTag)
    } finally { await TestRenderer.act(() => tree.update(<></>)) }
  })
  it('discloses the full name from a real habit row menu without an edit action', async () => {
    __setWindowDimensions({ width: 320, height: 900, scale: 1, fontScale: 2 })
    const title = 'Ler um capítulo inteiro do livro de história antes de dormir e anotar as ideias para conversar com meus amigos amanhã cedo.'
    const onDelete = vi.fn()
    let tree!: ReactTestRenderer
    let header!: ReactTestRenderer
    await TestRenderer.act(() => { tree = TestRenderer.create(<HabitRow habit={createMockHabit({ title })} actions={{ onDelete }} />) })
    const more = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'habits.actions.more')[0]!
    await TestRenderer.act(() => (more.props.onPress as () => void)())
    const sheet = tree.root.findAll((node) => node.type === TrueSheet)[0]!
    try {
      await TestRenderer.act(() => { header = TestRenderer.create(sheet.props.header) })
      await TestRenderer.act(() => deliverTitleLines(header, ['Ler um capítulo inteiro ', 'do livro de história ', title.slice('Ler um capítulo inteiro do livro de história '.length)]))
      await TestRenderer.act(() => header.update(sheet.props.header as React.ReactElement))
      const titleButton = header.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === title)[0]!
      expect(titleButton.findAll((node) => node.type === PersonalText)).toHaveLength(1)
      await TestRenderer.act(() => (titleButton.props.onPress as () => void)())
      const fullTitle = sheet.findAll((node) => node.type === Text && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.children === title)[0]!
      expect(fullTitle.props.numberOfLines).toBe(1)
      expect(fullTitle.props.selectable).toBe(true)
      expect(menuItemLabels(tree)).toContain('habits.actions.delete')
      expect(onDelete).not.toHaveBeenCalled()
    } finally { await TestRenderer.act(() => { header.update(<></>); tree.update(<></>) }) }
  })

  it('discloses the original typed title even when a short heading is supplied', async () => {
    const title = 'Ler um capítulo inteiro do livro de história antes de dormir'
    let tree!: ReactTestRenderer
    let header!: ReactTestRenderer
    await TestRenderer.act(() => { tree = TestRenderer.create(<><PortalHost /><Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content presentation="sheet" title={title} shortTitle="Ler" titleMode="typed" items={[{ id: 'edit', label: 'Edit' }]}  /></Menu.Root></>) })
    const sheet = tree.root.findAll((node) => node.type === TrueSheet)[0]!
    try {
      await TestRenderer.act(() => { header = TestRenderer.create(sheet.props.header) })
      await TestRenderer.act(() => deliverTitleLines(header, ['Ler um capítulo inteiro ', 'do livro de história ', 'antes de dormir']))
      await TestRenderer.act(() => header.update(sheet.props.header as React.ReactElement))
      const trigger = header.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === title)[0]!
      expect(trigger.props.accessibilityLabel).toBe(title)
      await TestRenderer.act(() => (trigger.props.onPress as () => void)())
      expect(sheet.findAll((node) => node.type === Text && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.children === title)).toHaveLength(1)
    } finally { await TestRenderer.act(() => { header.update(<></>); tree.update(<></>) }) }
  })

  it('renders a fitting typed sheet title without an expand control', async () => {
    const title = 'Ler um capítulo'
    let tree!: ReactTestRenderer
    let header!: ReactTestRenderer
    await TestRenderer.act(() => { tree = TestRenderer.create(<><PortalHost /><Menu.Root open><Menu.Trigger accessibilityLabel="Menu trigger" />
      <Menu.Content presentation="sheet" title={title} shortTitle="Ler" titleMode="typed" items={items} />
    </Menu.Root></>) })
    const sheet = tree.root.findAll((node) => node.type === TrueSheet)[0]!
    try {
      await TestRenderer.act(() => { header = TestRenderer.create(sheet.props.header) })
      await TestRenderer.act(() => deliverTitleLines(header, [title]))
      await TestRenderer.act(() => header.update(sheet.props.header as React.ReactElement))
      expect(header.root.findAll((node) => node.type === PersonalText)[0]!.props.children).toBe(title)
      expect(header.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === title)).toHaveLength(0)
    } finally { await TestRenderer.act(() => { header.update(<></>); tree.update(<></>) }) }
  })

  it('renders one trailing action row through the real confirmation sheet', async () => {
    let tree!: ReactTestRenderer
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ConfirmSheet open destructive title="Delete" message="Clear alerts"
        confirmLabel="Delete" onCancel={vi.fn()} onConfirm={vi.fn()} />)
    })
    try {
      const rows = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && node.props.testID === 'action-row')
      expect(rows).toHaveLength(1)
      expect(StyleSheet.flatten(rows[0]!.props.style)).toMatchObject({ justifyContent: 'flex-end', gap: 12 })
    } finally { await TestRenderer.act(() => tree.update(<></>)) }
  })
  it.each((['dark', 'light'] as const).flatMap((mode) =>
    (['sheet', 'anchored'] as const).map((presentation) => ({ mode, presentation }))))(
    'keeps danger colours and changes only fill when pressed in $mode $presentation',
    async ({ mode, presentation }) => {
      theme.mode = mode
      const tokens = createTokensV2('orange', mode)
      let tree!: ReactTestRenderer
      await TestRenderer.act(async () => {
        const menuPresentation = presentation === 'sheet'
          ? { presentation: 'sheet' as const }
          : { presentation: 'anchored' as const, anchorRef: React.createRef() }
        tree = TestRenderer.create(<><PortalHost /><Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content {...menuPresentation} items={[
          { id: 'delete', label: 'Delete', icon: 'trash', destructive: true },
          { id: 'disabled', label: 'Unavailable', icon: 'trash', destructive: true, disabled: true },
        ]}  /></Menu.Root></>)
        await Promise.resolve()
      })
      const rows = tree.root.findAll((node: ReactTestInstance) =>
        String(node.type) === 'Pressable' && node.props.accessibilityRole === 'menuitem')
      const remove = rows[0]!
      expect(remove.findAll((node) => node.type === Icon)[0]!.props.color).toBe(tokens.statusBad)
      expect(StyleSheet.flatten(remove.findAll((node) => node.type === Text)[0]!.props.style as StyleProp<TextStyle>).color).toBe(tokens.statusBadText)
      const rowStyle = remove.props.style as (state: { pressed: boolean }) => StyleProp<ViewStyle>
      const resting = StyleSheet.flatten(rowStyle({ pressed: false }))
      const pressed = StyleSheet.flatten(rowStyle({ pressed: true }))
      expect(pressed).toEqual({ ...resting, backgroundColor: tokens.bgHover })
      expect(rows[1]!.props.disabled).toBe(true)
      expect(rows[1]!.props['aria-disabled']).toBe(true)
      await TestRenderer.act(() => tree.update(<></>))
      theme.mode = 'dark'
    },
  )

  it('names the native menu sheet after the trigger while showing a short heading', async () => {
    let tree!: ReactTestRenderer
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<><PortalHost /><Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content title="List options" shortTitle="Options" items={items}  /></Menu.Root></>)
      await Promise.resolve()
    })
    const header = sheetHeaderView(tree.root.findAll((node: ReactTestInstance) => node.type === TrueSheet)[0]!.props.header as React.ReactElement) as React.ReactElement<{
      accessibilityLabel?: string
      children: React.ReactElement<{ accessibilityLabel?: string; children?: React.ReactNode }>[]
    }>
    expect(header.props.accessibilityLabel).toBe('List options')
    expect(header.props.children[0]!.props.accessibilityLabel).toBe('List options')
    expect(header.props.children[0]!.props.children).toBe('Options')
    await TestRenderer.act(() => tree.update(<></>))
  })

  it.each([true, false])('announces a checked menu row as %s', async (checked) => {
    let tree!: ReactTestRenderer
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<><PortalHost /><Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content items={[{ id: 'recurring', label: 'Recurring habits', checked }]}  /></Menu.Root></>)
      await Promise.resolve()
    })
    const rows = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.props.accessibilityState).toEqual({ disabled: false, checked })
    expect(rows[0]!.props.role).toBe('checkbox')
    expect(rows[0]!.props['aria-checked']).toBe(checked)
    await TestRenderer.act(() => tree.update(<></>))
  })

  it('allows the full recurring label to grow at 200% text with a first-line check', async () => {
    __setWindowDimensions({ width: 320, height: 900, scale: 1, fontScale: 2 })
    let tree!: ReactTestRenderer
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<><PortalHost /><Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content items={[{ id: 'repeat', label: 'Mostrar hábitos que se repetem', checked: true }]}  /></Menu.Root></>)
    })
    const label = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === 'Mostrar hábitos que se repetem')[0]!
    expect(label.props.numberOfLines).toBeUndefined()
    const row = tree.root.findAll((node) => String(node.type) === 'Pressable' && (node.props.accessibilityState as { checked?: boolean } | undefined)?.checked === true)[0]!
    expect(StyleSheet.flatten((row.props.style as (state: { pressed: boolean }) => StyleProp<ViewStyle>)({ pressed: false })).alignItems).toBe('flex-start')
    await TestRenderer.act(() => tree.update(<></>))
    __setWindowDimensions({ width: 412, height: 900, scale: 1, fontScale: 1 })
  })

  it('matches menu icon stroke to medium-weight labels', async () => {
    let tree: any
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<><PortalHost /><Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content title="List options" items={[{ id: 'select', label: 'Select', icon: 'checkbox' }]}  /></Menu.Root></>)
      await Promise.resolve()
    })
    expect(tree.root.findByType(Checkbox).props.strokeWidth).toBe(2)
    await TestRenderer.act(() => tree.update(<></>))
  })

  it('opens through the root portal without a native modal', async () => {
    __setWindowDimensions({ width: 1280, height: 900, scale: 1, fontScale: 1 })
    let tree!: ReactTestRenderer
    await TestRenderer.act(() => { tree = TestRenderer.create(<><HabitRow habit={createMockHabit({ title: 'Read' })} actions={{ onEdit: vi.fn() }} /><PortalHost /></>) })
    try {
      const more = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'habits.actions.more')[0]!
      await TestRenderer.act(() => (more.props.onPress as () => void)())
      expect(tree.root.findAll((node) => String(node.type) === 'Modal')).toHaveLength(0)
      expect(menuItemLabels(tree)).toContain('common.edit')
    } finally { await TestRenderer.act(() => tree.update(<></>)) }
  })

  it('keeps the active habit creation screen reachable while its overlay reservation is registered', async () => {
    let tree!: ReactTestRenderer
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<OverlayHost><HabitCreateFrame open presentation="screen" fromConversation={false} leaving={false} title="Create"><Text>Active form</Text></HabitCreateFrame></OverlayHost>)
    })
    try {
      expect(useUIStore.getState().openOverlayIds).toContain(HABIT_CREATE_OVERLAY_ID)
      const background = tree.root.findAll((node) => String(node.type) === 'View' && node.findAll((child) => child.type === Text && child.props.children === 'Active form').length > 0)[0]!
      expect(background.props.pointerEvents).not.toBe('none')
      expect(background.props.importantForAccessibility).not.toBe('no-hide-descendants')
    } finally { await TestRenderer.act(() => tree.update(<></>)) }
  })

  it('isolates the portalled Android menu from background touch and accessibility until dismissal', async () => {
    let tree!: ReactTestRenderer
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<OverlayHost><Menu.Root><Menu.Trigger accessibilityLabel="Actions" /><Menu.Content presentation="anchored" title="Actions" items={items} /></Menu.Root><Text>Background</Text></OverlayHost>)
    })
    try {
      const background = () => tree.root.findAll((node) => String(node.type) === 'View' && node.findAll((child) => child.type === Text && child.props.children === 'Background').length > 0)
      expect(background().some((node) => node.props.importantForAccessibility === 'no-hide-descendants')).toBe(false)
      const trigger = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Actions')[0]!
      await TestRenderer.act(() => (trigger.props.onPress as () => void)())
      expect(menuItemLabels(tree)).toEqual(['Edit', 'Delete'])
      expect(background().some((node) => node.props.importantForAccessibility === 'no-hide-descendants' && node.props.pointerEvents === 'none')).toBe(true)
      const panel = tree.root.findAll((node) => String(node.type) === 'View' && node.props.accessibilityViewIsModal === true)[0]!
      expect(panel).toBeDefined()
      expect(panel.props.importantForAccessibility).not.toBe('no-hide-descendants')
      expect(panel.findAll((node) => node.props.children === 'Background')).toHaveLength(0)
      await TestRenderer.act(() => BackHandler.emitBackPress())
      expect(menuItemLabels(tree)).toEqual([])
      expect(background().some((node) => node.props.importantForAccessibility === 'no-hide-descendants' || node.props.pointerEvents === 'none')).toBe(false)
    } finally { await TestRenderer.act(() => tree.update(<></>)) }
  })

  it('uses a sheet at 412 and keeps the destructive item last', async () => {
    let tree: any
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<><PortalHost /><Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content title="Habit actions" items={items}  /></Menu.Root></>)
      await Promise.resolve()
    })
    expect(menuItemLabels(tree)).toEqual(['Edit', 'Delete'])
    const rows = tree.root.findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityRole === 'menuitem')
    expect(rows.map((row: any) => StyleSheet.flatten(row.props.style({ pressed: false })).minHeight)).toEqual([56, 56])
    expect(rows.map((row: any) => StyleSheet.flatten(row.props.style({ pressed: false })).height)).toEqual([undefined, undefined])
    expect(tree.root.findAllByType('ScrollView')).toHaveLength(1)
    const sheet = tree.root.findAll((node: any) => node.type === TrueSheet)[0]
    if (!sheet) throw new Error('Sheet presentation did not render its native backdrop')
    expect(sheet.props.dimmed).toBe(true)
    await TestRenderer.act(() => tree.update(<></>))
  })

  it('uses the anchored presentation when explicitly selected and reports one id', async () => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    const anchorRef = {
      current: {
        measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) =>
          callback(100, 100, 44, 44),
      },
    }
    let tree: any
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(
        <><PortalHost /><Menu.Root open={true} onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content

          presentation="anchored"

          items={items}
          onSelect={onSelect}

         /></Menu.Root></>,
      )
      await Promise.resolve()
    })
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
    const wideRows = tree.root.findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityRole === 'menuitem')
    expect(wideRows.map((row: any) => StyleSheet.flatten(row.props.style({ pressed: false })).minHeight)).toEqual([48, 48])
    expect(wideRows.map((row: any) => StyleSheet.flatten(row.props.style({ pressed: false })).height)).toEqual([undefined, undefined])

    const edit = tree.root
      .findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityRole === 'menuitem')
      .find((node: any) => node.findByType('Text').props.children === 'Edit')
    TestRenderer.act(() => edit.props.onPress())
    expect(onSelect).toHaveBeenCalledWith('edit')
    expect(onSelect.mock.calls[0]).toHaveLength(1)
    expect(onClose).toHaveBeenCalledTimes(1)
    const catcher = tree.root.findAll((node: any) => (
      node.type === 'Pressable' && node.props.accessibilityElementsHidden === true
    ))[0]
    if (!catcher) throw new Error('Anchored menu catcher did not render')
    expect(StyleSheet.flatten(catcher.props.style).backgroundColor).toBe('transparent')
    await TestRenderer.act(() => tree.update(<></>))
    expect(useUIStore.getState().openOverlayIds).toHaveLength(0)
  })
  it('returns focus after Back dismissal and lets the next Back reach navigation before focus restoration', async () => {
    vi.useFakeTimers()
    const focus = vi.spyOn(AccessibilityInfo, 'setAccessibilityFocus')
    const navigateBack = vi.fn(() => true)
    const navigation = BackHandler.addEventListener('hardwareBackPress', navigateBack)
    const triggerRef = React.createRef<import('@rn-primitives/dropdown-menu').TriggerRef>()
    let tree!: ReactTestRenderer
    try {
      await TestRenderer.act(() => { tree = TestRenderer.create(<><Menu.Root><Menu.Trigger ref={triggerRef} accessibilityLabel="Actions" /><Menu.Content title="Actions" presentation="anchored" items={items} /></Menu.Root><PortalHost /></>) })
      const trigger = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Actions')[0]!
      await TestRenderer.act(() => (trigger.props.onPress as () => void)())
      await TestRenderer.act(() => vi.advanceTimersByTime(60))
      expect(menuItemLabels(tree)).toEqual(['Edit', 'Delete'])
      expect(focus).toHaveBeenCalled()
      focus.mockClear()
      await TestRenderer.act(() => { expect(BackHandler.emitBackPress()).toBe(true) })
      expect(navigateBack).not.toHaveBeenCalled()
      expect(menuItemLabels(tree)).toEqual([])
      await TestRenderer.act(() => { expect(BackHandler.emitBackPress()).toBe(true) })
      expect(navigateBack).toHaveBeenCalledOnce()
      await TestRenderer.act(() => vi.advanceTimersByTime(60))
      expect(menuItemLabels(tree)).toEqual([])
      expect(focus).toHaveBeenCalledWith(findNodeHandle(triggerRef.current))
    } finally {
      await TestRenderer.act(() => tree.update(<></>))
      navigation.remove()
      vi.useRealTimers()
      focus.mockRestore()
    }
  })

  it('keeps keyboard focus on Send after the wide composer menu closes and accessibility restoration settles', async () => {
    vi.useFakeTimers()
    __setWindowDimensions({ width: 1280, height: 900, scale: 1, fontScale: 1 })
    __setTouchMode(false)
    let tree!: ReactTestRenderer
    try {
      await TestRenderer.act(() => {
        tree = TestRenderer.create(withFocusProvenance(<OverlayHost>
          <Composer state="idle" value="Keep this draft" onChangeValue={vi.fn()} onSend={vi.fn()} suggestions={[]}
            words={en.shell.composer} onAttachFile={vi.fn()}
            attachWords={{ ...en.shell.composer.attach, remove: name => name }} />
        </OverlayHost>))
      })
      const trigger = tree.root.findAll(node => String(node.type) === 'Pressable' && node.props.accessibilityLabel === en.shell.composer.actions)[0]!
      const send = tree.root.findAll(node => String(node.type) === 'Pressable' && node.props.testID === 'composer-send-accent')[0]!
      const triggerTag = trigger.props.__nativeTag as number
      const sendTag = send.props.__nativeTag as number
      await TestRenderer.act(() => { __focusHost(triggerTag); (trigger.props.onPress as () => void)() })
      await TestRenderer.act(() => vi.advanceTimersByTime(60))
      expect(menuItemLabels(tree)).toEqual([en.shell.composer.attach.file])
      await TestRenderer.act(() => { expect(BackHandler.emitBackPress()).toBe(true) })
      expect(menuItemLabels(tree)).toEqual([])
      await TestRenderer.act(() => __focusHost(sendTag))
      expect(__getFocusedNativeTag()).toBe(sendTag)
      await TestRenderer.act(() => vi.runOnlyPendingTimers())
      expect(tree.root.findAll(node => String(node.type) === 'Pressable' && node.props.testID === 'composer-send-accent')[0]).toBe(send)
      expect(__getFocusedNativeTag()).toBe(sendTag)
      expect(tree.root.findAll(node => String(node.type) === 'TextInput')[0]!.props.value).toBe('Keep this draft')
    } finally {
      await TestRenderer.act(() => tree.update(<></>))
      vi.useRealTimers()
      __setTouchMode(true)
    }
  })

})
