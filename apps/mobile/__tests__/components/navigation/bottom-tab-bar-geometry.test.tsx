import { type ReactNode } from 'react'
import { Platform, StyleSheet, type ViewStyle, type TextStyle, type StyleProp, View } from 'react-native'
import { PortalHost } from '@rn-primitives/portal'
import { Resvg } from '@resvg/resvg-js'
import Yoga, { type Node as YogaNode } from 'yoga-layout'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { Shell412 } from '@/components/shell/shell-412'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { CreateButton } from '@/components/navigation/create-button'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'

vi.mock('react-native-safe-area-context', async () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 24, left: 0 }),
  SafeAreaView: (await import('react-native')).View,
}))

vi.mock('@/lib/use-app-theme', async () => {
  const { createSurfaces } = await import('@/lib/theme')
  return { useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark', surfaces: createSurfaces('orange', 'dark') }) }
})

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
const layoutConfig = Yoga.Config.create()
layoutConfig.setPointScaleFactor(0)
interface Host {
  type: string
  props: { style?: StyleProp<ViewStyle & TextStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle & TextStyle>); testID?: string; children?: ReactNode; numberOfLines?: number; maxFontSizeMultiplier?: number; horizontal?: boolean; contentContainerStyle?: ViewStyle }
  children: (Host | string)[] | null
}

function applyDimensions(node: YogaNode, style: ViewStyle) {
  for (const [key, setter] of [
    ['width', 'setWidth'], ['height', 'setHeight'], ['minWidth', 'setMinWidth'],
    ['minHeight', 'setMinHeight'], ['maxWidth', 'setMaxWidth'], ['flexGrow', 'setFlexGrow'],
    ['flexShrink', 'setFlexShrink'], ['flexBasis', 'setFlexBasis'],
  ] as const) {
    const value = style[key]
    if (typeof value === 'number') node[setter](value)
  }
  if (style.position === 'absolute') node.setPositionType(Yoga.POSITION_TYPE_ABSOLUTE)
  if (typeof style.flex === 'number') node.setFlex(style.flex)
  if (style.width === '100%') node.setWidthPercent(100)
  if (style.maxWidth === '100%') node.setMaxWidthPercent(100)
}

function applyAlignment(node: YogaNode, style: ViewStyle) {
  if (style.flexDirection === 'row') node.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
  if (style.flexWrap === 'wrap') node.setFlexWrap(Yoga.WRAP_WRAP)
  if (style.alignItems === 'center') node.setAlignItems(Yoga.ALIGN_CENTER)
  if (style.alignSelf === 'center') node.setAlignSelf(Yoga.ALIGN_CENTER)
  if (style.justifyContent === 'center') node.setJustifyContent(Yoga.JUSTIFY_CENTER)
  if (typeof style.gap === 'number') node.setGap(Yoga.GUTTER_ALL, style.gap)
}

function applyPadding(node: YogaNode, style: ViewStyle) {
  for (const [key, edge] of [['paddingVertical', Yoga.EDGE_VERTICAL], ['paddingHorizontal', Yoga.EDGE_HORIZONTAL], ['paddingTop', Yoga.EDGE_TOP], ['paddingBottom', Yoga.EDGE_BOTTOM], ['padding', Yoga.EDGE_ALL]] as const) {
    if (typeof style[key] === 'number') node.setPadding(edge, style[key])
  }
  applyBorderWidths(node, style)
}

