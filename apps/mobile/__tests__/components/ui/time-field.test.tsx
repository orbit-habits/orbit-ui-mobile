import React, { Profiler, useState } from 'react'
import type { Time24 } from '@orbit/shared/contracts/forms'
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native'
import Yoga, { type Node as YogaNode } from 'yoga-layout'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatLocaleTime } from '@orbit/shared/utils'
import { INTERACTION_FILL_CLEARANCE, SPACING, TOUCH_TARGET_MIN, motionPresets } from '@orbit/shared/theme'
import {
  __resetTestHostConfig,
  __setScrollToImpl,
} from '../../../test-mocks/react-native'

import { TimeField } from '@/components/ui/time-field'
import { PillButton } from '@/components/ui/pill-button'
import { GestureDetector } from 'react-native-gesture-handler'
import { createTokensV2 } from '@/lib/theme'
import { focusHost, withFocusProvenance } from '../../support/focus-provenance'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'
import { pressableStyle } from '@/__tests__/support/press-feedback'

const TestRenderer = require('react-test-renderer')

let mockUses24HourClock: boolean | undefined = true

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: mockUses24HourClock === undefined ? undefined : {
      uses24HourClock: mockUses24HourClock,
      timeZone: 'America/Sao_Paulo',
    },
  }),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key,
    i18n: { language: mockUses24HourClock ? 'pt-BR' : 'en-US' },
  }),
}))

function column(tree: any, columnLabel: string): any {
  const found = tree.root.findAll(
    (node: any) =>
      node.props?.accessibilityRole === 'radiogroup' &&
      node.props?.accessibilityLabel === columnLabel,
  )[0]
  if (!found) throw new Error(`Column not found: ${columnLabel}`)
  return found
}

function radioOption(tree: any, columnLabel: string, label: string): any {
  return column(tree, columnLabel).findAll(
    (node: any) =>
      node.props?.accessibilityRole === 'radio' && node.props?.accessibilityLabel === label,
  )[0]
}

async function openPicker(tree: any) {
  const [textTrigger] = tree.root.findAllByType(Pressable)
  await TestRenderer.act(async () => {
    await Promise.resolve()
    textTrigger.props.onPress()
  })
}

async function pressOption(tree: any, columnLabel: string, label: string) {
  const option = radioOption(tree, columnLabel, label)
  expect(option).toBeDefined()
  await TestRenderer.act(async () => {
    await Promise.resolve()
    return option.props.onPress()
  })
}

async function pressDone(tree: any) {
  const done = tree.root
    .findAllByType(Pressable)
    .find((node: any) =>
      node.findAll(
        (child: any) => child.type === 'Text' && child.props.children === 'common.done',
      ).length > 0,
    )
  if (!done) throw new Error('Done action not found')
  await TestRenderer.act(async () => {
    await Promise.resolve()
    return done.props.onPress()
  })
}

interface HostJson {
  type: string
  props: Record<string, unknown>
  children: (HostJson | string)[] | null
}

function hostChildren(element: HostJson): HostJson[] {
  return (element.children ?? []).filter((child): child is HostJson => typeof child !== 'string')
}

function findInputRow(json: HostJson | HostJson[] | null): HostJson | undefined {
  for (const element of Array.isArray(json) ? json : json ? [json] : []) {
    if (hostChildren(element).some((child) => child.type === 'TextInput')) return element
    const found = findInputRow(hostChildren(element))
    if (found) return found
  }
}

function layoutNode(element: HostJson): YogaNode {
  const declared = element.props.style
  const style = StyleSheet.flatten((typeof declared === 'function' ? declared({ pressed: true }) : declared) ?? {}) as ViewStyle
  const node = Yoga.Node.create()
  if (style.flexDirection === 'row') node.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
  if (style.alignItems === 'center') node.setAlignItems(Yoga.ALIGN_CENTER)
  if (typeof style.flex === 'number') node.setFlex(style.flex)
  if (typeof style.width === 'number') node.setWidth(style.width)
  if (typeof style.height === 'number') node.setHeight(style.height)
  if (typeof style.minHeight === 'number') node.setMinHeight(style.minHeight)
  applyBorderWidths(node, style)
  if (typeof style.paddingHorizontal === 'number') node.setPadding(Yoga.EDGE_HORIZONTAL, style.paddingHorizontal)
  if (typeof style.paddingRight === 'number') node.setPadding(Yoga.EDGE_RIGHT, style.paddingRight)
  hostChildren(element).forEach((child, index) => node.insertChild(layoutNode(child), index))
  return node
}

