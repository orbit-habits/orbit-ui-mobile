import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { PortalHost } from '@rn-primitives/portal'
import { TAB_BAR_LABEL_MAX_FONT_SCALE } from '@orbit/shared/contracts/navigation'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { __focusHost, __getFocusedNativeTag, __resetTestHostConfig, __setTouchMode, __setWindowDimensions } from '../../../test-mocks/react-native'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { createTokensV2 } from '@/lib/theme'
import { press, renderNavigation } from '../ui/navigation-render'

const theme = vi.hoisted((): { currentScheme: 'orange'; currentTheme: 'dark' | 'light' } => ({
  currentScheme: 'orange',
  currentTheme: 'dark',
}))

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => theme }))

const items = [{ id: 'today', label: 'Hoje' }, { id: 'calendar', label: 'Calendário' }, { id: 'progress', label: 'Progresso' }, { id: 'profile', label: 'Perfil' }]

type TabHost = ReturnType<ReturnType<typeof renderNavigation>['hosts']>[number]

function getTabChildStyle(tab: TabHost, pressed: boolean, childType: typeof Text | typeof View = Text): unknown {
  const { onPressIn, onPressOut } = tab.props as { onPressIn?: () => void; onPressOut?: () => void }
  void act(() => { (pressed ? onPressIn : onPressOut)?.() })
  const child = childType === View
    ? tab.findAll((node) => node.type === View && Boolean(node.props.testID?.startsWith('tab-indicator-')))[0]
    : tab.findAll((node) => node.type === Text).at(-1)
  if (!child) throw new Error('Tab does not render its label or indicator')
  return child.props.style
}

