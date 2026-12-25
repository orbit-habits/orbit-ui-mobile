import React from 'react'
import { Pressable } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { DateField } from '@/components/ui/date-field'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { __getFocusedNativeTag } from '@/test-mocks/react-native'
import { createTokensV2, radius } from '@/lib/theme'
import { controlStyle, expectPressPaint, pressFace, shownIconColor } from '@/__tests__/support/press-feedback'

vi.unmock('@/components/ui/date-field')

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { weekStartDay: 0 } }),
}))

const themeState = vi.hoisted(() => ({ mode: 'dark', reducedMotion: false }))
vi.mock('@/lib/motion', () => ({ usePrefersReducedMotion: () => themeState.reducedMotion }))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: themeState.mode }),
}))

const TestRenderer = require('react-test-renderer')
const pressCases = (['dark', 'light'] as const).flatMap((mode) =>
  [false, true].flatMap((reducedMotion) =>
    ['', '2025-06-15'].map((value) => ({ mode, reducedMotion, value }))))

function flatten(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten))
  if (style && typeof style === 'object') return style as Record<string, unknown>
  return {}
}

function render(element: React.ReactElement) {
  let tree: any
  TestRenderer.act(() => {
    tree = TestRenderer.create(element)
  })
  return tree
}

it('writes the names of the week days as they are, not in capitals', () => {
  const tree = render(<DateField value="2025-06-15" onChange={vi.fn()} />)
  TestRenderer.act(() => tree.root.findAllByType(Pressable)[0].props.onPress())
  const texts = tree.root.findAll((node: any) => String(node.type) === 'Text')
  expect(texts.length).toBeGreaterThan(30)
  expect(texts.filter((text: any) => flatten(text.props.style).textTransform)).toEqual([])
  TestRenderer.act(() => tree.unmount())
})

function pressScaleLayer(target: any) {
  const face = pressFace(target)
  if (face) return face
  let node = target.parent
  while (node && node.props['data-slot'] !== 'press-scale') node = node.parent
  return node
}

function expectPressScale(target: any, scale: number) {
  expect(flatten(pressScaleLayer(target).props.style).transform).toEqual([{ scale: 1 }])
  TestRenderer.act(() => target.props.onPressIn())
  expect(flatten(pressScaleLayer(target).props.style).transform).toEqual([{ scale }])
  TestRenderer.act(() => target.props.onPressOut())
  expect(flatten(pressScaleLayer(target).props.style).transform).toEqual([{ scale: 1 }])
}

function dayTargets(tree: any) {
  return tree.root
    .findAllByType(Pressable)
    .filter((node: any) => typeof node.props.accessibilityState?.selected === 'boolean')
}

const NAVIGATION_LABELS = ['common.previousMonth', 'common.selectYear', 'common.nextMonth']

