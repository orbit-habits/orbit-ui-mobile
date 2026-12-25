import React, { useState } from 'react'
import { StyleSheet, View, type TextStyle } from 'react-native'
import { Resvg } from '@resvg/resvg-js'
import { act, create, type ReactTestInstance } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PortalHost } from '@rn-primitives/portal'
import { SPACING } from '@orbit/shared/theme'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { testI18n } from '@/__tests__/support/i18n'
import { __resetTestHostConfig, __setWindowDimensions } from '@/test-mocks/react-native'

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT('pt-BR'), i18n: { language: 'pt-BR' } }),
}))

const t = testI18n.getFixedT('pt-BR')
const NAME = 'Hábito número 12'
const geist = require.resolve('@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf')
const textWidth = (label: string, size: number) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="100"><text y="60" font-family="Geist" font-size="${size}">${label}</text></svg>`
  const box = new Resvg(svg, { font: { fontFiles: [geist], loadSystemFonts: false } }).getBBox()
  return box ? Math.ceil(box.x + box.width) : 0
}

let tree: GeometryTree | null = null
afterEach(async () => {
  if (tree) await act(() => tree!.unmount())
  tree = null
  __resetTestHostConfig()
})

describe('HabitChecklist edit row at 320 dp', () => {
  it.each([
    { inset: SPACING.s24 + SPACING.s16 },
    { inset: SPACING.s16 },
  ])('shows 12 characters of the item name with a margin of $inset', async ({ inset }) => {
    __setWindowDimensions({ width: 320, height: 915, scale: 3.375, fontScale: 1 })
    await act(() => {
      tree = create(<View style={{ width: 320, paddingHorizontal: inset }}><HabitChecklist editable items={[{ text: NAME, isChecked: false }]} onItemsChange={vi.fn()} /></View>)
    })
    const label = t('habits.form.checklistItemLabel', { n: 1 })
    const field = measureSafeArea(tree!.toJSON(), (host) => host.type === 'TextInput' && host.props.accessibilityLabel === label ? 'field' : undefined, { width: 320, height: 915 }, 3.375).get('field')!
    const style = StyleSheet.flatten(tree!.root.findAll((node) => String(node.type) === 'TextInput' && node.props.accessibilityLabel === label)[0]!.props.style as TextStyle)
    expect(field.width).toBeGreaterThanOrEqual(110)
    expect(field.width - 2 * Number(style.paddingHorizontal)).toBeGreaterThanOrEqual(textWidth(NAME.slice(0, 12), Number(style.fontSize)))
  })

  it('keeps move up, move down, duplicate and remove reachable by name in the row menu', async () => {
    __setWindowDimensions({ width: 320, height: 915, scale: 3.375, fontScale: 1 })
    let current: ChecklistItem[] = [{ text: 'Primeiro passo', isChecked: false }, { text: NAME, isChecked: false }]
    function Harness() {
      const [items, setItems] = useState(current)
      current = items
      return <View><PortalHost /><HabitChecklist editable items={items} onItemsChange={setItems} /></View>
    }
    await act(() => { tree = create(<Harness />) })
    const pressables = () => tree!.root.findAll((node) => String(node.type) === 'Pressable')
    const named = (label: string): ReactTestInstance => pressables().find((node) => node.props.accessibilityLabel === label
      || node.findAll((child) => String(child.type) === 'Text' && child.props.children === label).length > 0)!
    const run = async (row: number, label: string) => {
      const triggers = pressables().filter((node) => node.props.accessibilityLabel === t('habits.actions.more'))
      expect(triggers).toHaveLength(current.length)
      await act(() => { (triggers[row]!.props.onPress as () => void)() })
      await act(() => { (named(label).props.onPress as () => void)() })
    }
    await run(1, t('habits.form.moveChecklistItemUp'))
    expect(current.map((item) => item.text)).toEqual([NAME, 'Primeiro passo'])
    await run(0, t('habits.form.moveChecklistItemDown'))
    expect(current.map((item) => item.text)).toEqual(['Primeiro passo', NAME])
    await run(1, t('habits.form.duplicateChecklistItem'))
    expect(current.map((item) => item.text)).toEqual(['Primeiro passo', NAME, NAME])
    await run(2, t('habits.form.removeChecklistItem'))
    expect(current.map((item) => item.text)).toEqual(['Primeiro passo', NAME])
  })

  it('keeps the inline row actions at 411 dp', async () => {
    __setWindowDimensions({ width: 411, height: 915, scale: 2.625, fontScale: 1 })
    await act(() => { tree = create(<HabitChecklist editable items={[{ text: NAME, isChecked: false }]} onItemsChange={vi.fn()} />) })
    const labels = tree!.root.findAll((node) => String(node.type) === 'Pressable').map((node) => node.props.accessibilityLabel as string)
    expect(labels).toEqual(expect.arrayContaining(['moveChecklistItemUp', 'moveChecklistItemDown', 'duplicateChecklistItem', 'removeChecklistItem'].map((key) => t(`habits.form.${key}`))))
    expect(labels).not.toContain(t('habits.actions.more'))
  })
})

describe('HabitChecklist with many steps', () => {
  const steps = Array.from({ length: 50 }, (_, index) => ({ text: `Passo ${index + 1}`, isChecked: false }))
  function Harness({ editable }: Readonly<{ editable: boolean }>) {
    const [items, setItems] = useState<ChecklistItem[]>(steps)
    return <View><PortalHost /><HabitChecklist editable={editable} interactive={!editable} items={items} onItemsChange={setItems}
      onToggle={(index) => setItems(items.map((item, i) => (i === index ? { ...item, isChecked: !item.isChecked } : item)))} /></View>
  }
  const hosts = (type: string, label: string) => tree!.root.findAll((node) => String(node.type) === type && node.props.accessibilityLabel === label)

  it('draws only the step that a person writes in', async () => {
    await act(() => { tree = create(<Harness editable />) })
    const field = (n: number) => hosts('TextInput', t('habits.form.checklistItemLabel', { n }))[0]!
    const others = [1, 2, 4, 50].map((n) => ({ n, handler: field(n).props.onChangeText }))
    await act(() => { (field(3).props.onChangeText as (value: string) => void)('Passo novo') })
    expect(field(3).props.value).toBe('Passo novo')
    for (const { n, handler } of others) expect(field(n).props.onChangeText).toBe(handler)
  })

  it('draws only the step that a person checks', async () => {
    await act(() => { tree = create(<Harness editable={false} />) })
    const row = (n: number) => hosts('Pressable', `Passo ${n}`)
    const before = row(7)[0]!.props.onPress
    await act(() => { (row(3)[0]!.props.onPress as () => void)() })
    expect(row(3).some((node) => (node.props.accessibilityState as { checked?: boolean } | undefined)?.checked === true)).toBe(true)
    expect(row(7)[0]!.props.onPress).toBe(before)
  })
})
