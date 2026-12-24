import { StyleSheet, View, type TextStyle, type ViewStyle } from 'react-native'
import type { ReactTestRenderer, ReactTestRendererJSON } from 'react-test-renderer'
import Yoga, { type Node as YogaNode } from 'yoga-layout'
import { describe, expect, it } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { StatTile } from '@/components/ui/stat-tile'
import { kitType } from '@/lib/theme'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'

const TestRenderer = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
type LayoutStyle = ViewStyle & TextStyle
type RenderedTree = ReactTestRenderer & { toJSON(): ReactTestRendererJSON; unmount(): void }

function numericDimension(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

function applyLayoutStyle(node: YogaNode, style: LayoutStyle) {
  node.setFlex(style.flex)
  node.setMinWidth(numericDimension(style.minWidth))
  node.setMinHeight(numericDimension(style.minHeight))
  node.setWidth(style.width as number | `${number}%` | undefined)
  node.setMaxWidth(style.maxWidth as number | `${number}%` | undefined)
  node.setHeight(style.height as number | `${number}%` | undefined)
  node.setGap(Yoga.GUTTER_ALL, numericDimension(style.gap))
  node.setPadding(Yoga.EDGE_ALL, numericDimension(style.padding))
  node.setPadding(Yoga.EDGE_HORIZONTAL, numericDimension(style.paddingHorizontal))
  applyBorderWidths(node, style)
  if (style.flexDirection === 'row') node.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
  if (style.alignItems === 'flex-start') node.setAlignItems(Yoga.ALIGN_FLEX_START)
  if (style.alignItems === 'center') node.setAlignItems(Yoga.ALIGN_CENTER)
  if (style.justifyContent === 'center') node.setJustifyContent(Yoga.JUSTIFY_CENTER)
  if (style.position === 'absolute') node.setPositionType(Yoga.POSITION_TYPE_ABSOLUTE)
}

function buildLayout(host: ReactTestRendererJSON, fontScale: number, config: ReturnType<typeof Yoga.Config.create>): YogaNode {
  const node = Yoga.Node.create(config)
  const style = StyleSheet.flatten(host.props.style) as LayoutStyle | undefined
  if (style) applyLayoutStyle(node, style)
  if (host.type === 'Text') {
    node.setMeasureFunc(() => ({ width: (style?.fontSize ?? 14) * fontScale, height: (style?.lineHeight ?? 20) * fontScale }))
  } else {
    for (const child of Array.isArray(host.children) ? host.children : []) {
      if (typeof child !== 'string') node.insertChild(buildLayout(child, fontScale, config), node.getChildCount())
    }
  }
  return node
}

describe('StatTile loading layout (mobile)', () => {
  it.each([1, 2])('keeps standalone loaded, loading and empty tiles at the same content height at font scale %i', (fontScale) => {
    for (const catalog of [en, ptBR]) {
      let tree!: RenderedTree
      TestRenderer.act(() => {
        tree = TestRenderer.create(<View>
          <View><StatTile value={21} label={catalog.progressScreen.streak.longest} /></View>
          <View><StatTile state="loading" loadingLabel={catalog.calendar.loading} label={catalog.progressScreen.streak.longest} /></View>
          <View><StatTile state="empty" emptyLabel={catalog.progressScreen.window.bestWeekdayEmpty} label={catalog.progressScreen.streak.longest} /></View>
        </View>)
      })
      const config = Yoga.Config.create()
      config.setPointScaleFactor(0)
      const layout = buildLayout(tree.toJSON(), fontScale, config)
      try {
        layout.calculateLayout(412, undefined)
        const heights = []
        for (let index = 0; index < layout.getChildCount(); index++) {
          const tile = layout.getChild(index).getChild(0)
          const value = tile.getChild(0)
          const label = tile.getChild(1)
          const contentStart = tile.getComputedPadding(Yoga.EDGE_LEFT) + tile.getComputedBorder(Yoga.EDGE_LEFT)
          expect(contentStart, 'a tile is open paper: no padding and no line').toBe(0)
          expect(value.getComputedLeft()).toBeCloseTo(contentStart, 1)
          expect(label.getComputedLeft()).toBeCloseTo(contentStart, 1)
          expect(label.getComputedTop() - value.getComputedTop() - value.getComputedHeight()).toBeCloseTo(0, 1)
          expect(tile.getComputedHeight()).toBeCloseTo((kitType.fact.lineHeight + kitType.note.lineHeight) * fontScale, 1)
          heights.push(tile.getComputedHeight())
        }
        expect(heights).toEqual(Array(3).fill(heights[0]))
      } finally {
        layout.freeRecursive()
        config.free()
        TestRenderer.act(() => tree.unmount())
      }
    }
  })

  it.each([320, 360, 412].flatMap((width) => [1, 2].map((fontScale) => ({ width, fontScale }))))('contains each placeholder in its tile content at $width and font scale $fontScale', ({ width, fontScale }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale })
    for (const catalog of [en, ptBR]) {
      let tree!: RenderedTree
      TestRenderer.act(() => {
        tree = TestRenderer.create(
          <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 16 }}>
            {[1, 2, 3].map((key) => <StatTile key={key} state="loading" loadingLabel={catalog.calendar.loading} label={catalog.calendar.bestStreak} />)}
          </View>,
        )
      })
      const host = tree.toJSON()
      const config = Yoga.Config.create()
      config.setPointScaleFactor(0)
      const layout = buildLayout(host, fontScale, config)
      try {
        layout.calculateLayout(width, undefined)
        expect(layout.getComputedWidth()).toBe(width)
        const tiles = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'stat-tile-loading')
        expect(tiles).toHaveLength(3)
        for (let index = 0; index < layout.getChildCount(); index++) {
          const tile = layout.getChild(index)
          const value = tile.getChild(0)
          const placeholder = value.getChild(1)
          const contentLeft = tile.getComputedPadding(Yoga.EDGE_LEFT) + tile.getComputedBorder(Yoga.EDGE_LEFT)
          expect(contentLeft, 'a tile is open paper: no padding and no line').toBe(0)
          const contentRight = tile.getComputedWidth() - tile.getComputedPadding(Yoga.EDGE_RIGHT) - tile.getComputedBorder(Yoga.EDGE_RIGHT)
          const placeholderLeft = value.getComputedLeft() + placeholder.getComputedLeft()
          expect(placeholderLeft).toBeGreaterThanOrEqual(contentLeft - 0.5)
          expect(placeholderLeft + placeholder.getComputedWidth()).toBeLessThanOrEqual(contentRight + 0.5)
          expect(placeholder.getComputedWidth()).toBeGreaterThan(0)
          expect(placeholder.getComputedWidth()).toBeLessThanOrEqual(64)
          expect(tile.getComputedHeight()).toBeCloseTo((kitType.fact.lineHeight + kitType.note.lineHeight) * fontScale, 1)
          expect(value.getComputedLeft()).toBeCloseTo(contentLeft, 1)
          expect(tile.getChild(1).getComputedLeft()).toBeCloseTo(contentLeft, 1)
          expect(tile.getChild(1).getComputedTop() - value.getComputedTop() - value.getComputedHeight()).toBeCloseTo(0, 0)
          expect(value.getComputedHeight()).toBeCloseTo(kitType.fact.lineHeight * fontScale, 0)
          expect(tiles[index]!.props.accessibilityRole).toBe('progressbar')
          expect(tiles[index]!.props.accessibilityLabel).toBe(catalog.calendar.loading)
          expect(tiles[index]!.findAll((child) => typeof child.type === 'string' && child.props.accessibilityElementsHidden === true && child.props.importantForAccessibility === 'no-hide-descendants' && child.props.testID !== 'skeleton-unit-fill')).toHaveLength(2)
        }
      } finally {
        layout.freeRecursive()
        config.free()
        TestRenderer.act(() => tree.unmount())
      }
    }
  })
})
