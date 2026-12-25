import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { Resvg } from '@resvg/resvg-js'
import { afterEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { collectSegmentCallSites, segmentTranslation } from '../../../../../packages/shared/src/test-support/segmented-control-inventory'
import { resolve } from 'node:path'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { SIZES } from '@/components/kit/sizes'
import { KIT_FONT_SCALE } from '@/lib/theme'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const TestRenderer = require('react-test-renderer') as typeof import('react-test-renderer')
const segmentSites = collectSegmentCallSites(resolve(process.cwd(), '../..'), 'mobile')
const calendarKeys = segmentSites.find((site) => site.path === 'app/(tabs)/calendar/_components/use-calendar-screen-state.tsx')!.optionKeys

afterEach(__resetTestHostConfig)

function textWidth(label: string, size: number, spacing: number) {
  const font = require.resolve('@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="100"><text y="50" font-family="Geist" letter-spacing="${spacing}" font-size="${size}">${label}</text></svg>`
  const bounds = new Resvg(svg, { font: { fontFiles: [font], loadSystemFonts: false } }).getBBox()!
  return Math.ceil(bounds.x + bounds.width)
}

const roomAt = (width: number) => width - 2 * SIZES.top.side - SIZES.top.views - 2 * TOUCH_TARGET_MIN

type Tree = ReturnType<typeof TestRenderer.create>
type Setup = { width: number; fontScale: number; labels: string[]; room?: number; value?: string; onChange?: (value: string) => void; disabled?: boolean }

async function render({ width, fontScale, labels, room = roomAt(width), value = '0', onChange = vi.fn(), disabled }: Setup) {
  __setWindowDimensions({ width, height: 915, scale: 1, fontScale })
  let tree!: Tree
  await TestRenderer.act(() => {
    tree = TestRenderer.create(<View style={{ width }}><SegmentedControl label="Views" value={value} onChange={onChange} disabled={disabled}
      options={labels.map((label, index) => ({ value: String(index), label })) as unknown as React.ComponentProps<typeof SegmentedControl>['options']} /></View>)
  })
  const scale = Math.min(fontScale, KIT_FONT_SCALE)
  await TestRenderer.act(() => {
    const frame = tree.root.findAll((node) => node.props.testID === 'segment-frame')[0]!
    ;(frame.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: room, height: 48 } } })
    for (const word of tree.root.findAll((node) => String(node.type) === 'Text' && node.props.testID === 'segment-measure')) {
      const style = StyleSheet.flatten(word.props.style as StyleProp<TextStyle>)
      const w = textWidth(String(word.props.children), style.fontSize! * scale, (style.letterSpacing ?? 0) * scale)
      ;(word.props.onTextLayout as (event: unknown) => void)({ nativeEvent: { lines: [{ text: String(word.props.children), width: w, height: style.lineHeight! * scale, x: 0, y: 0, ascender: 0, capHeight: 0, descender: 0, xHeight: 0 }] } })
    }
  })
  const words = () => tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'radio')
  const trigger = () => tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.testID === 'segmented-trigger')
  return { tree, words, trigger, scale, unmount: () => TestRenderer.act(() => tree.unmount()) }
}

const labelsOf = (messages: typeof en) => calendarKeys.map((key) => segmentTranslation(messages, key))

it('has four calendar views, and the language keys exist', () => {
  expect(calendarKeys).toHaveLength(4)
  for (const messages of [en, ptBR]) for (const label of labelsOf(messages)) expect(label.length).toBeGreaterThan(0)
})

const gapOf = (size: number) => ({ 15: SIZES.views.gapTight, 17: SIZES.views.gapSmall })[size] ?? SIZES.views.gap

it.each(['en', 'pt-BR'].flatMap((locale) => [320, 360, 384, 412].flatMap((width) => [1, 1.3, 1.6, 2].map((fontScale) => ({ locale, width, fontScale })))))(
  'shows the four $locale views at $width with text scale $fontScale as words that fit, or as one menu, and never as cut words',
  async ({ locale, width, fontScale }) => {
    const labels = labelsOf(locale === 'en' ? en : ptBR)
    const room = roomAt(width)
    const view = await render({ width, fontScale, labels })
    try {
      const words = view.words()
      if (words.length > 0) {
        expect(words).toHaveLength(4)
        const look = StyleSheet.flatten(words[0]!.findAll((node) => String(node.type) === 'Text')[0]!.props.style as StyleProp<TextStyle>)
        const widths = labels.map((label) => textWidth(label, look.fontSize! * view.scale, (look.letterSpacing ?? 0) * view.scale))
        const gap = gapOf(look.fontSize!)
        expect(widths.reduce((sum, w) => sum + w, 0) + 3 * gap, `the words and their gaps fit the room ${JSON.stringify({ size: look.fontSize, gap, widths })}`).toBeLessThanOrEqual(room)
        for (const word of words) {
          const box = StyleSheet.flatten(word.props.style as StyleProp<ViewStyle>)
          expect(box.minHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN)
          expect(word.findAll((node) => String(node.type) === 'Text')[0]!.props.numberOfLines).toBeUndefined()
        }
        expect(view.trigger()).toHaveLength(0)
      } else {
        const trigger = view.trigger()
        expect(trigger).toHaveLength(1)
        expect(StyleSheet.flatten(trigger[0]!.props.style as StyleProp<ViewStyle>).minHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN)
        expect(trigger[0]!.props.accessibilityLabel).toBe(`Views: ${labels[0]}`)
        const narrow = labels.map((label) => textWidth(label, 15 * view.scale, -0.52 * view.scale))
        expect(narrow.reduce((sum, w) => sum + w, 0) + 3 * SIZES.views.gapTight, 'the menu only shows when the small words do not fit').toBeGreaterThan(room)
      }
    } finally { await view.unmount() }
  },
)

