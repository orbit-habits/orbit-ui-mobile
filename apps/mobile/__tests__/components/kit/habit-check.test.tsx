import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native'
import { controlStyle } from '@/__tests__/support/press-feedback'
import { describe, expect, it, vi } from 'vitest'
import { controlContrast } from '@orbit/shared/__tests__/contrast'
import { CheckCircle } from '@/components/habits/habit-row-check-circle'
import { HabitCheck as PaperCheck } from '@/components/kit/habit-check'
import { createTokensV2 } from '@/lib/theme'

const theme = vi.hoisted(() => ({ currentScheme: 'orange', currentTheme: 'light' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => theme }))
vi.mock('react-native', async (importOriginal) => {
  const native = await importOriginal<typeof import('react-native')>()
  const { createElement, useState } = await import('react')
  const give = <T,>(value: T | ((state: never) => T), state: never): T => (typeof value === 'function' ? (value as (state: never) => T)(state) : value)
  return { ...native, Pressable: ({ style, children, disabled, onPress, onPressIn, onPressOut, ...props }: PressableProps) => {
    const [pressed, setPressed] = useState(false)
    return createElement('Pressable', {
      ...props, disabled,
      style: give(style as never, { pressed } as never),
      onPressIn: (event: GestureResponderEvent) => { if (!disabled) setPressed(true); onPressIn?.(event) },
      onPressOut: (event: GestureResponderEvent) => { setPressed(false); onPressOut?.(event) },
      onPress: disabled ? undefined : onPress,
    }, give(children as never, { pressed } as never))
  } }
})

function style(value: unknown): ViewStyle {
  return StyleSheet.flatten(value as StyleProp<ViewStyle>)
}

type Kind = 'habit check' | 'paper check'
type Mode = 'light' | 'dark'
type PressProps = { style: StyleProp<ViewStyle>; onPressIn: () => void; onPressOut: () => void; onPress?: () => void; accessibilityState: { disabled: boolean } }

function checkElement(kind: Kind, onToggle: () => void, disabled: boolean) {
  return kind === 'habit check'
    ? <CheckCircle state="empty" disabled={disabled} onToggle={onToggle} accessibilityLabel="Log habit" />
    : <PaperCheck checked={false} disabled={disabled} onPress={onToggle} label="Log habit" />
}

function probe(tree: () => ReactTestRenderer, kind: Kind) {
  const control = () => tree().root.findAll((node) => String(node.type) === 'Pressable')[0]!
  const props = () => control().props as PressProps
  const track = () => kind === 'habit check'
    ? tree().root.findAll((node) => String(node.type) === 'AnimatedView' && node.props.testID === 'habit-check')[0]!
    : control().findAll((node) => String(node.type) === 'View' && Boolean(node.props.style) && style(node.props.style).borderRadius === 12)[0]!
  return { control, props, track }
}

function expectContrast(kind: Kind, pressed: boolean, mode: Mode, color: string, parent: ViewStyle, trackStyle: ViewStyle) {
  const tokens = createTokensV2('orange', mode)
  const background = parent.backgroundColor === 'transparent' || !parent.backgroundColor ? 'rgba(0,0,0,0)' : String(parent.backgroundColor)
  for (const surface of [tokens.bgCard, tokens.bg]) {
    const measured = controlContrast(color, background, [tokens.bg, surface], Number(parent.opacity ?? 1), Number(trackStyle.opacity ?? 1))
    expect(measured.graphic).toBeGreaterThanOrEqual(3)
    if (pressed && kind === 'habit check') expect(measured.step).toBeGreaterThanOrEqual(1.25)
  }
}

async function expectPressStates(kind: Kind, mode: Mode, parts: ReturnType<typeof probe>, color: string) {
  for (const pressed of [false, true, false]) {
    await act(() => { parts.props()[pressed ? 'onPressIn' : 'onPressOut']() })
    const target = controlStyle(parts.control())
    const trackStyle = style(parts.track().props.style)
    const parent = kind === 'habit check' ? { ...target, ...trackStyle } : target
    expect(trackStyle.borderColor).toBe(color)
    expectContrast(kind, pressed, mode, color, parent, trackStyle)
    expect(target.width ?? target.minWidth).toBe(48)
    expect(target.minHeight ?? target.height).toBeGreaterThanOrEqual(48)
  }
}

describe('completion control paint stack', () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const kind of ['habit check', 'paper check'] as const) {
      it(`retains the ${kind} contrast, target and action in ${mode}`, async () => {
        theme.currentTheme = mode
        const tokens = createTokensV2('orange', mode)
        const onToggle = vi.fn()
        let tree!: ReactTestRenderer
        await act(() => { tree = create(checkElement(kind, onToggle, false)) })
        try {
          const parts = probe(() => tree, kind)
          const resting = controlStyle(parts.control())
          expect(resting.minHeight ?? resting.height).toBeGreaterThanOrEqual(48)
          expect(resting.width ?? resting.minWidth).toBe(48)
          const color = String(style(parts.track().props.style).borderColor)
          expect(color).toBe(kind === 'habit check' ? tokens.statusEmpty : tokens.fg4)
          await expectPressStates(kind, mode, parts, color)
          if (kind === 'paper check') expect(tree.root.findAll((node) => typeof node.props.pressScale === 'number' && node.props.pressScale < 1)).not.toHaveLength(0)
          await act(() => { parts.props().onPress!() })
          expect(onToggle).toHaveBeenCalledOnce()
          await act(() => { tree.update(checkElement(kind, onToggle, true)) })
          await act(() => { parts.props().onPressIn() })
          expect(controlStyle(parts.control() as never).opacity).toBeCloseTo(0.4)
          expect(parts.props().accessibilityState.disabled).toBe(true)
          expect(parts.props().onPress).toBeUndefined()
          expect(onToggle).toHaveBeenCalledOnce()
        } finally { await act(() => tree.update(<></>)) }
      })
    }
  }
})
