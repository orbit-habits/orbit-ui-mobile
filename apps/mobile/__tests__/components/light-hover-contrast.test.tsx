import type { ReactElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { controlStyle } from '@/__tests__/support/press-feedback'
import { contrastOnSurface, controlContrast } from '@orbit/shared/__tests__/contrast'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { neutralColors } from '@orbit/shared/theme'
import { HabitRow } from '@/components/habits/habit-row'
import { DayCell } from '@/components/dates/day-cell'
import { CheckRow } from '@/components/ui/check-row'
import { ListRow } from '@/components/ui/list-row'
import { ChevronDown } from '@/components/ui/icons'
import { SettingsGroup } from '@/components/ui/settings-group'
import * as Menu from '@/components/ui/dropdown-menu'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { DestinationIcon } from '@/components/navigation/destination-icon'
import { createTokensV2 } from '@/lib/theme'
import { SearchResult } from '@/components/search/search-results'

const themeMock = vi.hoisted((): { currentTheme: 'light' | 'dark' } => ({ currentTheme: 'light' }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'orange', currentTheme: themeMock.currentTheme }),
}))

const cases: { name: string; role: string; element: ReactElement; unfilled?: true }[] = [
  { name: 'checked row', role: 'checkbox', element: <CheckRow label="Checked" checked description="Description" value="Value" onChange={vi.fn()} /> },
  { name: 'row error', role: 'checkbox', element: <CheckRow label="Checked" checked error="Error" onChange={vi.fn()} /> },
  { name: 'personal row error', role: 'button', element: <CheckRow label="Personal" textMode="personal" onOpenLabel={vi.fn()} checked error="Error" value="Value" onChange={vi.fn()} /> },
  { name: 'list row', unfilled: true, role: 'button', element: <ListRow title="Delete" danger description="Description" value="Value" onClick={vi.fn()} /> },
  { name: 'settings row', unfilled: true, role: 'button', element: <ListRow textMode="label" title="Delete" danger description="Description" value="Value" onClick={vi.fn()} /> },
  { name: 'settings group row', unfilled: true, role: 'button', element: <ListRow textMode="label" title="Preferences" description="Value" onClick={vi.fn()} /> },
  { name: 'settings group value', unfilled: true, role: 'button', element: <SettingsGroup>{[{ label: 'Preferences', value: 'Value', onClick: vi.fn() }].map((item: { label: string; value?: string; trailing?: React.ReactNode; onClick?: () => void }, index) => <ListRow key={index} title={item.label} value={item.value} trailing={item.trailing} readOnly={!item.onClick} onClick={item.onClick} />)}</SettingsGroup> },
  { name: 'search match', unfilled: true, role: 'button', element: <SearchResult habit={createMockHabit({ title: 'Walking', emoji: '' })} query="Walk" onOpen={vi.fn()} /> },
  { name: 'menu edit', unfilled: true, role: 'menuitem', element: <Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content presentation="sheet" items={[{ id: 'edit', label: 'Edit' }]}  /></Menu.Root> },
  { name: 'menu delete', unfilled: true, role: 'menuitem', element: <Menu.Root open={true}><Menu.Trigger accessibilityLabel="Menu trigger" /><Menu.Content presentation="sheet" items={[{ id: 'delete', label: 'Delete', destructive: true }]}  /></Menu.Root> },
]

function isShownText(node: ReactTestInstance) {
  return String(node.type) === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants'
}

function pressedFill(control: ReactTestInstance): string {
  const painted = control.findAll((node) => String(node.type) === 'View' && (node.props['data-press-fill'] !== undefined || node.props['data-slot'] === 'list-row-fill'))[0] ?? control
  return controlStyle(painted, true).backgroundColor as string
}

