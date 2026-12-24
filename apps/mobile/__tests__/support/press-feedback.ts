import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { expect } from 'vitest'
import { PressScale } from '@/components/motion/press-scale'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

type PressHost = { type: unknown; props: Record<string, unknown> }
type PressTree = { root: { findAll(predicate: (node: PressHost) => boolean): PressHost[] } }

type PressControl = {
  props: Record<string, unknown>
  findAll(predicate: (node: PressHost) => boolean): PressHost[]
}

type StyledHost = { type?: unknown; props: Record<string, unknown>; children?: readonly unknown[]; findAll?: (predicate: (node: StyledHost) => boolean) => StyledHost[] }

/** The scaled face that a `MotionPressable` target renders as its first child: it carries the paint and the press scale. */
export function pressFace(host: StyledHost): StyledHost | undefined {
  let node: StyledHost | undefined = host
  for (let depth = 0; node && depth < 3; depth += 1) {
    const child = node.children?.[0] as StyledHost | undefined
    if (child?.type === PressScale) return child.findAll?.((layer) => typeof layer.type === 'string' && layer.props['data-slot'] === 'press-scale')[0]
    node = child
  }
  return undefined
}

/** The colour of the icon that a `PressSwap` shows now: the one layer at full opacity. */
export function shownIconColor(control: PressControl): unknown {
  const layers = control.findAll((node) => node.type === 'View' && (node.props['data-slot'] === 'press-rest' || node.props['data-slot'] === 'press-down'))
  const shown = layers.filter((node) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>).opacity === 1)
  expect(shown).toHaveLength(1)
  const icons = (shown[0] as unknown as PressControl).findAll((node) => typeof node.props.color === 'string')
  return icons[0]?.props.color
}

/** A control's whole style: the target's box and, for a `MotionPressable`, the paint and the scale of its face. */
export function controlStyle(host: StyledHost, pressed = false): Record<string, any> {
  const style = host.props.style as StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>)
  const face = pressFace(host)
  return StyleSheet.flatten([typeof style === 'function' ? style({ pressed }) : style, face?.props.style as StyleProp<ViewStyle>])
}

/**
 * Flattens a pressable host's style at rest or pressed. A function style resolves directly. A resolved style,
 * as a `MotionPressable` target renders, presses in, reads the target with its face and presses out.
 */
export function pressableStyle(host: StyledHost, pressed: boolean): Record<string, any> {
  const style = host.props.style as StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>)
  if (typeof style === 'function') return StyleSheet.flatten(style({ pressed }))
  if (!pressed) return controlStyle(host)
  void renderer.act(() => { (host.props.onPressIn as (() => void) | undefined)?.() })
  const pressedStyle = controlStyle(host)
  void renderer.act(() => { (host.props.onPressOut as (() => void) | undefined)?.() })
  return pressedStyle
}

/**
 * Asserts the `MotionPressable` press of `DESIGN.md` Press feedback: unit scale at rest, 0.96 while pressed,
 * and unit scale under reduced motion. The easing is asserted in `press-scale-timing.test.tsx`.
 */
export function expectMotionPress(host: StyledHost, reducedMotion: boolean, scale = 0.96) {
  expect(pressableStyle(host, false)).toMatchObject({ transform: [{ scale: 1 }] })
  expect(pressableStyle(host, true)).toMatchObject({ transform: [{ scale: reducedMotion ? 1 : scale }] })
  expect(pressableStyle(host, false)).toMatchObject({ transform: [{ scale: 1 }] })
}

/**
 * Asserts the press scale of a control that eases through a `PressScale` layer: unit scale at rest, the press scale while
 * pressed (unit under reduced motion).
 */
export function expectPressScaleLayer(host: StyledHost & { parent: unknown }, reducedMotion: boolean) {
  const layer = () => {
    let node = (pressFace(host) ?? host.parent) as { parent: unknown; props: Record<string, any> } | null
    while (node && node.props['data-slot'] !== 'press-scale') node = node.parent as typeof node
    expect(node, 'a press scale layer scales the press target or its face').toBeTruthy()
    return StyleSheet.flatten(node!.props.style as StyleProp<ViewStyle>)
  }
  expect(layer()).toMatchObject({ transform: [{ scale: 1 }] })
  void renderer.act(() => { (host.props.onPressIn as (() => void) | undefined)?.() })
  expect(layer()).toMatchObject({ transform: [{ scale: reducedMotion ? 1 : 0.96 }] })
  void renderer.act(() => { (host.props.onPressOut as (() => void) | undefined)?.() })
  expect(layer()).toMatchObject({ transform: [{ scale: 1 }] })
}