describe('BottomTabBar', () => {
  const icon = ({ active }: { active: boolean }) => <View style={{ backgroundColor: active ? 'cur' : 'rest' }} />
  const withIcons = items.map((item) => ({ ...item, icon }))
  const names = (hosts: TabHost[]) => hosts.map((node) => node.props.testID)

  it('has four tabs with a name for a screen reader, one selected, and no word on the screen', () => {
    const tree = renderNavigation(<BottomTabBar items={withIcons} activeId="calendar" onSelect={vi.fn()} label="Navigation" />)
    const tabs = tree.hosts().filter((node) => node.props.accessibilityRole === 'tab')
    expect(tabs.map((node) => node.props.accessibilityLabel)).toEqual(items.map((item) => item.label))
    expect(tabs.filter((node) => node.props.accessibilityState?.selected)).toEqual([tabs[1]])
    expect(tree.hosts().find((node) => node.props.accessibilityRole === 'tablist')?.props.accessibilityLabel).toBe('Navigation')
    expect(tree.hosts().filter((node) => node.type === 'Text')).toHaveLength(0)
    tree.unmount()
  })

  it('lets the icon know which one is current', () => {
    const tree = renderNavigation(<BottomTabBar items={withIcons} activeId="progress" onSelect={vi.fn()} label="Navigation" />)
    const fills = (id: string) => tree.hosts().find((node) => node.props.testID === `tab-${id}-${id === 'progress' ? 'current' : 'inactive'}`)!
      .findAll((node) => typeof node.type === 'string' && Boolean(node.props.style)).map((node) => (StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>)).backgroundColor).filter((color) => color === 'cur' || color === 'rest')
    expect(fills('progress')).toEqual(['cur'])
    for (const id of ['today', 'calendar', 'profile']) expect(fills(id)).toEqual(['rest'])
    tree.unmount()
  })

  it('draws one point, in the accent, under the current icon only', () => {
    theme.currentTheme = 'dark'
    const tree = renderNavigation(<BottomTabBar items={withIcons} activeId="profile" onSelect={vi.fn()} label="Navigation" />)
    const dots = tree.hosts().filter((node) => String(node.props.testID).startsWith('tab-dot-'))
    expect(names(dots)).toEqual(['tab-dot-profile'])
    expect(StyleSheet.flatten<ViewStyle>(dots[0]!.props.style as StyleProp<ViewStyle>)).toMatchObject({ backgroundColor: createTokensV2('orange', 'dark').primarySoft, width: 4, height: 4 })
    tree.unmount()
  })

  it('reports the id of the pressed tab, also for the current one', () => {
    const onSelect = vi.fn()
    const tree = renderNavigation(<BottomTabBar items={withIcons} activeId="calendar" onSelect={onSelect} label="Navigation" />)
    const tabs = tree.hosts().filter((node) => node.props.accessibilityRole === 'tab')
    for (const tab of tabs) press(tab)
    expect(onSelect.mock.calls).toEqual(items.map((item) => [item.id]))
    tree.unmount()
  })

  it('puts the create button in the middle: two tabs, the button, two tabs', () => {
    const tree = renderNavigation(<BottomTabBar items={withIcons} activeId="today" onSelect={vi.fn()} label="Navigation" create={<Pressable testID="fab" />} />)
    const order = tree.hosts().filter((node) => node.props.accessibilityRole === 'tab' || node.props.testID === 'fab').map((node) => node.props.testID)
    expect(order).toEqual(['tab-today-current', 'tab-calendar-inactive', 'fab', 'tab-progress-inactive', 'tab-profile-inactive'])
    tree.unmount()
  })

  it('draws no gap when the screen has no create button', () => {
    const tree = renderNavigation(<BottomTabBar items={withIcons} activeId="today" onSelect={vi.fn()} label="Navigation" />)
    expect(tree.hosts().some((node) => node.props.testID === 'fab')).toBe(false)
    tree.unmount()
  })

  it('stands on the paper of the screen, with no color or line of its own', () => {
    theme.currentTheme = 'light'
    const tree = renderNavigation(<BottomTabBar items={withIcons} activeId="today" onSelect={vi.fn()} label="Navigation" />)
    const style = StyleSheet.flatten<ViewStyle>(tree.hosts().find((node) => node.props.testID === 'bottom-tab-destinations')?.props.style as StyleProp<ViewStyle>)
    expect(style.backgroundColor).toBe(createTokensV2('orange', 'light').bg)
    expect(style).not.toHaveProperty('borderTopWidth')
    expect(style).not.toHaveProperty('borderWidth')
    tree.unmount()
  })

  it('keeps destinations within the large-screen content column', () => {
    const tree = renderNavigation(<BottomTabBar items={withIcons} activeId="today" onSelect={vi.fn()} label="Navigation" />)
    const destinations = tree.hosts().find((node) => node.props.testID === 'bottom-tab-items')
    expect(StyleSheet.flatten(destinations?.props.style)).toMatchObject({ alignSelf: 'center', maxWidth: 740, width: '100%' })
    tree.unmount()
  })
})

it.each([en, ptBR].flatMap((messages) => [320, 360, 384, 412].flatMap((width) => [1, 1.3, 1.6, 2].map((fontScale) => ({ messages, width, fontScale })))))(
  'reveals full-size destination content only above the cap at $width and $fontScale in $messages.nav.calendar',
  async ({ messages, width, fontScale }) => {
    __setWindowDimensions({ width, height: 740, scale: 1, fontScale })
    const onSelect = vi.fn()
    const destinations = ['today', 'calendar', 'progress', 'profile'] as const
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<><BottomTabBar activeId="today" label={messages.nav.mainNavigation} onSelect={onSelect}
      items={destinations.map((id) => ({ id, label: messages.nav[id], icon: () => <View testID={`viewer-icon-${id}`} /> }))} /><PortalHost /></>) })
    const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
    try {
      for (const id of destinations) {
        const tab = () => hosts().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === messages.nav[id])!
        await act(() => { (tab().props.onLongPress as (() => void) | undefined)?.() })
        const viewer = hosts().find((node) => node.props.testID === 'tab-large-content-viewer')
        if (fontScale > TAB_BAR_LABEL_MAX_FONT_SCALE) {
          expect(viewer).toBeDefined()
          expect(viewer!.props.accessibilityLabel).toBe(messages.nav[id])
          const label = viewer!.findAll((node) => String(node.type) === 'Text')[0]!
          expect(label.props.children).toBe(messages.nav[id])
          expect(label.props.maxFontSizeMultiplier).toBe(0)
          expect(StyleSheet.flatten(label.props.style as StyleProp<TextStyle>).fontSize).toBe(14)
          expect(viewer!.findAll((node) => node.props.testID === `viewer-icon-${id}`).length).toBeGreaterThan(0)
        } else expect(viewer).toBeUndefined()
        expect(onSelect).not.toHaveBeenCalled()
        await act(() => { (tab().props.onPressOut as (() => void) | undefined)?.() })
        expect(hosts().find((node) => node.props.testID === 'tab-large-content-viewer')).toBeUndefined()
        await act(() => { (tab().props.onPress as () => void)() })
        expect(onSelect).toHaveBeenCalledExactlyOnceWith(id)
        onSelect.mockClear()
      }
    } finally { await act(() => tree.update(<></>)) }
  },
)