describe('light hover text on Android', () => {
  it.each((['light', 'dark'] as const).flatMap((mode) => ([undefined, 'column'] as const).map((placement) => ({ mode, placement }))))('keeps disabled ListRow chevrons visible in $mode with $placement placement', async ({ mode, placement }) => {
    themeMock.currentTheme = mode
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<ListRow title="Preferences" placement={placement} expanded={false} disabled onClick={vi.fn()} />) })
    try {
      const control = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'button')[0]!
      expect(control.props.disabled).toBe(true)
      const slot = control.findAll((node) => String(node.type) === 'View' && node.props['data-slot'] === 'list-row-chevron')[0]!
      expect(slot.props.importantForAccessibility).toBe('no-hide-descendants')
      const icon = slot.findAll((node) => node.type === ChevronDown)[0]!
      let opacity = 1
      const ancestors = tree.root.findAll((node) => typeof node.type === 'string' && node.findAll((child) => child === icon).length > 0)
      for (const node of ancestors) opacity *= Number(StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>).opacity ?? 1)
      const tokens = createTokensV2('orange', mode)
      expect(opacity).toBe(0.5)
      for (const surface of [tokens.bg, tokens.bgElev, tokens.bgCard, tokens.bgWell]) {
        expect(controlContrast(icon.props.color as string, 'rgba(0,0,0,0)', [tokens.bg, surface], opacity).graphic, surface).toBeGreaterThanOrEqual(3)
      }
    } finally {
      await act(() => tree.update(<></>))
      themeMock.currentTheme = 'light'
    }
  })

  it.each([
    { name: 'partial day', element: <DayCell day={16} done={1} scheduled={2} words={{ none: 'Empty', partial: 'Partial', full: 'Done', notScheduled: 'Not scheduled', of: 'of', today: 'Today', readOnly: 'Read only' }} loggable onPress={() => {}} /> },
  ])('keeps the $name track neutral at rest and on press', async ({ element }) => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(element) })
    const trackColor = () => String(tree.root.findAll((node) => String(node.type) === 'Circle')[0]!.props.stroke)
    try {
      const resting = trackColor()
      expect(resting).toBe(neutralColors.light.trackEmpty)
      const control = tree.root.findAll((node) => String(node.type) === 'Pressable')[0]!
      await act(() => { (control.props.onPressIn as (() => void) | undefined)?.() })
      expect(trackColor()).toBe(resting)
      for (const surface of [neutralColors.light.bg, neutralColors.light.bgCard]) {
        expect(contrastOnSurface(trackColor(), [surface])).toBeGreaterThanOrEqual(3)
        expect(contrastOnSurface(trackColor(), [surface, neutralColors.light.bgHover])).toBeGreaterThanOrEqual(3)
      }
      await act(() => { (control.props.onPressOut as (() => void) | undefined)?.() })
      expect(trackColor()).toBe(resting)
    } finally { await act(() => { tree.update(<></>) }) }
  })

  it.each(cases)('keeps every text on $name above the floor', async ({ element, role, name, unfilled }) => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(element) })
    try {
      let control = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === role)[0]!
      expect(control).toBeDefined()
      const textOwner = () => name === 'personal row error'
        ? tree.root.findAll((node) => String(node.type) === 'View' && node.props['data-slot'] === 'list-row-body')[0]!
        : control
      const restingColors = textOwner().findAll(isShownText)
        .map((label) => StyleSheet.flatten(label.props.style as StyleProp<TextStyle>).color)
      await act(() => { (control.props.onPressIn as (() => void) | undefined)?.() })
      control = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === role)[0]!
      const pressedColors = textOwner().findAll(isShownText)
        .map((label) => StyleSheet.flatten(label.props.style as StyleProp<TextStyle>).color)
      expect(pressedColors).toHaveLength(restingColors.length)
      pressedColors.forEach((color, index) => {
        const resting = restingColors[index]
        expect([resting, resting === neutralColors.light.fg3 ? neutralColors.light.fg2 : resting]).toContain(color)
      })
      const fill = pressedFill(control)
      expect(fill, unfilled ? 'DESIGN.md: no fill touches its content, the press scales the row' : 'a check row presses to the hover fill').toBe(unfilled ? undefined : neutralColors.light.bgHover)
      for (const surface of [neutralColors.light.bg, neutralColors.light.bgElev]) {
        const behind = unfilled ? [surface] : [surface, fill]
        if (!unfilled) expect(contrastOnSurface(surface, behind)).toBeGreaterThanOrEqual(1.25)
        const text = textOwner().findAll(isShownText)
        expect(text.length).toBeGreaterThan(0)
        for (const label of text) {
          const color = StyleSheet.flatten(label.props.style as StyleProp<TextStyle>).color as string
          expect(contrastOnSurface(color, behind)).toBeGreaterThanOrEqual(4.5)
        }
      }
      await act(() => { (control.props.onPressOut as (() => void) | undefined)?.() })
    } finally {
      await act(() => { tree.update(<></>) })
    }
  })
})