it('keeps the four Portuguese views as words, with 8 or more to spare, in a 288 wide row at the normal size', async () => {
  const labels = labelsOf(ptBR)
  const view = await render({ width: 320, fontScale: 1, labels, room: 288 })
  try {
    expect(view.words()).toHaveLength(4)
    const look = StyleSheet.flatten(view.words()[0]!.findAll((node) => String(node.type) === 'Text')[0]!.props.style as StyleProp<TextStyle>)
    const gap = gapOf(look.fontSize!)
    expect(288 - labels.reduce((sum, label) => sum + textWidth(label, look.fontSize!, look.letterSpacing ?? 0), 0) - 3 * gap).toBeGreaterThanOrEqual(8)
  } finally { await view.unmount() }
})

it.each([['Today', 'All', 'General'], ['Hoje', 'Todos', 'Geral'], labelsOf(ptBR)])('gives each short word, such as %s and %s, a press area of 44 with no larger reach than the gap', async (...labels) => {
  const view = await render({ width: 360, fontScale: 1, labels })
  try {
    for (const [index, word] of view.words().entries()) {
      const look = StyleSheet.flatten(word.findAll((node) => String(node.type) === 'Text')[0]!.props.style as StyleProp<TextStyle>)
      const { left, right } = word.props.hitSlop as { left: number; right: number }
      expect(textWidth(labels[index]!, look.fontSize!, look.letterSpacing ?? 0) + left + right, labels[index]).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN - 1)
      expect(left).toBeLessThanOrEqual(gapOf(look.fontSize!))
    }
  } finally { await view.unmount() }
})

it('marks one word as chosen and reports a press on another word once, and none on the chosen word', async () => {
  const onChange = vi.fn()
  const labels = labelsOf(en)
  const view = await render({ width: 412, fontScale: 1, labels, value: '1', onChange })
  try {
    const words = view.words()
    expect(words.map((word) => (word.props.accessibilityState as { checked: boolean }).checked)).toEqual([false, true, false, false])
    await TestRenderer.act(() => (words[1]!.props.onPress as () => void)())
    expect(onChange).not.toHaveBeenCalled()
    await TestRenderer.act(() => (words[3]!.props.onPress as () => void)())
    expect(onChange).toHaveBeenCalledExactlyOnceWith('3')
  } finally { await view.unmount() }
})

it('folds into one menu that names the chosen view when the row is very narrow, and the menu holds every view', async () => {
  const labels = labelsOf(en)
  const view = await render({ width: 320, fontScale: 2, labels, room: 120, value: '2' })
  try {
    expect(view.words()).toHaveLength(0)
    const trigger = view.trigger()[0]!
    expect(trigger.props.accessibilityLabel).toBe(`Views: ${labels[2]}`)
    expect(trigger.props.accessibilityRole).toBe('button')
    await TestRenderer.act(() => (trigger.props.onPress as () => void)())
    const items = view.tree.root.findAll((node) => node.props.accessibilityRole === 'checkbox' || node.props.accessibilityRole === 'menuitem' || node.props.accessibilityRole === 'radio')
    expect(items.length).toBeGreaterThanOrEqual(4)
  } finally { await view.unmount() }
})

it('lets no word be pressed while the control is disabled', async () => {
  const view = await render({ width: 412, fontScale: 1, labels: labelsOf(en), disabled: true })
  try {
    for (const word of view.words()) expect(word.props.disabled).toBe(true)
  } finally { await view.unmount() }
})

it('keeps every word of a multiword view whole', async () => {
  const view = await render({ width: 320, fontScale: 2, labels: ['All habits', 'General'], room: 140 })
  try {
    for (const text of view.tree.root.findAll((node) => String(node.type) === 'Text' && node.props.testID !== 'segment-measure')) {
      expect(text.props.numberOfLines).toBeUndefined()
    }
  } finally { await view.unmount() }
})