describe('DateField (mobile)', () => {
  it.each(pressCases)('paints trigger and days in $mode (reduced motion: $reducedMotion, value: $value)', ({ mode, reducedMotion, value }) => {
    themeState.mode = mode
    themeState.reducedMotion = reducedMotion
    const tokens = createTokensV2('purple', mode)
    const tree = render(<DateField value={value} onChange={vi.fn()} />)
    const trigger = tree.root.findByType('Pressable')
    expectPressPaint(trigger, { fill: tokens.bgHoverOpaque, overlay: true, borderRadius: 0, scale: reducedMotion ? 1 : 0.96 })
    expectPressScale(trigger, reducedMotion ? 1 : 0.96)
    const icon = () => shownIconColor(trigger)
    expect(icon()).toBe(tokens.fg3)
    TestRenderer.act(() => trigger.props.onPressIn())
    expect(icon()).toBe(tokens.fg2)
    TestRenderer.act(() => trigger.props.onPressOut())
    expect(icon()).toBe(tokens.fg3)
    if (!value) {
      const text = trigger.findAllByType('Text')[0]
      expect(flatten(text.props.style).color).toBe(tokens.fg3)
      TestRenderer.act(() => trigger.props.onPressIn())
      expect(flatten(text.props.style).color).toBe(tokens.fg2)
      TestRenderer.act(() => trigger.props.onPressOut())
      expect(flatten(text.props.style).color).toBe(tokens.fg3)
    }
    TestRenderer.act(() => trigger.props.onPress())
    const days = tree.root.findAllByType('Pressable').filter((node: { props: { accessibilityState?: { selected?: boolean } } }) => typeof node.props.accessibilityState?.selected === 'boolean')
    expect(days.length).toBeGreaterThanOrEqual(28)
    for (const day of days) {
      const text = day.findAllByType('Text')[0]
      const restingText = flatten(text.props.style)
      expectPressPaint(day, { fill: createTokensV2('purple', mode === 'dark' ? 'light' : 'dark').bgHover, borderRadius: radius.full, scale: reducedMotion ? 1 : 0.96 })
      expectPressScale(day, reducedMotion ? 1 : 0.96)
      expect(flatten(day.props.style).minHeight).toBe(44)
      TestRenderer.act(() => day.props.onPressIn())
      const sheet = createTokensV2('purple', mode === 'dark' ? 'light' : 'dark')
      expect(flatten(text.props.style).color).toBe(restingText.color === sheet.fg3 ? sheet.fg2 : restingText.color)
      TestRenderer.act(() => day.props.onPressOut())
      expect(flatten(text.props.style)).toEqual(restingText)
    }
    TestRenderer.act(() => tree.unmount())
    themeState.mode = 'dark'
    themeState.reducedMotion = false
  })
  it.each(['dark', 'light'] as const)('paints month and year controls with the hover role in %s', (mode) => {
    themeState.mode = mode
    const tokens = createTokensV2('purple', mode)
    const tree = render(<DateField value="2025-06-15" onChange={vi.fn()} />)
    TestRenderer.act(() => tree.root.findByType(Pressable).props.onPress())
    const navigation = tree.root.findAllByType(MotionPressable).filter((node: { props: { accessibilityLabel?: string } }) => NAVIGATION_LABELS.includes(String(node.props.accessibilityLabel)))
    expect(navigation.map((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel)).toEqual(['common.previousMonth', 'common.selectYear', 'common.nextMonth'])
    for (const control of navigation) {
      expect(flatten(control.props.style({ pressed: false })).backgroundColor).toBeUndefined()
      expect(flatten(control.props.style({ pressed: true }))).toMatchObject({
        overflow: 'hidden',
        borderRadius: radius.sm,
      })
    }
    const [previous, year, next] = navigation
    expect(year.props.accessibilityState).toMatchObject({ expanded: false })
    TestRenderer.act(() => year.props.onPress())
    expect(year.props.accessibilityState).toMatchObject({ expanded: true })
    TestRenderer.act(() => year.props.onPress())
    expect(year.props.accessibilityState).toMatchObject({ expanded: false })
    TestRenderer.act(() => year.props.onPress())
    for (const control of [previous, next]) {
      expect(control.props.disabled).toBe(true)
      expect(flatten(control.props.style({ pressed: true })).backgroundColor).toBeUndefined()
    }
    expect(flatten(year.props.style({ pressed: true }))).toMatchObject({ overflow: 'hidden', borderRadius: radius.sm })
    TestRenderer.act(() => tree.unmount())
    themeState.mode = 'dark'
  })

  it('draws its field trigger as one line under the words, with no fill', () => {
    const tree = render(<DateField value="2025-06-15" onChange={vi.fn()} />)
    const tokens = createTokensV2('purple', 'dark')
    const trigger = tree.root.findByType(Pressable)
    const triggerStyle = controlStyle(trigger)

    expect(triggerStyle.backgroundColor).toBeUndefined()
    expect(triggerStyle).toMatchObject({ borderBottomWidth: 1.5, borderBottomColor: tokens.hairlineStrong })
    expect(shownIconColor(trigger)).toBe(tokens.fg3)
  })

  it('gives every day control a 44 by 44 target around its 36px circle', () => {
    const tree = render(<DateField value="2025-06-15" onChange={vi.fn()} />)

    const [trigger] = tree.root.findAllByType(Pressable)
    TestRenderer.act(() => {
      trigger.props.onPress()
    })

    const targets = dayTargets(tree)
    expect(targets.length).toBeGreaterThan(0)

    for (const target of targets) {
      const targetStyle = flatten(
        typeof target.props.style === 'function'
          ? target.props.style({ pressed: false })
          : target.props.style,
      )
      expect(targetStyle.width, 'the target fills its grid column and never scales').toBe(`${100 / 7}%`)
      expect(flatten(pressScaleLayer(target).props.style).width).toBeUndefined()
      expect(targetStyle.minHeight).toBe(44)

      const circle = target.findAllByType('View').find((view: { props: { style: unknown } }) => flatten(view.props.style).width === 36)!
      const circleStyle = flatten(circle.props.style)
      expect(circleStyle.width).toBe(36)
      expect(circleStyle.height).toBe(36)
    }
  })

  it.each(['days', 'years'])('paints every navigation target in %s mode and clears the fill on release', (mode) => {
    const tree = render(<DateField value="2025-06-15" onChange={vi.fn()} />)
    const tokens = createTokensV2('purple', 'dark')
    TestRenderer.act(() => tree.root.findByType(Pressable).props.onPress())
    const control = (label: string) => tree.root.findAllByType(MotionPressable).find(
      (node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === label,
    )!
    if (mode === 'years') TestRenderer.act(() => control('common.selectYear').props.onPress())
    for (const label of ['common.previousMonth', 'common.selectYear', 'common.nextMonth']) {
      const target = control(label)
      const resting = flatten(target.props.style({ pressed: false }))
      const pressed = flatten(target.props.style({ pressed: true }))
      expect(target.props.hitSlop).toBeUndefined()
      expect(resting.minHeight ?? resting.height).toBeGreaterThanOrEqual(44)
      expect(resting.minWidth ?? resting.width).toBeGreaterThanOrEqual(44)
      expect(pressed).toMatchObject({ borderRadius: radius.sm, overflow: 'hidden' })
      expect(pressed.backgroundColor).toBe(target.props.disabled ? undefined : createTokensV2('purple', 'light').bgHover)
      expect(resting.backgroundColor).toBeUndefined()
      if (label !== 'common.selectYear') expect(target.props.disabled).toBe(mode === 'years')
    }
    TestRenderer.act(() => tree.unmount())
  })

  it('reports the picked day as a canonical date', () => {
    const onChange = vi.fn()
    const tree = render(<DateField value="2025-06-15" onChange={onChange} />)

    const [trigger] = tree.root.findAllByType(Pressable)
    TestRenderer.act(() => {
      trigger.props.onPress()
    })

    const targets = dayTargets(tree)
    TestRenderer.act(() => {
      targets[10]!.props.onPress()
    })

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0]![0]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('opens again on the month of the chosen date after the person browsed away', () => {
    const tree = render(<DateField value="2025-06-15" onChange={vi.fn()} />)
    const trigger = () => tree.root.findAllByType(Pressable)[0]
    const chosen = () => dayTargets(tree).filter((node: any) => node.props.accessibilityState.selected)
    TestRenderer.act(() => trigger().props.onPress())
    expect(chosen()).toHaveLength(1)
    const next = tree.root.findAllByType(Pressable).find((node: any) => node.props.accessibilityLabel === 'common.nextMonth')
    TestRenderer.act(() => next.props.onPress())
    TestRenderer.act(() => next.props.onPress())
    expect(chosen()).toHaveLength(0)
    TestRenderer.act(() => trigger().props.onPress())
    expect(chosen()).toHaveLength(1)
    TestRenderer.act(() => tree.unmount())
  })
})

it('returns native focus to the trigger on a caller focus request', () => {
  const tree = render(<DateField label="End date" value="2026-11-01" onChange={vi.fn()} />)
  TestRenderer.act(() => { tree.update(<DateField label="End date" value="" onChange={vi.fn()} focusRequest={1} />) })
  const trigger = tree.root.findByType('Pressable')
  expect(__getFocusedNativeTag()).toBe(trigger.props.__nativeTag)
  TestRenderer.act(() => { tree.unmount() })
})