export function expectPressPaint(control: PressControl, expected: {
  fill: string
  borderRadius: number
  restFill?: string
  overlay?: boolean
  scale?: number | null
}) {
  const hosts = control.findAll((node) => node.type === 'Pressable')
  expect(hosts).toHaveLength(1)
  const host = hosts[0]!
  const resolved = (pressed: boolean) => controlStyle(host, pressed)
  const overlayStyle = () => {
    const fills = control.findAll((node) => node.type === 'View' && node.props.pointerEvents === 'none' && node.props.accessible === false)
    expect(fills).toHaveLength(1)
    return StyleSheet.flatten(fills[0]!.props.style as StyleProp<ViewStyle>)
  }
  const resting = resolved(false)
  expect(resting.backgroundColor ?? 'transparent').toBe(expected.restFill ?? 'transparent')
  expect(resting.transform ?? [{ scale: 1 }]).toEqual([{ scale: 1 }])
  expect(resting.opacity ?? 1).toBe(1)
  if (expected.overlay) expect(overlayStyle()).toMatchObject({ backgroundColor: expected.fill, opacity: 0 })
  void renderer.act(() => { (host.props.onPressIn as (() => void) | undefined)?.() })
  const pressed = resolved(true)
  expect(pressed.opacity ?? 1).toBe(1)
  expect(pressed).toMatchObject({ borderRadius: expected.borderRadius, overflow: 'hidden' })
  expect(pressed.transform ?? [{ scale: 1 }]).toEqual([{ scale: expected.scale === null ? 1 : expected.scale ?? 0.96 }])
  if (expected.overlay) {
    expect(pressed.backgroundColor ?? 'transparent').toBe(expected.restFill ?? 'transparent')
    expect(overlayStyle()).toMatchObject({ ...StyleSheet.absoluteFill, backgroundColor: expected.fill, opacity: 1 })
  } else {
    expect(pressed.backgroundColor).toBe(expected.fill)
  }
  void renderer.act(() => { (host.props.onPressOut as (() => void) | undefined)?.() })
  expect(resolved(false)).toEqual(resting)
  if (expected.overlay) expect(overlayStyle().opacity).toBe(0)
}

export function expectPressFill(tree: PressTree, label: string, backgroundColor: string, borderRadius: number) {
  const host = () => {
    const matches = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label)
    expect(matches).toHaveLength(1)
    return matches[0]!
  }
  const resolved = (pressed: boolean) => controlStyle(host(), pressed)
  const paint = (pressed: boolean) => {
    const control = host() as unknown as PressControl
    const fill = control.findAll((node) => node.type === 'View' && node.props['data-press-fill'] !== undefined)[0]
    return fill ? StyleSheet.flatten(fill.props.style as StyleProp<ViewStyle>) : resolved(pressed)
  }
  const resting = resolved(false)
  const restingPaint = paint(false)
  const reach = host().props.hitSlop
  const horizontal = typeof reach === 'number' ? reach * 2 : reach && typeof reach === 'object' ? Number(Reflect.get(reach, 'left') ?? 0) + Number(Reflect.get(reach, 'right') ?? 0) : 0
  const vertical = typeof reach === 'number' ? reach * 2 : reach && typeof reach === 'object' ? Number(Reflect.get(reach, 'top') ?? 0) + Number(Reflect.get(reach, 'bottom') ?? 0) : 0
  expect(Number(resting.minHeight ?? resting.height) + vertical).toBeGreaterThanOrEqual(44)
  expect(Number(resting.minWidth ?? resting.width) + horizontal).toBeGreaterThanOrEqual(44)
  void renderer.act(() => { (host().props.onPressIn as (() => void) | undefined)?.() })
  expect(resolved(true)).toMatchObject({ borderRadius, overflow: 'hidden' })
  expect(paint(true)).toMatchObject({ backgroundColor })
  expect(paint(true).backgroundColor).not.toBe(restingPaint.backgroundColor)
  void renderer.act(() => { (host().props.onPressOut as (() => void) | undefined)?.() })
  expect(resolved(false)).toEqual(resting)
  expect(paint(false)).toEqual(restingPaint)
}

/** What a person sees on a control at rest or while pressed: the box and the paint of its face, and the `data-press-fill` layer that a press shows before any render. */
export function seenPaint(host: StyledHost, pressed: boolean): Record<string, any> {
  const fillOf = () => (host as unknown as PressControl).findAll((node) => node.type === 'View' && node.props['data-press-fill'] !== undefined)[0]
  if (!pressed) return StyleSheet.flatten([controlStyle(host), fillOf()?.props.style as StyleProp<ViewStyle>])
  void renderer.act(() => { (host.props.onPressIn as (() => void) | undefined)?.() })
  const seen = StyleSheet.flatten([controlStyle(host), fillOf()?.props.style as StyleProp<ViewStyle>])
  void renderer.act(() => { (host.props.onPressOut as (() => void) | undefined)?.() })
  return seen
}
