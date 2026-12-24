import React from 'react'
import { StyleSheet, type ViewStyle } from 'react-native'
import Yoga from 'yoga-layout'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { describe, expect, it, vi } from 'vitest'
import { HabitScheduleCorrections } from '@/components/habits/habit-form-fields/habit-understanding'
import { buildHabitUnderstandingLabels } from '@orbit/shared/utils'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))


type Measure = number | string | undefined
function setSize(node: ReturnType<typeof Yoga.Node.createWithConfig>, style: ViewStyle) {
  const size = (value: Measure, set: (n: number) => void, percent: (n: number) => void) => {
    if (typeof value === 'number') set(value)
    else if (typeof value === 'string' && value.endsWith('%')) percent(Number.parseFloat(value))
  }
  size(style.width as Measure, (n) => node.setWidth(n), (n) => node.setWidthPercent(n))
  size(style.height as Measure, (n) => node.setHeight(n), (n) => node.setHeightPercent(n))
  size(style.maxWidth as Measure, (n) => node.setMaxWidth(n), (n) => node.setMaxWidthPercent(n))
  size(style.minWidth as Measure, (n) => node.setMinWidth(n), (n) => node.setMinWidthPercent(n))
  size(style.minHeight as Measure, (n) => node.setMinHeight(n), (n) => node.setMinHeightPercent(n))
  if (typeof style.flexGrow === 'number') node.setFlexGrow(style.flexGrow)
  if (typeof style.flexShrink === 'number') node.setFlexShrink(style.flexShrink)
  if (typeof style.flexBasis === 'number') node.setFlexBasis(style.flexBasis)
}
const styleOf = (host: { props: { style?: unknown } }) => StyleSheet.flatten(typeof host.props.style === 'function' ? (host.props.style as (state: { pressed: boolean }) => unknown)({ pressed: false }) : host.props.style) as ViewStyle

describe('native habit understanding geometry', () => {
  it.each([320, 360, 393, 412, 1280].flatMap((width) => (['en', 'pt-BR'] as const).flatMap((locale) => [false, true].map((proposed) => ({ width, proposed, locale })))))('keeps seven day targets contained without overlap in $locale at $width, proposed: $proposed', ({ width, proposed, locale }) => {
    const messages = locale === 'en' ? en : ptBR
    const labels = buildHabitUnderstandingLabels((key) => key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown>)[part], messages) as string)
    const dayOptions = Object.entries(messages.dates.daysShort).map(([day, label]) => ({ value: day.charAt(0).toUpperCase() + day.slice(1), label, accessibleLabel: day }))
    let tree!: ReturnType<typeof renderer.create>
    void renderer.act(() => {
      tree = renderer.create(<HabitScheduleCorrections days={['Monday']} dayOptions={dayOptions} quantity={3} showCount={false} proposed={proposed} labels={labels}
        onToggleDay={vi.fn()} onQuantityChange={vi.fn()} />)
    })
    const dayRow = tree.root.findAll((node) => String(node.type) === 'View' && node.props.accessibilityLabel === labels.days)[0]!
    const dayStyle = StyleSheet.flatten(dayRow.props.style) as ViewStyle
    const config = Yoga.Config.create()
    config.setPointScaleFactor(0)
    const wrapper = Yoga.Node.createWithConfig(config)
    wrapper.setWidth(Math.min(width, 592) - 32)
    const card = wrapper
    const row = Yoga.Node.createWithConfig(config)
    row.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
    row.setJustifyContent(dayStyle.justifyContent === 'space-between' ? Yoga.JUSTIFY_SPACE_BETWEEN : Yoga.JUSTIFY_FLEX_START)
    row.setFlexWrap(dayStyle.flexWrap === 'wrap' ? Yoga.WRAP_WRAP : Yoga.WRAP_NO_WRAP)
    row.setGap(Yoga.GUTTER_ALL, (dayStyle.gap as number | undefined) ?? 0)
    setSize(row, dayStyle)
    card.insertChild(row, 0)
    const targets = dayOptions.map((day, index) => {
      const host = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === day.accessibleLabel)[0]!
      let cellHost = host.parent
      while (cellHost && !(String(cellHost.type) === 'View' && styleOf(cellHost).width === 42)) cellHost = cellHost.parent
      const cell = Yoga.Node.createWithConfig(config)
      setSize(cell, styleOf(cellHost!))
      const target = Yoga.Node.createWithConfig(config)
      setSize(target, styleOf(host))
      cell.insertChild(target, 0)
      row.insertChild(cell, index)
      return target
    })
    try {
      wrapper.calculateLayout(undefined, undefined, Yoga.DIRECTION_LTR)
      for (const target of targets) {
        const cell = target.getParent()!
        expect(cell.getComputedLeft()).toBeGreaterThanOrEqual(0)
        expect(cell.getComputedLeft() + target.getComputedWidth()).toBeLessThanOrEqual(row.getComputedWidth() + 0.001)
        expect(target.getComputedHeight()).toBeGreaterThanOrEqual(44)
        expect(target.getComputedWidth()).toBeGreaterThanOrEqual(24)
        expect(cell.getComputedTop()).toBe(targets[0]!.getParent()!.getComputedTop())
      }
      for (let index = 1; index < targets.length; index++) {
        const previous = targets[index - 1]!.getParent()!
        const target = targets[index]!.getParent()!
        expect(target.getComputedLeft()).toBeGreaterThanOrEqual(previous.getComputedLeft() + previous.getComputedWidth() - 0.001)
      }
      expect(dayStyle.flexWrap ?? 'nowrap').toBe('nowrap')
      for (const target of targets) expect(target.getComputedWidth()).toBeCloseTo(targets[0]!.getComputedWidth(), 0)
    } finally {
      wrapper.freeRecursive()
      config.free()
      void renderer.act(() => tree.update(<></>))
    }
  })
})
