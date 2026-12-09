import { StyleSheet, type PressableProps, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import Yoga, { type Errata, type Node as YogaNode } from 'yoga-layout'
import { Resvg } from '@resvg/resvg-js'
import { act, type ReactTestRenderer } from 'react-test-renderer'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'

interface HostRow {
  type: string
  props: { accessible?: boolean; style?: ViewStyle | ((state: { pressed: boolean }) => ViewStyle); numberOfLines?: number; accessibilityLabel?: string; 'data-slot'?: string; contentContainerStyle?: ViewStyle; testID?: string; hitSlop?: PressableProps['hitSlop']; maxFontSizeMultiplier?: number | null }
  children: (HostRow | string)[] | null
}

const widths = new Map<string, number>()
const FONT_FACES = { Geist: { family: 'Geist', pkg: 'geist' }, GeistMono: { family: 'Geist Mono', pkg: 'geist-mono' }, SpaceGrotesk: { family: 'Space Grotesk', pkg: 'space-grotesk' } } as const

function textWidth(label: string, style: TextStyle, scale: number): number {
  const size = Number(style.fontSize ?? 17) * scale
  const cacheKey = `${style.fontFamily}:${size}:${label}`
  const cached = widths.get(cacheKey)
  if (cached !== undefined) return cached
  const [face, weight] = (style.fontFamily ?? 'Geist_400Regular').split('_') as [keyof typeof FONT_FACES, string]
  const { family, pkg } = FONT_FACES[face]
  const file = require.resolve(`@expo-google-fonts/${pkg}/${weight}/${face}_${weight}.ttf`)
  const escaped = label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="100"><text y="60" font-family="${family}" font-size="${size}" letter-spacing="${Number(style.letterSpacing ?? 0) * scale}">${escaped}</text></svg>`
  const bounds = new Resvg(svg, { font: { fontFiles: [file], loadSystemFonts: false } }).getBBox()
  const width = bounds ? Math.ceil(bounds.x + bounds.width) : 0
  widths.set(cacheKey, width)
  return width
}

/** The one-line width of a label with no container limit, as the device `onLayout` of an absolute sizer reports it. */
export function naturalTextWidth(label: string, style: StyleProp<TextStyle>): number {
  return textWidth(label, StyleSheet.flatten(style), 1)
}

function wrappedLines(label: string, available: number, style: TextStyle, scale: number): number {
  if (textWidth(label, style, scale) <= available) return 1
  let lines = 1
  let current = ''
  for (const token of label.split(/(?<=\s)/)) {
    if (textWidth(current + token, style, scale) <= available) { current += token; continue }
    if (current) { lines++; current = '' }
    for (const character of token) {
      if (current && textWidth(current + character, style, scale) > available) { lines++; current = '' }
      current += character
    }
  }
  return lines
}

function applyFlexStyle(node: YogaNode, style: ViewStyle) {
  if (style.flex === 1) node.setFlex(1)
  if (style.flexGrow !== undefined) node.setFlexGrow(style.flexGrow)
  if (style.flexShrink !== undefined) node.setFlexShrink(style.flexShrink)
  if (typeof style.flexBasis === 'number') node.setFlexBasis(style.flexBasis)
  if (style.flexBasis === 'auto') node.setFlexBasisAuto()
  if (style.flexDirection === 'row') node.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
  if (style.flexWrap === 'wrap') node.setFlexWrap(Yoga.WRAP_WRAP)
}

function applyDimensions(node: YogaNode, style: ViewStyle) {
  if (typeof style.minWidth === 'number') node.setMinWidth(style.minWidth)
  if (typeof style.maxWidth === 'number') node.setMaxWidth(style.maxWidth)
  if (style.maxWidth === '100%') node.setMaxWidthPercent(100)
  if (style.maxWidth === '50%') node.setMaxWidthPercent(50)
  if (typeof style.width === 'number') node.setWidth(style.width)
  if (typeof style.width === 'string' && /^\d+(\.\d+)?%$/.test(style.width)) node.setWidthPercent(Number(style.width.slice(0, -1)))
  if (typeof style.height === 'number') node.setHeight(style.height)
  if (typeof style.minHeight === 'number') node.setMinHeight(style.minHeight)
}

function applyAlignment(node: YogaNode, style: ViewStyle) {
  if (style.alignSelf === 'center') node.setAlignSelf(Yoga.ALIGN_CENTER)
  if (style.alignSelf === 'flex-end') node.setAlignSelf(Yoga.ALIGN_FLEX_END)
  if (style.alignItems === 'flex-end') node.setAlignItems(Yoga.ALIGN_FLEX_END)
  if (style.alignSelf === 'flex-start') node.setAlignSelf(Yoga.ALIGN_FLEX_START)
  if (style.alignItems === 'center') node.setAlignItems(Yoga.ALIGN_CENTER)
  if (style.alignItems === 'flex-start') node.setAlignItems(Yoga.ALIGN_FLEX_START)
  if (style.justifyContent === 'center') node.setJustifyContent(Yoga.JUSTIFY_CENTER)
  if (style.justifyContent === 'space-between') node.setJustifyContent(Yoga.JUSTIFY_SPACE_BETWEEN)
  if (typeof style.gap === 'number') node.setGap(Yoga.GUTTER_ALL, style.gap)
  if (typeof style.columnGap === 'number') node.setGap(Yoga.GUTTER_COLUMN, style.columnGap)
}

function applyStyle(node: YogaNode, style: ViewStyle) {
  applyFlexStyle(node, style)
  if (style.position === 'absolute') node.setPositionType(Yoga.POSITION_TYPE_ABSOLUTE)
  for (const [property, edge] of [['left', Yoga.EDGE_LEFT], ['right', Yoga.EDGE_RIGHT], ['top', Yoga.EDGE_TOP], ['bottom', Yoga.EDGE_BOTTOM]] as const) {
    const offset = style[property]
    if (typeof offset === 'number') node.setPosition(edge, offset)
  }
  applyDimensions(node, style)
  applyAlignment(node, style)
  if (typeof style.marginVertical === 'number') node.setMargin(Yoga.EDGE_VERTICAL, style.marginVertical)
  for (const [property, edge] of [
    ['padding', Yoga.EDGE_ALL],
    ['paddingHorizontal', Yoga.EDGE_HORIZONTAL],
    ['paddingStart', Yoga.EDGE_START],
    ['paddingVertical', Yoga.EDGE_VERTICAL],
    ['paddingTop', Yoga.EDGE_TOP],
    ['paddingBottom', Yoga.EDGE_BOTTOM],
    ['paddingEnd', Yoga.EDGE_END],
    ['paddingLeft', Yoga.EDGE_LEFT],
    ['paddingRight', Yoga.EDGE_RIGHT],
  ] as const) {
    const padding = style[property]
    if (typeof padding === 'number' || (typeof padding === 'string' && /^\d+(\.\d+)?%$/.test(padding))) node.setPadding(edge, padding as number | `${number}%`)
  }
  for (const [property, edge] of [
    ['margin', Yoga.EDGE_ALL], ['marginHorizontal', Yoga.EDGE_HORIZONTAL],
    ['marginVertical', Yoga.EDGE_VERTICAL], ['marginTop', Yoga.EDGE_TOP],
    ['marginBottom', Yoga.EDGE_BOTTOM], ['marginLeft', Yoga.EDGE_LEFT], ['marginRight', Yoga.EDGE_RIGHT],
    ['marginStart', Yoga.EDGE_START], ['marginEnd', Yoga.EDGE_END],
  ] as const) {
    const margin = style[property]
    if (typeof margin === 'number') node.setMargin(edge, margin)
  }
  applyBorderWidths(node, style)
}

function contentPaths(rows: HostRow[], path: number[]): number[][] {
  return rows.flatMap((child, index) => {
    if (child.props['data-slot'] === 'list-row-fill') return []
    if (child.props['data-slot'] === 'press-scale') return contentPaths((child.children ?? []).filter((inner): inner is HostRow => typeof inner !== 'string'), [...path, index])
    return [[...path, index]]
  })
}

function position(node: YogaNode): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  let left = 0
  let top = 0
  let current: YogaNode | null = node
  while (current) { left += current.getComputedLeft(); top += current.getComputedTop(); current = current.getParent() }
  return { left, top, right: left + node.getComputedWidth(), bottom: top + node.getComputedHeight(), width: node.getComputedWidth(), height: node.getComputedHeight() }
}

function hitExtension({ hitSlop }: HostRow['props']) {
  if (typeof hitSlop === 'number') return { hitWidth: hitSlop * 2, hitHeight: hitSlop * 2 }
  if (!hitSlop) return { hitWidth: 0, hitHeight: 0 }
  return { hitWidth: (hitSlop.left ?? 0) + (hitSlop.right ?? 0), hitHeight: (hitSlop.top ?? 0) + (hitSlop.bottom ?? 0) }
}

export function measureProfileRow(host: HostRow, width: number, scale: number, scaledPixels = (size: number) => size * scale, errata: Errata = Yoga.ERRATA_NONE) {
  const config = Yoga.Config.create()
  config.setErrata(errata)
  config.setPointScaleFactor(0)
  const boxes: { node: YogaNode; testID: string }[] = []
  const parts: { node: YogaNode; slot: string; style: ViewStyle }[] = []
  const texts: { node: YogaNode; label: string; style: TextStyle; limit: number | undefined; textPixels: (size: number) => number }[] = []
  const controls: { node: YogaNode; labels: string[]; accessibilityLabel?: string; contentPaths: number[][]; hitWidth: number; hitHeight: number }[] = []
  function labelsOf(host: HostRow): string[] {
    return (host.children ?? []).flatMap((child) => typeof child === 'string' ? [child] : labelsOf(child))
  }
  function layoutHost(host: HostRow): YogaNode {
    const node = Yoga.Node.createWithConfig(config)
    const declared = host.props.style
    const style = { ...StyleSheet.flatten(typeof declared === 'function' ? declared({ pressed: false }) : declared ?? {}) } as TextStyle & ViewStyle
    if (style.opacity === 0) { node.setWidth(0); node.setHeight(0); return node }
    applyStyle(node, style)
    if (host.props.testID) boxes.push({ node, testID: host.props.testID })
    if (host.props['data-slot']) parts.push({ node, slot: host.props['data-slot'], style })
    if (host.type === 'Pressable') {
      const children = (host.children ?? []).filter((child): child is HostRow => typeof child !== 'string')
      controls.push({ node, labels: labelsOf(host), accessibilityLabel: host.props.accessibilityLabel, contentPaths: contentPaths(children, []), ...hitExtension(host.props) })
    }
    if (host.type === 'Text') {
      const label = labelsOf(host).join('')
      const cap = host.props.maxFontSizeMultiplier
      const textPixels = (size: number) => typeof cap === 'number' && cap >= 1 ? Math.min(scaledPixels(size), size * cap) : scaledPixels(size)
      texts.push({ node, label, style, limit: host.props.numberOfLines, textPixels })
      node.setMeasureFunc((available, mode) => {
        const textScale = textPixels(Number(style.fontSize ?? 17)) / Number(style.fontSize ?? 17)
        const natural = textWidth(label, style, textScale)
        const measured = mode === Yoga.MEASURE_MODE_UNDEFINED ? natural : Math.min(natural, available)
        const lines = wrappedLines(label, measured, style, textScale)
        return { width: measured, height: Math.min(lines, host.props.numberOfLines ?? lines) * textPixels(Number(style.lineHeight ?? Number(style.fontSize ?? 17) * 1.4)) }
      })
    } else if (host.type === 'ScrollView' && host.props.contentContainerStyle) {
      node.insertChild(layoutHost({ type: 'View', props: { style: host.props.contentContainerStyle }, children: host.children }), 0)
    } else {
      (host.children ?? []).filter((child): child is HostRow => typeof child !== 'string').forEach((child, index) => node.insertChild(layoutHost(child), index))
    }
    return node
  }
  const layout = layoutHost(Array.isArray(host) ? { type: 'View', props: {}, children: host } : host)
  try {
    layout.calculateLayout(width, 'auto', Yoga.DIRECTION_LTR)
    return { height: layout.getComputedHeight(), boxes: boxes.map(({ node, testID }) => ({ testID, ...position(node) })), parts: parts.map(({ node, slot, style }) => ({ slot, style, ...position(node) })), controls: controls.map(({ node, labels, accessibilityLabel, contentPaths, hitWidth, hitHeight }) => {
      const bounds = position(node)
      const content = contentPaths.map((path) => position(path.reduce((parent, index) => parent.getChild(index), node)))
      const startClearance = Math.min(...content.map((child) => child.left)) - bounds.left
      const endClearance = bounds.right - Math.max(...content.map((child) => child.right))
      return { labels, accessibilityLabel, ...bounds, targetWidth: bounds.width + hitWidth, targetHeight: bounds.height + hitHeight, startClearance, endClearance, inlineClearance: Math.min(startClearance, endClearance) }
    }), texts: texts.map(({ node, label, style, limit, textPixels }) => {
      const lines = wrappedLines(label, node.getComputedWidth(), style, textPixels(Number(style.fontSize ?? 17)) / Number(style.fontSize ?? 17))
      return { label, ...position(node), lines: Math.min(lines, limit ?? lines), clipped: limit !== undefined && lines > limit, lineHeightRatio: Number(style.lineHeight ?? Number(style.fontSize ?? 17) * 1.4) / Number(style.fontSize) }
    }) }
  } finally { layout.freeRecursive(); config.free() }
}

export async function replayProfileTitleLayout(tree: ReactTestRenderer & { toJSON: () => HostRow }, width: number, scale: number, scaledPixels?: (size: number) => number) {
  const measured = measureProfileRow(tree.toJSON(), width, scale, scaledPixels)
  for (const title of tree.root.findAll((node) => String(node.type) === 'Text' && node.props['data-slot'] === 'list-row-title')) {
    const label = measured.texts.find((text) => text.label === title.props.children)!
    const onTextLayout = title.props.onTextLayout as (event: { nativeEvent: { lines: { text: string; x: number; y: number; width: number; height: number; baseline: number; descender: number; capHeight: number; ascender: number; xHeight: number }[] } }) => void
    const height = label.height / label.lines
    await act(() => onTextLayout({ nativeEvent: { lines: Array.from({ length: label.lines }, (_, index) => ({ text: label.label, x: 0, y: index * height, width: label.width, height, baseline: (index + 1) * height, descender: 0, capHeight: height, ascender: height, xHeight: height })) } }))
  }
}