function ProfileTimeFields() {
  const [value, setValue] = useState<Time24 | ''>('')
  return (
    <>
      <TimeField label="Start" value={value} onChange={setValue} onClear={() => setValue('')} />
      <TimeField label="End" value="" onChange={vi.fn()} disabled={!value} />
    </>
  )
}

describe('TimeField', () => {
  it.each([
    { typed: '08:00', expected: '08:00', enabled: true },
    { typed: '8:13 pm', expected: '20:13', enabled: true },
    { typed: '12:00 am', expected: '00:00', enabled: true },
    { typed: '08:', expected: '08:', enabled: false },
    { typed: '25:00', expected: '25:00', enabled: false },
    { typed: '', expected: '', enabled: false },
  ])('reconciles "$typed" when the profile resolves its hour cycle, and keeps a text that is no hour', async ({ typed, expected, enabled }) => {
    mockUses24HourClock = undefined
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => { await Promise.resolve(); tree = TestRenderer.create(<ProfileTimeFields />) })
    const input = (label: string) => tree.root.findAllByType('TextInput').find(
      (node: { props: { accessibilityLabel: string } }) => node.props.accessibilityLabel === label,
    )
    expect(input('Start').props.keyboardType).toBe('default')
    TestRenderer.act(() => input('Start').props.onFocus())
    TestRenderer.act(() => input('Start').props.onChangeText(typed))
    mockUses24HourClock = true
    await TestRenderer.act(async () => { await Promise.resolve(); tree.update(<ProfileTimeFields />) })
    expect(input('Start').props.keyboardType).toBe('number-pad')
    expect(input('Start').props.value).toBe(enabled ? expected : typed)
    expect(input('End').props.editable).toBe(enabled)
    TestRenderer.act(() => input('Start').props.onBlur())
    expect(input('Start').props.value).toBe(expected)
    await TestRenderer.act(async () => { await Promise.resolve(); tree.unmount() })
  })

  it('does not commit a draft after the field becomes disabled while the profile resolves', async () => {
    mockUses24HourClock = undefined
    const onChange = vi.fn()
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(<TimeField label="Time" value="" onChange={onChange} />)
    })
    const input = () => tree.root.findByType('TextInput')
    TestRenderer.act(() => input().props.onFocus())
    TestRenderer.act(() => input().props.onChangeText('08'))
    expect(onChange).not.toHaveBeenCalled()
    mockUses24HourClock = true
    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree.update(<TimeField label="Time" value="" onChange={onChange} disabled />)
    })
    expect(input().props.editable).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
    await TestRenderer.act(async () => { await Promise.resolve(); tree.unmount() })
  })

  it('presents a committed time in 12-hour format when the preference changes while typing', async () => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => { await Promise.resolve(); tree = TestRenderer.create(<ProfileTimeFields />) })
    const input = () => tree.root.findAllByType('TextInput')[0]
    TestRenderer.act(() => input().props.onFocus())
    TestRenderer.act(() => input().props.onChangeText('20:13'))
    mockUses24HourClock = false
    await TestRenderer.act(async () => { await Promise.resolve(); tree.update(<ProfileTimeFields />) })
    expect(input().props.value).toBe('8:13 pm')
    TestRenderer.act(() => input().props.onBlur())
    expect(input().props.value).toBe('8:13 pm')
    expect(tree.root.findAllByType('TextInput')[1].props.editable).toBe(true)
    await TestRenderer.act(async () => { await Promise.resolve(); tree.unmount() })
  })


  it.each([true, false])('keeps every selected value tinted and ringed at rest and press with 24-hour clock %s', async (uses24HourClock) => {
    mockUses24HourClock = uses24HourClock
    let tree: any
    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(<TimeField value="21:00" onChange={vi.fn()} />)
    })
    await openPicker(tree)

    const selectedOptions = [
      radioOption(tree, 'common.hours', uses24HourClock ? '21' : '09'),
      radioOption(tree, 'common.minutes', '00'),
      ...(uses24HourClock ? [] : [radioOption(tree, 'common.amPm', 'PM')]),
    ]
    const unselected = radioOption(tree, 'common.hours', '07')
    const tokens = createTokensV2('purple', 'light')

    for (const option of [...selectedOptions, unselected]) {
      const resting = pressableStyle(option.findByType(Pressable), false)
      expect(resting).toMatchObject({ borderRadius: 12, overflow: 'hidden' })
      expect(resting.borderWidth ?? 0).toBe(0)
    }
    expect(pressableStyle(unselected.findByType(Pressable), true).backgroundColor).toBe(tokens.bgHover)
    for (const selected of selectedOptions) {
      for (const pressed of [false, true]) {
        expect(pressableStyle(selected.findByType(Pressable), pressed).backgroundColor).toBe(tokens.bgHover)
      }
      const label = selected.findAll((node: any) => node.type === 'Text')[0]
      expect(StyleSheet.flatten(label.props.style).color).toBe(tokens.fg1)
      const host = selected.findByType(Pressable)
      expect(pressableStyle(host, false)).toMatchObject({ borderRadius: 12, overflow: 'hidden' })
      expect(StyleSheet.flatten(host.findByProps({ testID: 'selection-ring' }).props.style)).toMatchObject({ top: 0, right: 0, bottom: 0, left: 0, borderWidth: 2, borderColor: tokens.primary, borderRadius: 12, transition: `border-color ${motionPresets.selection.enterDuration}ms cubic-bezier(${motionPresets.selection.enterEasing.join(',')})` })
      expect(selected.props.focusColor).toBe(tokens.fg1)
    }
  })

  it('keeps one ring on the focused time entry', async () => {
    let tree: any
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<TimeField value="" onChange={vi.fn()} label="Time" />)
      await Promise.resolve()
    })
    TestRenderer.act(() => tree.root.findByType('TextInput').props.onFocus())
    const row = tree.root.findAllByType('View').find((node: any) =>
      Array.isArray(node.props.style) && node.props.style[1]?.borderBottomColor !== undefined,
    )
    expect(row).toBeDefined()
    expect(row.props.style[1].outlineWidth ?? 0).toBe(0)
  })

  it('shows the focus border when the time entry also has an error', async () => {
    let tree: any
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<TimeField value="" onChange={vi.fn()} label="Time" error="Required" />)
      await Promise.resolve()
    })
    const row = () => tree.root.findAllByType('View').find((node: any) =>
      Array.isArray(node.props.style) && node.props.style[1]?.borderBottomColor !== undefined,
    )
    const errorColor = row().props.style[1].borderBottomColor
    TestRenderer.act(() => tree.root.findByType('TextInput').props.onFocus())
    expect(row().props.style[1].borderBottomColor).not.toBe(errorColor)
    TestRenderer.act(() => tree.root.findByType('TextInput').props.onBlur())
    expect(row().props.style[1].borderBottomColor).toBe(errorColor)
  })

  beforeEach(() => {
    mockUses24HourClock = true
    __resetTestHostConfig()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders the display value in the locale 24-hour format when uses24HourClock is true', async () => {
    let tree: any

    await TestRenderer.act(async () => {
await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="14:30" onChange={vi.fn()} placeholder="HH:MM" />),
      )
    })

    const [input] = tree.root.findAllByType('TextInput')
    expect(input.props.value).toBe(
      formatLocaleTime('14:30', 'pt-BR', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: false,
      }),
    )
  })

  it('offers every minute, so an odd minute like 07:13 is selectable in a 24-hour locale', async () => {
    const onChange = vi.fn()
    let tree: any

    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="14:30" onChange={onChange} placeholder="HH:MM" />),
      )
    })

    await openPicker(tree)
    await pressOption(tree, 'common.hours', '07')
    await pressOption(tree, 'common.minutes', '13')
    const done = tree.root.findAllByType(PillButton)[0]
    expect(done.props.size).toBe('sm')
    expect(done.props.matchedWidth).toBeFalsy()
    await pressDone(tree)

    expect(onChange).toHaveBeenCalledWith('07:13')
  })

  it('keeps the canonical HH:MM value for an odd minute picked in a 12-hour locale', async () => {
    mockUses24HourClock = false
    const onChange = vi.fn()
    let tree: any

    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="14:30" onChange={onChange} placeholder="HH:MM" />),
      )
    })

    await openPicker(tree)
    await pressOption(tree, 'common.hours', '09')
    await pressOption(tree, 'common.minutes', '45')
    await pressOption(tree, 'common.amPm', 'PM')
    await pressDone(tree)

    expect(onChange).toHaveBeenCalledWith('21:45')
  })

  it('opens on the persisted odd minute rather than snapping it to a half hour', async () => {
    let tree: any

    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="07:15" onChange={vi.fn()} placeholder="HH:MM" />),
      )
    })

    await openPicker(tree)

    expect(radioOption(tree, 'common.hours', '07').props.accessibilityState).toEqual({ checked: true })
    expect(radioOption(tree, 'common.minutes', '15').props.accessibilityState).toEqual({ checked: true })
  })

  it('keeps picker scrolling independent and reaches a late selected hour', async () => {
    const scrollTo = vi.fn()
    __setScrollToImpl(scrollTo)
    let tree: ReturnType<typeof TestRenderer.create>

    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="23:59" onChange={vi.fn()} placeholder="HH:MM" />),
      )
    })

    await openPicker(tree)
    const hours = column(tree, 'common.hours')
    const minutes = column(tree, 'common.minutes')
    const hoursScroll = hours.findAll((node: any) => node.type === 'ScrollView')[0]
    const minutesScroll = minutes.findAll((node: any) => node.type === 'ScrollView')[0]
    expect(hoursScroll.props.nestedScrollEnabled).toBe(false)
    expect(minutesScroll.props.nestedScrollEnabled).toBe(false)

    TestRenderer.act(() => {
      hoursScroll.props.onLayout({ nativeEvent: { layout: { height: 220 } } })
      minutesScroll.props.onLayout({ nativeEvent: { layout: { height: 220 } } })
    })

    for (const [index, count] of [24, 60].entries()) {
      const offset = count * TOUCH_TARGET_MIN + (count - 1) * INTERACTION_FILL_CLEARANCE + SPACING.s8 - 220
      expect(scrollTo).toHaveBeenNthCalledWith(index + 1, { y: offset, animated: false })
      const selectedTop = SPACING.s4 + (count - 1) * (TOUCH_TARGET_MIN + INTERACTION_FILL_CLEARANCE)
      expect(selectedTop - offset).toBeGreaterThanOrEqual(0)
      expect(selectedTop - offset + TOUCH_TARGET_MIN).toBeLessThanOrEqual(220)
    }
  })

  it('empties the typed text on clear while the field keeps the focus', async () => {
    function Owner() {
      const [value, setValue] = useState<Time24 | ''>('')
      return <TimeField value={value} onChange={setValue} onClear={() => setValue('')} />
    }
    let tree: any
    await TestRenderer.act(async () => { await Promise.resolve(); tree = TestRenderer.create(withFocusProvenance(<Owner />)) })
    const entry = () => tree.root.findAll((node: any) => node.type === 'TextInput')[0]
    TestRenderer.act(() => { entry().props.onFocus?.({}) })
    TestRenderer.act(() => { entry().props.onChangeText('18:30') })
    expect(entry().props.value).toBe('18:30')
    const clear = tree.root.findAllByType(Pressable).find((node: any) => node.props.accessibilityLabel === 'common.clear')
    TestRenderer.act(() => { clear.props.onPress() })
    expect(entry().props.value).toBe('')
    TestRenderer.act(() => tree.unmount())
  })

  it('keeps an erased field open and empty while the person types, then reads the new hour', async () => {
    function Owner() {
      const [value, setValue] = useState<Time24 | ''>('18:00')
      return <TimeField value={value} onChange={setValue} onClear={() => setValue('')} />
    }
    let tree: any
    await TestRenderer.act(async () => { await Promise.resolve(); tree = TestRenderer.create(withFocusProvenance(<Owner />)) })
    const entries = () => tree.root.findAll((node: any) => node.type === 'TextInput')
    TestRenderer.act(() => { entries()[0].props.onFocus?.({}) })
    TestRenderer.act(() => { entries()[0].props.onChangeText('') })
    expect(entries()).toHaveLength(1)
    expect(entries()[0].props.value).toBe('')
    TestRenderer.act(() => { entries()[0].props.onChangeText('730') })
    expect(entries()[0].props.value).toBe('730')
    TestRenderer.act(() => tree.unmount())
  })

  it('renders a clear button when value is set and onClear is provided', async () => {
    const onClear = vi.fn()
    let tree: any

    await TestRenderer.act(async () => {
await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="14:30" onChange={vi.fn()} onClear={onClear} />),
      )
    })

    const pressables = tree.root.findAllByType(Pressable)
    const clearButton = pressables.find(
      (p: any) => p.props.accessibilityLabel === 'common.clear',
    )

    expect(clearButton).toBeDefined()

    await TestRenderer.act(async () => {
await Promise.resolve()
      clearButton.props.onPress()
    })

    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('paints a round neutral press fill on the picker and clear buttons inside the field', async () => {
    const tokens = createTokensV2('purple', 'dark')
    let tree: any
    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(withFocusProvenance(<TimeField label="Start" value="14:30" onChange={vi.fn()} onClear={vi.fn()} />))
    })
    for (const label of ['Start: common.selectTime', 'common.clear']) {
      const button = tree.root.findAllByType(Pressable).find((node: any) => node.props.accessibilityLabel === label)
      const paint = (pressed: boolean) => pressableStyle(button, pressed)
      expect(paint(false).backgroundColor ?? 'transparent').toBe('transparent')
      expect(paint(true)).toMatchObject({ backgroundColor: tokens.bgHover, width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, borderRadius: TOUCH_TARGET_MIN / 2, overflow: 'hidden' })
    }
  })

  it.each([
    { value: '14:30' as const, buttons: 2 },
    { value: '' as const, buttons: 1 },
  ])('keeps the last press fill 4px inside the field border, as web does, with $buttons trailing button(s)', async ({ value, buttons }) => {
    let tree: any
    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(withFocusProvenance(<TimeField label="Start" value={value} onChange={vi.fn()} onClear={vi.fn()} />))
    })
    const row = layoutNode(findInputRow(tree.toJSON())!)
    try {
      row.calculateLayout(320, undefined, Yoga.DIRECTION_LTR)
      expect(row.getChildCount()).toBe(1 + buttons)
      const layer = row.getChild(row.getChildCount() - 1)
      const fill = layer.getChild(0)
      const fillRight = layer.getComputedLeft() + fill.getComputedLeft() + fill.getComputedWidth()
      const fillTop = layer.getComputedTop() + fill.getComputedTop()
      const innerRight = row.getComputedWidth() - row.getComputedBorder(Yoga.EDGE_RIGHT)
      expect(fill.getComputedWidth()).toBe(TOUCH_TARGET_MIN)
      expect(innerRight - fillRight).toBe(SPACING.s4)
      expect(fillTop - row.getComputedBorder(Yoga.EDGE_TOP)).toBeGreaterThan(0)
    } finally { row.freeRecursive() }
  })

  it('does not render a clear button when value is empty', async () => {
    let tree: any

    await TestRenderer.act(async () => {
await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="" onChange={vi.fn()} onClear={vi.fn()} />),
      )
    })

    const pressables = tree.root.findAllByType(Pressable)
    const clearButton = pressables.find(
      (p: any) => p.props.accessibilityLabel === 'common.clear',
    )

    expect(clearButton).toBeUndefined()
  })

  it('keeps initial column focus on the receiving time without changing selection', async () => {
    const onChange = vi.fn()
    let tree: any

    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="23:59" onChange={onChange} placeholder="HH:MM" />),
      )
    })
    await openPicker(tree)

    TestRenderer.act(() => {
      focusHost(tree, radioOption(tree, 'common.hours', '00'))
    })

    expect(radioOption(tree, 'common.hours', '23').props.accessibilityState.checked).toBe(true)
    expect(radioOption(tree, 'common.hours', '00').props.accessibilityState.checked).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('leaves directional focus to the platform so arrows reach the other columns', async () => {
    let tree: any

    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="14:30" onChange={vi.fn()} placeholder="HH:MM" />),
      )
    })
    await openPicker(tree)
    const radiosIn = (columnLabel: string) => column(tree, columnLabel).findAll(
      (node: any) => typeof node.type === 'string' && node.props?.accessibilityRole === 'radio',
    )
    const hours = radiosIn('common.hours')
    const minutes = radiosIn('common.minutes')

    expect(hours.length).toBeGreaterThan(1)
    expect(minutes.length).toBeGreaterThan(1)
    expect(hours.every((hour: any) => hour.props.focusable === true)).toBe(true)
    expect(minutes.every((minute: any) => minute.props.focusable === true)).toBe(true)
    for (const direction of [
      'nextFocusDown',
      'nextFocusForward',
      'nextFocusLeft',
      'nextFocusRight',
      'nextFocusUp',
    ]) {
      expect(hours.every((hour: any) => hour.props[direction] === undefined)).toBe(true)
      expect(minutes.every((minute: any) => minute.props[direction] === undefined)).toBe(true)
    }
  })

  it('selects a time option when native focus moves inside its column', async () => {
    let tree: any

    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(<TimeField value="23:59" onChange={vi.fn()} placeholder="HH:MM" />),
      )
    })
    await openPicker(tree)
    TestRenderer.act(() => {
      focusHost(tree, radioOption(tree, 'common.hours', '23'))
      focusHost(tree, radioOption(tree, 'common.hours', '00'))
    })
    expect(radioOption(tree, 'common.hours', '00').props.accessibilityState.checked).toBe(true)
    TestRenderer.act(() => {
      focusHost(tree, radioOption(tree, 'common.minutes', '59'))
      focusHost(tree, radioOption(tree, 'common.minutes', '00'))
    })
    expect(radioOption(tree, 'common.minutes', '00').props.accessibilityState.checked).toBe(true)
  })

  it('treats a time column re-entry as entry instead of movement', async () => {
    let tree: any

    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(
        withFocusProvenance(
          <>
            <TimeField value="23:59" onChange={vi.fn()} placeholder="HH:MM" />
            <View focusable accessibilityLabel="Outside" />
          </>,
        ),
      )
    })
    await openPicker(tree)
    const selectedHour = radioOption(tree, 'common.hours', '23')
    const nextHour = radioOption(tree, 'common.hours', '00')
    const outside = tree.root.find(
      (node: any) => typeof node.type === 'string'
        && node.props.accessibilityLabel === 'Outside',
    )
    TestRenderer.act(() => {
      focusHost(tree, selectedHour)
      focusHost(tree, outside)
      focusHost(tree, nextHour)
    })

    expect(radioOption(tree, 'common.hours', '23').props.accessibilityState.checked).toBe(true)
    expect(radioOption(tree, 'common.hours', '00').props.accessibilityState.checked).toBe(false)
  })
})