it.each([en, ptBR].flatMap((messages) => [1, TAB_BAR_LABEL_MAX_FONT_SCALE, 1.3, 2].map((fontScale) => ({ messages, fontScale }))))(
  'shows the same viewer on keyboard focus only above the cap at $fontScale in $messages.nav.calendar',
  async ({ messages, fontScale }) => {
    __setWindowDimensions({ width: 320, height: 740, scale: 1, fontScale })
    __setTouchMode(false)
    const onSelect = vi.fn()
    const destinations = ['today', 'calendar', 'progress', 'profile'] as const
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<><BottomTabBar activeId="today" label={messages.nav.mainNavigation} onSelect={onSelect}
      items={destinations.map((id) => ({ id, label: messages.nav[id], icon: () => <View /> }))} /><Pressable testID="outside" /><PortalHost /></>) })
    const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
    const viewers = () => hosts().filter((node) => node.props.testID === 'tab-large-content-viewer')
    try {
      for (const id of destinations) {
        const tab = () => hosts().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === messages.nav[id])!
        const nativeTag = tab().props.__nativeTag as number
        await act(() => __focusHost(nativeTag))
        expect(__getFocusedNativeTag()).toBe(nativeTag)
        expect(viewers()).toHaveLength(fontScale > TAB_BAR_LABEL_MAX_FONT_SCALE ? 1 : 0)
        if (viewers()[0]) {
          const viewer = viewers()[0]!
          expect(viewer.props.accessibilityLabel).toBe(messages.nav[id])
          expect(viewer.props.accessible).toBe(false)
          expect(hosts().some((node) => node.props.pointerEvents === 'none'
            && node.findAll((child) => child.props.testID === 'tab-large-content-viewer').length > 0)).toBe(true)
          const label = hosts().find((node) => node.props.testID === 'tab-viewer-label')!
          expect(label.props.children).toBe(messages.nav[id])
          expect(label.props.maxFontSizeMultiplier).toBe(0)
          expect(StyleSheet.flatten(label.props.style as StyleProp<TextStyle>).fontSize).toBe(14)
        }
        const outlines = hosts().filter((node) => StyleSheet.flatten<ViewStyle>(node.props.style ?? {}).outlineWidth === 2)
        expect(outlines).toHaveLength(1)
        expect(onSelect).not.toHaveBeenCalled()
        await act(() => { (tab().props.onPressIn as () => void)(); (tab().props.onPressOut as () => void)(); (tab().props.onPress as () => void)() })
        expect(onSelect).toHaveBeenCalledExactlyOnceWith(id)
        expect(viewers()).toHaveLength(fontScale > TAB_BAR_LABEL_MAX_FONT_SCALE ? 1 : 0)
        expect(__getFocusedNativeTag()).toBe(nativeTag)
        onSelect.mockClear()
      }
      const outside = hosts().find((node) => node.props.testID === 'outside')!
      await act(() => __focusHost(outside.props.__nativeTag as number))
      expect(viewers()).toHaveLength(0)
      expect(hosts().filter((node) => StyleSheet.flatten<ViewStyle>(node.props.style ?? {}).outlineWidth === 2)).toHaveLength(0)
    } finally { await act(() => tree.update(<></>)) }
  },
)
