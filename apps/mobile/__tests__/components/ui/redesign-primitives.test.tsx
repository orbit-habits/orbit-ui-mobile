import type { ReactElement } from 'react'
import { act, create } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { CreateButton } from '@/components/navigation/create-button'
import { Icon } from '@/components/ui/icon'
import { publishScene } from '@/components/scene/scene-controls'
import { createTokensV2 } from '@/lib/theme'
import { controlStyle } from '@/__tests__/support/press-feedback'

const tokens = createTokensV2('purple', 'dark')
const motionState = vi.hoisted(() => ({ reduced: false }))

vi.mock('@/lib/motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/motion')>()),
  usePrefersReducedMotion: () => motionState.reduced,
}))

interface TestNode {
  readonly type: unknown
  readonly props: Readonly<Record<string, unknown>>
  find(predicate: (node: TestNode) => boolean): TestNode
  findByProps(props: Readonly<Record<string, unknown>>): TestNode
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
  findAllByType(type: string): TestNode[]
}

interface TestTree {
  readonly root: TestNode
  update(element: ReactElement): void
}

type StyleArray = readonly [Readonly<Record<string, unknown>>, Readonly<Record<string, unknown>>]

function render(element: ReactElement): TestTree {
  let tree: TestTree | undefined
  void act(() => {
    tree = create(element) as unknown as TestTree
  })
  if (tree == null) throw new Error('Primitive test renderer did not mount')
  return tree
}

function prop<T>(node: TestNode, name: string): T {
  return node.props[name] as T
}

function byType(root: TestNode, type: string): TestNode[] {
  return root.findAll((node) => node.type === type)
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (typeof style === 'function') return flattenStyle(style({ pressed: true }))
  if (Array.isArray(style)) return style.reduce<Record<string, unknown>>((merged, entry) => ({ ...merged, ...flattenStyle(entry) }), {})
  return style !== null && typeof style === 'object' ? style as Record<string, unknown> : {}
}

describe('redesign primitives on mobile', () => {
  beforeEach(() => {
    motionState.reduced = false
    vi.restoreAllMocks()
  })

  it('keeps the FAB labelled, white on the primary fill, and actionable', () => {
    const onClick = vi.fn()
    const tree = render(
      <CreateButton label="Create" onPress={onClick} />,
    )
    const button = tree.root.findByProps({ testID: 'fab' })
    expect(prop(button, 'accessibilityLabel')).toBe('Create')
    expect(prop(byType(tree.root, 'Plus')[0]!, 'color')).toBe(tokens.bg)
    prop<() => void>(button, 'onPress')()
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('makes the create button smaller under the finger, and keeps it still under reduced motion', () => {
    const pressed = () => {
      const tree = render(<CreateButton label="Create" onPress={vi.fn()} />)
      const host = () => tree.root.findAll(node => node.type === 'Pressable' && node.props.testID === 'fab').at(-1)!
      void act(() => { prop<() => void>(host(), 'onPressIn')() })
      return controlStyle(host())
    }
    expect(pressed()).toMatchObject({ transform: [{ scale: 0.86 }], width: 56, height: 52 })
    motionState.reduced = true
    expect(pressed().transform).toEqual([{ scale: 1 }])
  })

  it('leaves a small plus and the same press when Orbit stands on the create button', () => {
    const onPress = vi.fn()
    const tree = render(<CreateButton label="Create" onPress={onPress} />)
    const button = () => tree.root.findByProps({ testID: 'fab' })
    expect(prop(byType(tree.root, 'Plus')[0]!, 'size')).toBe(20)
    void act(() => { publishScene({ onCreate: true }) })
    try {
      expect(prop(byType(tree.root, 'Plus')[0]!, 'size')).toBe(16)
      prop<() => void>(button(), 'onPress')()
      expect(onPress).toHaveBeenCalledOnce()
    } finally {
      void act(() => { publishScene({ onCreate: false }) })
    }
  })

  it.each([16, 20, 24] as const)('draws the small static face at %ipx with the moon as the only accent', (size) => {
    const tree = render(<OrbitMascot size={size} />)
    const mascot = tree.root.findByProps({ testID: 'orbit-mascot' })
    expect(mascot.props).toMatchObject({ width: size, height: size * 0.75, accessible: false, color: tokens.fg1, 'data-orbit-face': 'small', 'data-orbit-loop': 'still' })
    const paths = byType(tree.root, 'Path')
    expect(paths.filter(path => prop(path, 'fill') === tokens.primary)).toHaveLength(1)
    expect(paths.filter(path => prop(path, 'fill') === tokens.bg)).toHaveLength(2)
    expect(byType(tree.root, 'G').filter(group => prop(group, 'clipRule') === 'evenodd')).toHaveLength(1)
  })

  it.each([48, 96, 128] as const)('draws the live rig at %ipx in the 7 by 5 box', (size) => {
    const tree = render(<OrbitMascot size={size} still />)
    expect(tree.root.findByProps({ testID: 'orbit-mascot' }).props).toMatchObject({ width: size, height: (size * 300) / 420, viewBox: '-210 -150 420 300', 'data-orbit-face': 'rig', 'data-orbit-state': 'parado' })
    expect((22 / 420) * size).toBeGreaterThanOrEqual(2)
    const accent = [...byType(tree.root, 'Path'), ...byType(tree.root, 'Circle')].filter(node => prop(node, 'fill') === tokens.primary && prop(node, 'r') !== 0)
    expect(accent).toHaveLength(1)
  })

  it.each(['parado', 'pensando', 'feliz', 'descansando'] as const)('exposes the %s state', (state) => {
    const tree = render(<OrbitMascot size={96} state={state} still />)
    expect(tree.root.findByProps({ testID: 'orbit-mascot' }).props['data-orbit-state']).toBe(state)
    const arcs = byType(tree.root, 'Path').filter(path => prop(path, 'strokeWidth') === 17)
    expect(arcs).toHaveLength(state === 'feliz' ? 2 : 0)
  })

  it('honours the color of the planet and the ring', () => {
    const tree = render(<OrbitMascot size={16} color="#123456" />)
    expect(prop(tree.root.findByProps({ testID: 'orbit-mascot' }), 'color')).toBe('#123456')
  })

  it('centres icons at the default size and makes accessibility deliberate', () => {
    const tree = render(<Icon name="home" />)
    const decorative = tree.root.findByProps({ testID: 'icon-home' })
    expect(prop(decorative, 'accessibilityElementsHidden')).toBe(true)
    expect(prop(decorative, 'style')).toMatchObject({ height: 24, width: 24 })

    void act(() => {
      tree.update(<Icon name="home" label="Home" />)
    })
    expect(prop(tree.root.findByProps({ testID: 'icon-home' }), 'accessibilityLabel')).toBe('Home')
  })

})