describe('TimeField option press', () => {
  it.each(['touch', 'press'] as const)('renders nothing on a %s and lights the option without a render', async (source) => {
    mockUses24HourClock = true
    __resetTestHostConfig()
    let renders = 0
    let tree: any
    await TestRenderer.act(async () => {
      await Promise.resolve()
      tree = TestRenderer.create(<Profiler id="time" onRender={() => { renders += 1 }}><TimeField value="21:00" onChange={vi.fn()} /></Profiler>)
    })
    await openPicker(tree)
    const host = () => column(tree, 'common.hours').find((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === '07')
    const gesture = () => tree.root.findAllByType(GestureDetector).find((detector: any) =>
      detector.props.gesture.config.onBegin && detector.findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === '07').length > 0
    ).props.gesture.config
    const paint = () => ({
      fill: StyleSheet.flatten(host().props.style).backgroundColor,
      scale: StyleSheet.flatten(host().find((node: any) => typeof node.type === 'string' && node.props['data-slot'] === 'press-scale').props.style).transform,
    })
    const rest = { fill: 'transparent', scale: [{ scale: 1 }] }
    const held = { fill: createTokensV2('purple', 'light').bgHover, scale: [{ scale: 0.96 }] }
    expect(paint()).toEqual(rest)
    const before = renders
    TestRenderer.act(() => { if (source === 'touch') gesture().onBegin(); else host().props.onPressIn() })
    expect(paint()).toEqual(held)
    TestRenderer.act(() => { if (source === 'touch') gesture().onFinalize(); else host().props.onPressOut() })
    expect(paint()).toEqual(rest)
    expect(renders - before).toBe(0)
    await TestRenderer.act(async () => { await Promise.resolve(); tree.unmount() })
  })

  it('keeps the option lit while the touch holds it after the native press lets go', async () => {
    mockUses24HourClock = true
    __resetTestHostConfig()
    let tree: any
    await TestRenderer.act(async () => { await Promise.resolve(); tree = TestRenderer.create(<TimeField value="21:00" onChange={vi.fn()} />) })
    await openPicker(tree)
    const host = () => column(tree, 'common.hours').find((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === '07')
    const gesture = tree.root.findAllByType(GestureDetector).find((detector: any) =>
      detector.props.gesture.config.onBegin && detector.findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === '07').length > 0
    ).props.gesture.config
    TestRenderer.act(() => { gesture.onBegin(); host().props.onPressIn(); host().props.onPressOut() })
    expect(StyleSheet.flatten(host().props.style).backgroundColor).toBe(createTokensV2('purple', 'light').bgHover)
    TestRenderer.act(() => gesture.onFinalize())
    expect(StyleSheet.flatten(host().props.style).backgroundColor).toBe('transparent')
    await TestRenderer.act(async () => { await Promise.resolve(); tree.unmount() })
  })
})