describe('habit title contrast on Android', () => {
  it.each((['light', 'dark'] as const).flatMap((mode) =>
    ([0, 1] as const).map((depth) => ({ mode, depth })),
  ))('keeps the title readable at rest and on press in $mode, depth=$depth', async ({ mode, depth }) => {
    themeMock.currentTheme = mode
    const colors = neutralColors[mode]
    let tree!: ReactTestRenderer
    await act(() => {
      tree = create(<View style={{ backgroundColor: colors.bg }}>
        <HabitRow habit={createMockHabit({ title: 'Walking', emoji: '' })} depth={depth} />
      </View>)
    })
    const body = () => tree.root.findAll((node) => String(node.type) === 'Pressable' && typeof node.props.onPressIn === 'function')[0]!
    const measure = () => {
      const title = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === 'Walking')[0]!
      const row = tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'habit-row')[0]!
      return {
        color: StyleSheet.flatten(title.props.style as StyleProp<TextStyle>).color as string,
        row: StyleSheet.flatten(row.props.style as StyleProp<ViewStyle>).backgroundColor as string,
      }
    }
    try {
      const resting = measure()
      expect(resting.color).toBe(depth === 0 ? colors.fg1 : colors.fg2)
      expect(contrastOnSurface(resting.color, [colors.bg])).toBeGreaterThanOrEqual(4.5)
      await act(() => { (body().props.onPressIn as () => void)() })
      const pressed = measure()
      expect(pressed.row).toBe(colors.bgHover)
      expect(pressed.color).toBe(resting.color)
      expect(contrastOnSurface(pressed.color, [colors.bg, pressed.row])).toBeGreaterThanOrEqual(4.5)
      await act(() => { (body().props.onPressOut as () => void)() })
      expect(measure()).toEqual(resting)
    } finally {
      await act(() => { tree.update(<></>) })
      themeMock.currentTheme = 'light'
    }
  })
})

describe('tab bar contrast on Android', () => {
  it.each((['light', 'dark'] as const).flatMap((mode) =>
    [true, false].map((active) => ({ mode, active })),
  ))('keeps the icon and the current dot readable in $mode, active=$active, and the press changes no color', async ({ mode, active }) => {
    themeMock.currentTheme = mode
    const tokens = createTokensV2('orange', mode)
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<BottomTabBar label="Navigation" activeId={active ? 'hoje' : 'other'}
      items={[{ id: 'hoje', label: 'Hoje', icon: ({ active: current }: { active: boolean }) => <DestinationIcon destination="hoje" active={current} /> }]}
      onSelect={vi.fn()} />) })
    const tab = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'tab')[0]!
    const measure = () => {
      const dot = tab().findAll((node) => typeof node.type === 'string' && node.props.testID === 'tab-dot-hoje')[0]
      const icon = tab().findAll((node) => typeof node.props.color === 'string' && typeof node.props.size === 'number')[0]!
      return {
        dot: dot ? StyleSheet.flatten(dot.props.style as StyleProp<ViewStyle>).backgroundColor : undefined,
        icon: icon.props.color as string,
        fill: StyleSheet.flatten(tab().props.style as StyleProp<ViewStyle>).backgroundColor,
      }
    }
    try {
      const resting = measure()
      expect(resting.fill).toBeUndefined()
      expect(resting.icon).toBe(active ? tokens.fg1 : tokens.fg3)
      expect(contrastOnSurface(resting.icon, [tokens.bg])).toBeGreaterThanOrEqual(4.5)
      expect(resting.dot).toBe(active ? tokens.primarySoft : undefined)
      if (resting.dot) expect(contrastOnSurface(resting.dot as string, [tokens.bg])).toBeGreaterThanOrEqual(3)
      await act(() => { (tab().props.onPressIn as () => void)() })
      expect(measure()).toEqual(resting)
      await act(() => { (tab().props.onPressOut as () => void)() })
      expect(measure()).toEqual(resting)
    } finally {
      await act(() => { tree.update(<></>) })
      themeMock.currentTheme = 'light'
    }
  })
})
