import { afterEach, describe, expect, it, vi } from 'vitest'
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import Yoga, { type Node as YogaNode } from 'yoga-layout'
import { Resvg } from '@resvg/resvg-js'
import { createMockHabit, createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import { SPACING } from '@orbit/shared/theme'
import { formatAPIDate, formatLocaleDayMonth } from '@orbit/shared/utils'
import { TodayAstra } from '@/components/today/today-astra'
import { TodayDateControl } from '@/components/today/today-date-control'
import { HabitRow } from '@/components/habits/habit-row'
import { createTokensV2 } from '@/lib/theme'
import { __setWindowDimensions } from '../../../test-mocks/react-native'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
const { act, create } = TestRenderer

vi.mock('react-i18next', async () => {
  const { createInstance } = await import('i18next')
  const { default: ICUCommonJs } = await import('i18next-icu/cjs')
  const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
  const { default: messages } = await import('@orbit/shared/i18n/pt-BR.json')
  const i18n = createInstance()
  await i18n.use(ICU).init({ lng: 'pt-BR', resources: { 'pt-BR': { translation: messages } } })
  return { useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) }
})

vi.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ navigate: vi.fn(), push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: null }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
vi.mock('@/hooks/use-proactive-item', () => ({
  useProactiveItem: () => ({ item: createMockProactiveItem({ text: 'Sua rotina mudou. Vamos conversar?' }), openItem: vi.fn() }),
}))

interface Host {
  type: string
  props: {
    style?: StyleProp<ViewStyle & TextStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle & TextStyle>)
    testID?: string
    numberOfLines?: number
    accessibilityLabel?: string
    accessibilityRole?: string
    hitSlop?: number
    pointerEvents?: string
    onPress?: () => void
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void
  }
  children: (Host | string)[] | null
}

const noop = () => {}
const numericDate = formatLocaleDayMonth('2026-09-30', 'pt-BR')
const dateProps = {
  dayName: 'Quarta-feira', shortDayName: 'Qua.', numericDate, isTodaySelected: true, nextDisabled: false,
  previousLabel: 'Previous', nextLabel: 'Next', goToTodayLabel: 'Today',
  moreLabel: 'Options', searchLabel: 'Search', selectLabel: 'Select', collapseLabel: 'Collapse', allCollapsed: false,
  refreshLabel: 'Refresh', completedLabel: 'Completed', showCompleted: false, isFetching: false,
  onGoToPreviousDay: noop, onGoToToday: noop, onGoToNextDay: noop, onSearch: noop,
  onToggleSelect: noop, onToggleCollapse: noop, onRefresh: noop, onToggleCompleted: noop,
}

function textContent(element: Host): string {
  return (element.children ?? []).map((child) => typeof child === 'string' ? child : textContent(child)).join('')
}