function measureText(node: YogaNode, host: Host, style: TextStyle, fontScale: number) {
  if (style.fontSize === 12 && style.lineHeight === 16) expect(host.props.numberOfLines).toBeUndefined()
  if (host.props.maxFontSizeMultiplier) fontScale = Math.min(fontScale, host.props.maxFontSizeMultiplier)
  const label = (host.children ?? []).filter((child): child is string => typeof child === 'string').join('')
  const tabLabel = style.fontSize === 12 && style.lineHeight === 16
  const font = require.resolve('@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="100"><text y="50" font-family="Geist" font-size="${Math.ceil(12 * fontScale)}">${tabLabel ? label : ''}</text></svg>`
  const ink = tabLabel ? new Resvg(svg, { font: { fontFiles: [font], loadSystemFonts: false } }).getBBox() : undefined
  const intrinsic = ink ? Math.ceil(ink.x + ink.width) : 0
  node.setMeasureFunc((width, mode) => {
    const measuredWidth = mode === Yoga.MEASURE_MODE_UNDEFINED ? intrinsic : Math.min(width, intrinsic)
    const lines = tabLabel ? Math.max(1, Math.ceil(intrinsic / Math.max(1, measuredWidth))) : 1
    return { width: tabLabel ? measuredWidth : width, height: (style.lineHeight ?? style.fontSize ?? 0) * fontScale * lines }
  })
}

function layoutHost(host: Host, nodes: Map<string, YogaNode>, fontScale: number): YogaNode {
  const node = Yoga.Node.create(layoutConfig)
  if (host.type === 'ScrollView') {
    node.setFlexGrow(1)
    node.setFlexShrink(1)
    node.setOverflow(Yoga.OVERFLOW_SCROLL)
    nodes.set('scroller', node)
  }
  const declared = host.props.style
  const style = StyleSheet.flatten(typeof declared === 'function' ? declared({ pressed: false }) : declared ?? {})
  applyDimensions(node, style)
  applyAlignment(node, style)
  applyPadding(node, style)
  if (host.props.testID) nodes.set(host.props.testID, node)
  if (host.type === 'Text') {
    measureText(node, host, style, fontScale)
  } else if (host.type === 'ScrollView') {
    if (host.props.horizontal) node.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
    node.insertChild(layoutHost({ type: 'View', props: { style: host.props.contentContainerStyle }, children: host.children }, nodes, fontScale), 0)
  } else {
    (host.children ?? []).filter((child): child is Host => typeof child !== 'string')
      .forEach((child, index) => node.insertChild(layoutHost(child, nodes, fontScale), index))
  }
  return node
}

function bounds(node: YogaNode) {
  let left = 0
  let top = 0
  let parent: YogaNode | null = node
  while (parent) {
    left += parent.getComputedLeft()
    top += parent.getComputedTop()
    parent = parent.getParent()
  }
  return { left, top, right: left + node.getComputedWidth(), bottom: top + node.getComputedHeight() }
}

const destinations = ['today', 'calendar', 'progress', 'profile'] as const


const BAR_INSET = 24
const items = (messages: typeof en) => destinations.map((id) => ({ id, label: messages.nav[id], icon: () => <View style={{ width: 24, height: 24 }} /> }))
const targetId = (id: string, active = 'today') => `tab-${id}-${id === active ? 'current' : 'inactive'}`
type Rendered = ReturnType<typeof renderer.create> & { toJSON: () => Host; unmount: () => void }

afterEach(() => { __resetTestHostConfig() })
afterAll(() => layoutConfig.free())

describe('The bar: four icons and the create button, 64 high, every target 44 or more', () => {
  it.each([360, 320])('stays inside a %ipx tall window under the top line, with room for the page', (height) => {
    __setWindowDimensions({ width: 740, height, scale: 1, fontScale: 1 })
    let tree!: Rendered
    void renderer.act(() => { tree = renderer.create(<Shell412
      nav
     
      tabBar={<BottomTabBar label={en.nav.mainNavigation} activeId="today" onSelect={vi.fn()} items={items(en)} create={<CreateButton label={en.nav.createHabit} onPress={vi.fn()} />} />}>
      <View style={{ height: 1600 }} />
    </Shell412>) })
    const nodes = new Map<string, YogaNode>()
    const root = layoutHost(tree.toJSON(), nodes, 1)
    try {
      root.calculateLayout(740, height, Yoga.DIRECTION_LTR)
      expect(bounds(nodes.get('shell-bottom')!).bottom).toBeLessThanOrEqual(height)
      expect(nodes.get('shell-scroller')!.getComputedHeight()).toBeGreaterThanOrEqual(48)
      expect(nodes.get('bottom-tab-destinations')!.getComputedHeight()).toBe(64)
      expect(bounds(nodes.get('shell-scroller')!).bottom).toBeLessThanOrEqual(bounds(nodes.get('shell-tab-bar')!).top)
    } finally { root.freeRecursive(); void renderer.act(() => tree.unmount()) }
  })

  it.each([en, ptBR].flatMap((messages) => [1, 1.3, 1.6, 2].flatMap((fontScale) => [
    ...[320, 360, 384, 412].map((width) => ({ messages, fontScale, width, platform: 'android' as const })),
    ...[320, 375, 440, 744, 820, 1032, 1366].map((width) => ({ messages, fontScale, width, platform: 'ios' as const })),
  ])))(
    'lays out five disjoint targets of 44 or more, the button in the middle, on $platform at $width with $fontScale text in $messages.nav.calendar',
    ({ messages, fontScale, width, platform }) => {
      const previousPlatform = Platform.OS
      Platform.OS = platform
      __setWindowDimensions({ width, height: 740, scale: 1, fontScale })
      let tree!: Rendered
      void renderer.act(() => { tree = renderer.create(<BottomTabBar label={messages.nav.mainNavigation} activeId="today" onSelect={vi.fn()} items={items(messages)}
        create={<CreateButton label={messages.nav.createHabit} onPress={vi.fn()} />} />) })
      const nodes = new Map<string, YogaNode>()
      const root = layoutHost(tree.toJSON(), nodes, fontScale)
      try {
        root.calculateLayout(width, undefined, Yoga.DIRECTION_LTR)
        expect(root.getComputedHeight()).toBe(64)
        const boxes = [...destinations.slice(0, 2).map((id) => nodes.get(targetId(id))!), nodes.get('fab')!, ...destinations.slice(2).map((id) => nodes.get(targetId(id))!)]
        const column = Math.min(width, 740)
        for (const [index, node] of boxes.entries()) {
          const box = bounds(node)
          expect(node.getComputedWidth()).toBeGreaterThanOrEqual(44)
          expect(node.getComputedHeight()).toBeGreaterThanOrEqual(44)
          expect(box.top).toBe(bounds(boxes[0]!).top)
          expect(box.bottom).toBe(bounds(boxes[0]!).bottom)
          expect(box.left).toBeGreaterThanOrEqual((width - column) / 2)
          expect(box.right).toBeLessThanOrEqual((width + column) / 2)
          if (index > 0) expect(box.left).toBeGreaterThanOrEqual(bounds(boxes[index - 1]!).right)
        }
        const create = bounds(boxes[2]!)
        expect((create.left + create.right) / 2).toBeCloseTo(width / 2, 4)
        expect(bounds(boxes[0]!).top).toBeGreaterThanOrEqual(0)
        expect(bounds(boxes[0]!).bottom).toBeLessThanOrEqual(64)
      } finally {
        root.freeRecursive()
        void renderer.act(() => tree.unmount())
        Platform.OS = previousPlatform
      }
    },
  )

})

it.each([en, ptBR].flatMap((messages) => [320, 360, 384, 412].flatMap((width) => [1.3, 1.6, 2].map((fontScale) => ({ messages, width, fontScale })))))(
  'centres the full-size name with its icon at $width and $fontScale in $messages.nav.calendar',
  ({ messages, width, fontScale }) => {
    __setWindowDimensions({ width, height: 740, scale: 1, fontScale })
    let tree!: Rendered & { toJSON: () => Host[] }
    void renderer.act(() => { tree = renderer.create(<><BottomTabBar label={messages.nav.mainNavigation} activeId="today" onSelect={vi.fn()}
      items={destinations.map((id) => ({ id, label: messages.nav[id], icon: () => <View testID="viewer-icon" style={{ width: 24, height: 24 }} /> }))} /><PortalHost /></>) })
    try {
      for (const id of destinations) {
        const tab = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === messages.nav[id])[0]!
        void renderer.act(() => (tab.props.onLongPress as () => void)())
        const nodes = new Map<string, YogaNode>()
        const root = layoutHost((tree.toJSON() as unknown as Host[])[1]!, nodes, fontScale)
        try {
          root.calculateLayout(width, 740, Yoga.DIRECTION_LTR)
          const viewer = bounds(nodes.get('tab-large-content-viewer')!)
          expect((viewer.left + viewer.right) / 2).toBeCloseTo(width / 2, 4)
          expect((viewer.top + viewer.bottom) / 2).toBeCloseTo(370, 4)
          expect(viewer.left).toBeGreaterThanOrEqual(16)
          expect(viewer.right).toBeLessThanOrEqual(width - 16)
          const icon = bounds(nodes.get('viewer-icon')!)
          const label = bounds(nodes.get('tab-viewer-label')!)
          expect(icon.bottom).toBeLessThanOrEqual(label.top)
          expect(icon.top).toBeGreaterThanOrEqual(viewer.top)
          expect(label.bottom).toBeLessThanOrEqual(viewer.bottom)
          expect(nodes.get('tab-viewer-label')!.getComputedHeight()).toBeGreaterThanOrEqual(20 * fontScale - 0.01)
        } finally { root.freeRecursive() }
        void renderer.act(() => (tab.props.onPressOut as () => void)())
      }
    } finally { void renderer.act(() => tree.update(<></>)) }
  },
)
