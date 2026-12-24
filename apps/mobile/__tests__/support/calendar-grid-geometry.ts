import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import Yoga, { type Node as YogaNode } from 'yoga-layout'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'

export interface GeometryHost {
  props: { testID?: string; style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>) }
  children: (GeometryHost | string)[] | null
}

function applyGridDimensions(node: YogaNode, style: ViewStyle) {
  if (typeof style.width === 'number' || (typeof style.width === 'string' && /^\d+(\.\d+)?%$/.test(style.width))) node.setWidth(style.width)
  if (typeof style.maxWidth === 'number' || style.maxWidth === '100%') node.setMaxWidth(style.maxWidth)
  if (typeof style.minWidth === 'number') node.setMinWidth(style.minWidth)
  if (typeof style.height === 'number') node.setHeight(style.height)
  if (typeof style.minHeight === 'number') node.setMinHeight(style.minHeight)
  if (style.aspectRatio !== undefined) node.setAspectRatio(Number(style.aspectRatio))
}

function applyGridStyle(node: YogaNode, style: ViewStyle) {
  applyGridDimensions(node, style)
  if (style.flex !== undefined) node.setFlex(style.flex)
  if (style.flexShrink !== undefined) node.setFlexShrink(style.flexShrink)
  if (style.justifyContent === 'center') node.setJustifyContent(Yoga.JUSTIFY_CENTER)
  if (style.flexDirection === 'row') node.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
  if (style.flexWrap === 'wrap') node.setFlexWrap(Yoga.WRAP_WRAP)
  if (style.alignItems === 'center') node.setAlignItems(Yoga.ALIGN_CENTER)
  if (style.alignSelf === 'center') node.setAlignSelf(Yoga.ALIGN_CENTER)
  if (typeof style.gap === 'number') node.setGap(Yoga.GUTTER_ALL, style.gap)
  if (typeof style.rowGap === 'number') node.setGap(Yoga.GUTTER_ROW, style.rowGap)
  if (typeof style.columnGap === 'number') node.setGap(Yoga.GUTTER_COLUMN, style.columnGap)
  if (typeof style.padding === 'number') node.setPadding(Yoga.EDGE_ALL, style.padding)
  applyBorderWidths(node, style)
  if (typeof style.paddingHorizontal === 'number') node.setPadding(Yoga.EDGE_HORIZONTAL, style.paddingHorizontal)
  applyGridPosition(node, style)
}

function applyGridPosition(node: YogaNode, style: ViewStyle) {
  if (style.position === 'absolute') node.setPositionType(Yoga.POSITION_TYPE_ABSOLUTE)
  for (const [property, edge] of [['top', Yoga.EDGE_TOP], ['bottom', Yoga.EDGE_BOTTOM], ['left', Yoga.EDGE_LEFT], ['right', Yoga.EDGE_RIGHT]] as const) {
    const offset = style[property] ?? style.inset
    if (typeof offset === 'number') node.setPosition(edge, offset)
  }
}

export function measureDaySurface(host: GeometryHost | GeometryHost[], width: number) {
  const config = Yoga.Config.create()
  config.setPointScaleFactor(0)
  const records: { node: YogaNode; column?: YogaNode; testID?: string; style: ViewStyle; day: boolean }[] = []
  function build(current: GeometryHost, column?: YogaNode, day = false): YogaNode {
    const node = Yoga.Node.create(config)
    const declared = current.props.style
    const style = StyleSheet.flatten(typeof declared === 'function' ? declared({ pressed: false }) : declared ?? {})
    applyGridStyle(node, style)
    const currentColumn = style.flex === 1 ? node : column
    const currentDay = day || Boolean(current.props.testID?.startsWith('calendar-day-slot-') || current.props.testID?.startsWith('day-cell-'))
    records.push({ node, column: currentColumn, testID: current.props.testID, style, day: currentDay })
    for (const child of current.children ?? []) {
      if (typeof child !== 'string') node.insertChild(build(child, currentColumn, currentDay), node.getChildCount())
    }
    return node
  }
  const root = build(Array.isArray(host) ? { props: {}, children: host } : host)
  const bounds = (node: YogaNode) => {
    let left = 0
    let top = 0
    let ancestor: YogaNode | null = node
    while (ancestor) { left += ancestor.getComputedLeft(); top += ancestor.getComputedTop(); ancestor = ancestor.getParent() }
    const width = node.getComputedWidth()
    const height = node.getComputedHeight()
    return { left, top, width, height, centerX: left + width / 2, centerY: top + height / 2 }
  }
  try {
    root.calculateLayout(width, 'auto', Yoga.DIRECTION_LTR)
    return records.map(({ node, column, testID, style, day }) => ({
      testID, style, day, ...bounds(node), column: bounds(column ?? root),
    }))
  } finally { root.freeRecursive(); config.free() }
}