function measureText(element: Host, style: TextStyle, fontScale: number) {
  const fontSize = Number(style.fontSize ?? 14) * fontScale
  const fontFamily = style.fontFamily?.toString().startsWith('SpaceGrotesk') ? 'Space Grotesk' : style.fontFamily?.toString().startsWith('GeistMono') ? 'Geist Mono' : 'Geist'
  const fontFile = fontFamily === 'Geist Mono' ? '@expo-google-fonts/geist-mono/400Regular/GeistMono_400Regular.ttf' : style.fontFamily?.toString().startsWith('SpaceGrotesk')
    ? '@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf'
    : '@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf'
  const text = textContent(element).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const bounds = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="200"><text y="100" font-family="${fontFamily}" font-size="${fontSize}">${text}</text></svg>`,
    { font: { fontFiles: [require.resolve(fontFile)], loadSystemFonts: false } }).getBBox()
  if (!bounds) throw new Error(`No glyph bounds for ${text}`)
  return { width: Math.ceil(bounds.width + 8), lineHeight: Number(style.lineHeight ?? Number(style.fontSize ?? 14) * 1.55) * fontScale }
}

function applyInsets(node: YogaNode, style: ViewStyle) {
  for (const [suffix, edge] of [['', Yoga.EDGE_ALL], ['Left', Yoga.EDGE_LEFT], ['Right', Yoga.EDGE_RIGHT], ['Top', Yoga.EDGE_TOP], ['Bottom', Yoga.EDGE_BOTTOM], ['Vertical', Yoga.EDGE_VERTICAL], ['Horizontal', Yoga.EDGE_HORIZONTAL]] as const) {
    const padding = style[`padding${suffix}`]
    if (typeof padding === 'number') node.setPadding(edge, padding)
  }
  applyBorderWidths(node, style)
}

function applyPositions(node: YogaNode, style: ViewStyle) {
  for (const [key, edge] of [['left', Yoga.EDGE_LEFT], ['right', Yoga.EDGE_RIGHT], ['top', Yoga.EDGE_TOP], ['bottom', Yoga.EDGE_BOTTOM]] as const) {
    if (typeof style[key] === 'number') node.setPosition(edge, style[key])
  }
}

function applyFlexLayout(node: YogaNode, style: ViewStyle) {
  if (style.flexDirection === 'row') node.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
  if (style.flexWrap === 'wrap') node.setFlexWrap(Yoga.WRAP_WRAP)
  if (style.alignItems === 'flex-start') node.setAlignItems(Yoga.ALIGN_FLEX_START)
  if (style.alignItems === 'center') node.setAlignItems(Yoga.ALIGN_CENTER)
  if (style.justifyContent === 'center') node.setJustifyContent(Yoga.JUSTIFY_CENTER)
  if (style.alignSelf === 'flex-start') node.setAlignSelf(Yoga.ALIGN_FLEX_START)
  if (style.alignSelf === 'stretch') node.setAlignSelf(Yoga.ALIGN_STRETCH)
}

function layoutHost(element: Host, fontScale: number, nodes: Map<Host, YogaNode>): YogaNode {
  const node = Yoga.Node.create()
  nodes.set(element, node)
  const resolved = typeof element.props.style === 'function' ? element.props.style({ pressed: false }) : element.props.style
  const style = StyleSheet.flatten(resolved ?? {})
  if (typeof style.marginTop === 'number') node.setMargin(Yoga.EDGE_TOP, style.marginTop)
  if (style.width === '100%') node.setWidthPercent(100)
  if (style.position === 'absolute') node.setPositionType(Yoga.POSITION_TYPE_ABSOLUTE)
  applyPositions(node, style)
  applyFlexLayout(node, style)
  for (const [key, apply] of [
    ['width', (value: number) => node.setWidth(value)], ['height', (value: number) => node.setHeight(value)],
    ['minHeight', (value: number) => node.setMinHeight(value)], ['minWidth', (value: number) => node.setMinWidth(value)],
    ['flex', (value: number) => node.setFlex(value)], ['flexShrink', (value: number) => node.setFlexShrink(value)],
    ['flexGrow', (value: number) => node.setFlexGrow(value)], ['gap', (value: number) => node.setGap(Yoga.GUTTER_ALL, value)],
  ] as const) if (typeof style[key] === 'number') apply(style[key])
  applyInsets(node, style)
  if (element.type === 'Text') {
    const measured = measureText(element, style, fontScale)
    node.setMeasureFunc((available) => {
      const width = Math.min(measured.width, available)
      const lines = Math.min(element.props.numberOfLines ?? Number.POSITIVE_INFINITY, Math.ceil(measured.width / Math.max(width, 1)))
      return { width, height: measured.lineHeight * lines }
    })
  } else {
    (element.children ?? []).filter((child): child is Host => typeof child !== 'string')
      .forEach((child, index) => node.insertChild(layoutHost(child, fontScale, nodes), index))
  }
  return node
}

const YOGA_ROUNDING = 1

function leadingPosition(node: YogaNode): number {
  let left = 0
  for (let current: YogaNode | null = node; current; current = current.getParent()) left += current.getComputedLeft()
  return left
}

function topPosition(node: YogaNode): number {
  let top = 0
  for (let current: YogaNode | null = node; current; current = current.getParent()) top += current.getComputedTop()
  return top
}

function assertIndentedCardBounds(rows: [Host, YogaNode][], width: number) {
  for (const [index, [element, node]] of rows.entries()) {
    const inset = Math.floor(index / 2) * SPACING.s16
    expect(leadingPosition(node)).toBe(SPACING.s16 + inset)
    expect(node.getComputedWidth()).toBe(width - 2 * SPACING.s16 - inset)
    expect(leadingPosition(node) + node.getComputedWidth()).toBe(width - SPACING.s16)
    expect(node.getComputedHeight() + 2 * Number(element.props.hitSlop ?? 0)).toBeGreaterThanOrEqual(48)
    if (index > 0) {
      const previous = rows[index - 1]![1]
      expect(topPosition(node) - topPosition(previous) - previous.getComputedHeight()).toBe(index === 1 ? SPACING.s12 : SPACING.s8)
    }
  }
}

function assertPrimaryFill(renderer: ReturnType<typeof create>, nodes: Map<Host, YogaNode>, row: [Host, YogaNode]) {
  const primaryLayer = [...nodes].find(([element]) => element.type === 'Pressable' &&
    element.props.accessibilityLabel?.startsWith('Parent habit'))!
  const [, primaryNode] = primaryLayer
  const [rowHost, rowNode] = row
  const rowStyle = StyleSheet.flatten(rowHost.props.style as StyleProp<ViewStyle>)
  expect(primaryNode.getComputedWidth()).toBe(rowNode.getComputedWidth() - (rowStyle.borderLeftWidth ?? 0) - (rowStyle.borderRightWidth ?? 0))
  expect(primaryNode.getComputedHeight()).toBe(rowNode.getComputedHeight() - (rowStyle.borderTopWidth ?? 0) - (rowStyle.borderBottomWidth ?? 0))
  const pressedStyle = primaryLayer[0].props.style
  expect(typeof pressedStyle).toBe('function')
  if (typeof pressedStyle !== 'function') throw new Error('Primary target has no press feedback')
  expect(StyleSheet.flatten(pressedStyle({ pressed: true }))).toMatchObject({
    borderRadius: 20, overflow: 'hidden',
  })
  expect(StyleSheet.flatten(pressedStyle({ pressed: true })).backgroundColor).toBeUndefined()
  const primary = renderer.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'button' &&
    typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith('Parent habit'))[0]!
  const parentRow = renderer.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'habit-row')
    .find((row) => row.findAll((node) => node === primary).length > 0)!
  const paint = () => StyleSheet.flatten(parentRow.props.style as StyleProp<ViewStyle>)
  const restingFill = paint().backgroundColor
  for (const pressed of [true, false]) {
    const event = primary.props[pressed ? 'onPressIn' : 'onPressOut']
    if (typeof event !== 'function') throw new Error('Primary target has no press feedback')
    void act(() => event())
    expect(paint()).toMatchObject({
      borderRadius: 20, backgroundColor: pressed ? createTokensV2('orange', 'dark').bgHover : restingFill,
    })
  }
}

function containsHost(host: Host, element: Host): boolean {
  return host === element || (host.children ?? []).some((child) => typeof child !== 'string' && containsHost(child, element))
}

function assertPaddedBody(nodes: Map<Host, YogaNode>, rowHost: Host) {
  const descendants = [...nodes].filter(([element]) => containsHost(rowHost, element))
  const [body, bodyNode] = descendants.find(([element]) => element.type === 'Pressable' &&
    element.props.accessibilityRole === 'button' && element.props.accessibilityLabel?.includes('habit with a long name'))!
  const [, wellNode] = descendants.find(([element]) => {
    if (element.type !== 'View') return false
    const style = StyleSheet.flatten((element.props.style ?? {}) as StyleProp<ViewStyle>)
    return style.borderRadius === 12 && (style.width === 32 || style.width === 46)
  })!
  expect(leadingPosition(wellNode) - leadingPosition(bodyNode)).toBe(SPACING.s8)
  if (typeof body.props.style !== 'function') throw new Error('Body target has no press feedback')
  for (const pressed of [false, true]) expect(StyleSheet.flatten(body.props.style({ pressed })).paddingLeft).toBe(SPACING.s8)
}

function pressAt(element: Host, nodes: Map<Host, YogaNode>, x: number, y: number): boolean {
  const node = nodes.get(element)!
  const inside = x >= leadingPosition(node) && x < leadingPosition(node) + node.getComputedWidth()
    && y >= topPosition(node) && y < topPosition(node) + node.getComputedHeight()
  if (!inside || element.props.pointerEvents === 'none') return false
  if (element.props.pointerEvents !== 'box-only') {
    const children = (element.children ?? []).filter((child): child is Host => typeof child !== 'string')
    for (const child of [...children].reverse()) if (pressAt(child, nodes, x, y)) return true
  }
  if (element.props.onPress && element.props.pointerEvents !== 'box-none') {
    element.props.onPress()
    return true
  }
  return false
}

function assertDatePager(nodes: Map<Host, YogaNode>, width: number, fontScale: number) {
  const dateLabels = [...nodes].filter(([element]) => element.type === 'Text' &&
    ['Quarta-feira', 'Qua.', numericDate].includes(textContent(element)))
  expect(dateLabels).toHaveLength(2)
  const previous = [...nodes].find(([element]) => element.type === 'Pressable' && element.props.accessibilityLabel === 'Previous')![1]
  const next = [...nodes].find(([element]) => element.type === 'Pressable' && element.props.accessibilityLabel === 'Next')![1]
  expect(leadingPosition(previous)).toBe(16)
  expect(leadingPosition(next) + next.getComputedWidth()).toBe(width - 16)
  for (const [element, node] of dateLabels) {
    expect(Math.abs(leadingPosition(node) + node.getComputedWidth() / 2 - width / 2)).toBeLessThanOrEqual(1)
    expect(leadingPosition(node)).toBeGreaterThanOrEqual(leadingPosition(previous) + previous.getComputedWidth() + 12)
    expect(leadingPosition(node) + node.getComputedWidth()).toBeLessThanOrEqual(leadingPosition(next) - 12)
    const measured = measureText(element, StyleSheet.flatten(element.props.style as StyleProp<TextStyle>), fontScale)
    if (fontScale === 1) expect(node.getComputedWidth()).toBeGreaterThanOrEqual(measured.width)
    if (fontScale === 2 && textContent(element) === numericDate && width === 320) {
      expect(node.getComputedHeight()).toBeGreaterThan(measured.lineHeight)
    }
  }
}

afterEach(() => __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 }))

function habitTextEdge(label: string) {
  if (label.startsWith('Grandchild')) return 116
  return label.startsWith('Child') ? 100 : 84
}

function measureMetadataFit(renderer: { toJSON: () => Host }, width: number, fontScale: number) {
  const nodes = new Map<Host, YogaNode>()
  const layout = layoutHost(renderer.toJSON(), fontScale, nodes)
  try {
    layout.setWidth(width)
    layout.calculateLayout(width, 'auto', Yoga.DIRECTION_LTR)
    void act(() => {
      for (const [element, node] of nodes) {
        if (['habit-row', 'habit-row-title-block', 'habit-row-meta-token'].includes(element.props.testID ?? '')) {
          element.props.onLayout?.({ nativeEvent: { layout: { width: node.getComputedWidth() } } })
        }
      }
    })
  } finally { layout.freeRecursive() }
}

function assertParentMetadata(nodes: Map<Host, YogaNode>, [stripHost, stripNode]: [Host, YogaNode], title: YogaNode, fontScale: number) {
  const tokens = (stripHost.children ?? []).filter((child): child is Host => typeof child !== 'string' && child.props.testID === 'habit-row-meta-token')
  expect(tokens.map(textContent)).toEqual(['Hábito·', '0 de 2'])
  const type = [...nodes].filter(([element]) => containsHost(tokens[0]!, element) && element.type === 'Text' && element.props.testID === 'habit-row-type')
  expect(type).toHaveLength(1)
  expect(textContent(type[0]![0])).toBe('Hábito')
  const progress = [...nodes].filter(([element]) => containsHost(tokens[1]!, element) && element.type === 'Text' && textContent(element) === '0 de 2')
  expect(progress).toHaveLength(1)
  const [progressHost, progressNode] = progress[0]!
  const measured = measureText(progressHost, StyleSheet.flatten(progressHost.props.style as StyleProp<TextStyle>), fontScale)
  expect(progressNode.getComputedWidth()).toBeGreaterThanOrEqual(measured.width)
  expect(topPosition(progressNode)).toBeGreaterThanOrEqual(topPosition(title) + title.getComputedHeight())
  const typeNode = type[0]![1]
  expect(topPosition(progressNode)).toBeGreaterThanOrEqual(topPosition(typeNode))
  if (topPosition(progressNode) === topPosition(typeNode)) {
    expect(leadingPosition(progressNode)).toBeGreaterThanOrEqual(leadingPosition(typeNode) + typeNode.getComputedWidth())
  } else {
    expect(topPosition(progressNode)).toBeGreaterThanOrEqual(topPosition(typeNode) + typeNode.getComputedHeight())
  }
  for (const token of tokens) {
    const node = nodes.get(token)!
    expect(leadingPosition(node)).toBeGreaterThanOrEqual(leadingPosition(stripNode))
    expect(leadingPosition(node) + node.getComputedWidth()).toBeLessThanOrEqual(leadingPosition(stripNode) + stripNode.getComputedWidth())
    expect(topPosition(node)).toBeGreaterThanOrEqual(topPosition(stripNode))
    expect(topPosition(node) + node.getComputedHeight()).toBeLessThanOrEqual(topPosition(stripNode) + stripNode.getComputedHeight() + YOGA_ROUNDING)
  }
  return progress[0]!
}

describe('Hoje leading edges on Android', () => {
  it.each([320, 384, 600].flatMap((width) => [1, 2].flatMap((fontScale) => [false, true].map((selectMode) => ({ width, fontScale, selectMode })))))(
    'shares content edges within each indented card depth at $width dp and $fontScale text scale, selecting=$selectMode', ({ width, fontScale, selectMode }) => {
      __setWindowDimensions({ width, height: 915, scale: 1, fontScale })
      const onDetail = vi.fn()
      const onToggleSelection = vi.fn()
      let renderer: ReturnType<typeof create> & { toJSON: () => Host; unmount: () => void }
      void act(() => {
        renderer = create(<View style={{ paddingHorizontal: 16 }}>
          <TodayAstra today={formatAPIDate(new Date())} isTodaySelected suppressed={false} />
          <TodayDateControl {...dateProps} />
          {[{ title: 'Leaf', depth: 0, parent: false }, { title: 'Parent', depth: 0, parent: true },
            { title: 'Child', depth: 1, parent: false }, { title: 'Child parent', depth: 1, parent: true },
            { title: 'Grandchild', depth: 2, parent: false }, { title: 'Grandchild parent', depth: 2, parent: true }].map(({ title, depth, parent }) => <HabitRow key={title} habit={createMockHabit({ title: `${title} habit with a long name that needs more than one line` })}
            structuralColumn isSelectMode={selectMode} depth={depth} hasChildren={parent} panelEnd={title === 'Leaf' || title === 'Grandchild parent'}
            childrenTotal={parent ? 2 : 0} actions={{ onToggleExpand: noop, onToggleSelection, onDetail, onEdit: noop }} />)}
        </View>) as typeof renderer
      })
      measureMetadataFit(renderer!, width, fontScale)
      const hosts = renderer!.toJSON()
      const nodes = new Map<Host, YogaNode>()
      const layout = layoutHost(hosts, fontScale, nodes)
      try {
        layout.setWidth(width)
        layout.calculateLayout(width, 'auto', Yoga.DIRECTION_LTR)
        const textEdges = [...nodes].filter(([element]) => element.type === 'Text' && StyleSheet.flatten(element.props.style as StyleProp<TextStyle>).opacity !== 0 &&
          ['Sua rotina mudou. Vamos conversar?', 'Leaf', 'Parent', 'Child', 'Child parent', 'Grandchild', 'Grandchild parent'].some((label) => textContent(element) === label || textContent(element).startsWith(`${label} habit`)))
        expect(textEdges).toHaveLength(7)
        assertDatePager(nodes, width, fontScale)
        const rows = [...nodes].filter(([element]) => element.props.testID === 'habit-row')
        expect(rows).toHaveLength(6)
        for (const [rowHost] of rows) assertPaddedBody(nodes, rowHost)
        for (const [element, node] of textEdges) {
          const expectedEdge = habitTextEdge(textContent(element))
          expect(Math.abs(leadingPosition(node) - expectedEdge)).toBeLessThanOrEqual(1)
        }
        assertIndentedCardBounds(rows, width)
        const parentRows = [rows[1]!, rows[3]!, rows[5]!]
        const metadata = parentRows.map(([rowHost]) => {
          const strips = [...nodes].filter(([element]) => containsHost(rowHost, element) && element.type === 'View' && element.props.testID === 'habit-row-meta')
          expect(strips).toHaveLength(1)
          return strips[0]!
        })
        expect(metadata.map(([, node]) => leadingPosition(node))).toEqual([84, 100, 116])
        const progress = metadata.map((strip, index) => assertParentMetadata(nodes, strip,
          textEdges.find(([element]) => containsHost(parentRows[index]![0], element))![1], fontScale))[0]!
        expect(progress, JSON.stringify([...nodes].filter(([element]) => element.type === 'Text').map(([element]) => textContent(element)))).toBeDefined()
        const [progressHost, progressNode] = progress
        const measuredProgress = measureText(progressHost, StyleSheet.flatten(progressHost.props.style as StyleProp<TextStyle>), fontScale)
        expect(progressNode.getComputedWidth()).toBeGreaterThanOrEqual(measuredProgress.width)
        const parentTitle = textEdges.find(([element]) => textContent(element).startsWith('Parent habit'))![1]
        expect(topPosition(progressNode)).toBeGreaterThanOrEqual(topPosition(parentTitle) + parentTitle.getComputedHeight())
        void act(() => {
          pressAt(hosts, nodes, leadingPosition(progressNode) + progressNode.getComputedWidth() / 2,
            topPosition(progressNode) + progressNode.getComputedHeight() / 2)
        })
        expect(selectMode ? onToggleSelection : onDetail).toHaveBeenCalledExactlyOnceWith()
        expect(selectMode ? onDetail : onToggleSelection).not.toHaveBeenCalled()
        if (fontScale === 2) {
          assertPrimaryFill(renderer!, nodes, rows[1]!)
          const parentHosts = new Set<Host>()
          const collectParentHosts = (host: Host) => {
            parentHosts.add(host)
            for (const child of host.children ?? []) if (typeof child !== 'string') collectParentHosts(child)
          }
          collectParentHosts(rows[1]![0])
          const parentControls = [...nodes].filter(([element]) => parentHosts.has(element) &&
            ((element.type === 'Pressable' && !element.props.accessibilityLabel?.startsWith('Parent habit')) || element.props.accessibilityRole === 'image'))
          const logControls = [...nodes].filter(([element]) => parentHosts.has(element) &&
            (element.props.testID === 'habit-check' || element.props.accessibilityRole === 'image'))
          expect(parentControls).toHaveLength(selectMode ? 1 : 3)
          if (selectMode) expect(logControls, 'select mode renders no log control').toHaveLength(0)
          else expect(logControls.length).toBeGreaterThan(0)
          for (const [, control] of parentControls) {
            const firstLineCenter = topPosition(parentTitle) + 20
            expect(topPosition(control)).toBeLessThanOrEqual(firstLineCenter)
            expect(topPosition(control) + control.getComputedHeight()).toBeGreaterThan(firstLineCenter)
          }
        }
        for (const [element, node] of nodes) {
          if (element.type !== 'Pressable') continue
          expect(leadingPosition(node)).toBeGreaterThanOrEqual(16)
          expect(leadingPosition(node) + node.getComputedWidth()).toBeLessThanOrEqual(width - 16)
          expect(node.getComputedWidth() + 2 * Number(element.props.hitSlop ?? 0)).toBeGreaterThanOrEqual(48)
          expect(node.getComputedHeight() + 2 * Number(element.props.hitSlop ?? 0)).toBeGreaterThanOrEqual(48)
        }
      } finally { layout.freeRecursive(); void act(() => renderer!.unmount()) }
    },
  )
})
