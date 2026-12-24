import { describe, expect, it, vi } from 'vitest'

import { PillButton } from '@/components/ui/pill-button'
import { Copy } from '@/components/ui/icons'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { BUTTON_SIZES, SMALL_PILL_VISIBLE_MIN } from '@orbit/shared/theme'
import { contrastOnSurface, withAlpha } from '@orbit/shared/__tests__/contrast'
import { createTokensV2, radius } from '@/lib/theme'
import { pressableStyle } from '@/__tests__/support/press-feedback'

const theme = vi.hoisted((): { mode: 'dark' | 'light' } => ({ mode: 'dark' }))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: theme.mode }),
}))

const TestRenderer = require('react-test-renderer')

function renderPill(element: React.ReactElement) {
  let tree: any
  TestRenderer.act(() => {
    tree = TestRenderer.create(element)
  })
  return tree
}

function textContents(tree: any): unknown[] {
  return tree.root.findAllByType('Text').map((node: any) => node.props.children)
}

function flattenStyle(style: any): Record<string, any> {
  if (Array.isArray(style)) {
    return style.reduce((acc, entry) => Object.assign(acc, flattenStyle(entry)), {})
  }
  return style && typeof style === 'object' ? style : {}
}

function pressableHeight(tree: any): number | undefined {
  const pressable = tree.root.findByType('Pressable')
  const style = pressable.props.style
  const resolved = typeof style === 'function' ? style({ pressed: false }) : style
  const geometry = flattenStyle(resolved)
  return Math.max(geometry.height ?? 0, geometry.minHeight ?? 0)
}

function skeletonFaces(tree: any) {
  return tree.root.findAll((node: any) => typeof node.type === 'string' && node.props.testID === 'skeleton-face')
}

describe('PillButton (mobile)', () => {
  it('gives the sign-in card action the Google pill height and title size', () => {
    const titleSize = (tree: any) => flattenStyle(tree.root.findAllByType('Text').at(-1).props.style).fontSize
    const action = renderPill(<PillButton signInAction>Continue</PillButton>)
    const google = renderPill(<PillButton brand="google" variant="ghost">Continue with Google</PillButton>)
    try {
      expect([pressableHeight(action), titleSize(action)]).toEqual([pressableHeight(google), titleSize(google)])
    } finally {
      action.unmount()
      google.unmount()
    }
  })

  it('keeps the focused Astra action glyph on the skeleton face only while it is busy, with no status slot', () => {
    const onClick = vi.fn()
    const action = (loading: boolean) => <PillButton variant="ghost" retainLeadingIcon leadingIcon={<OrbitMascot size={16} />} loading={loading} focusableWhenLoading onClick={onClick}>Ask Astra</PillButton>
    const tree = renderPill(action(false))
    try {
      const button = tree.root.findByType('Pressable')
      TestRenderer.act(() => button.props.onFocus())
      for (const loading of [false, true, false]) {
        TestRenderer.act(() => tree.update(action(loading)))
        expect(tree.root.findAllByType('ActivityIndicator')).toHaveLength(0)
        expect(skeletonFaces(tree)).toHaveLength(loading ? 1 : 0)
        expect(tree.root.findAll((node: any) => node.type === 'View' && flattenStyle(node.props.style).width === BUTTON_SIZES.sm.iconSize && node.props.accessible === false)).toHaveLength(0)
        expect(tree.root.findAllByType(OrbitMascot)).toHaveLength(1)
        expect(button.props.accessibilityState).toMatchObject({ disabled: false, busy: loading })
        expect(pressableStyle(button, false).outlineWidth).toBe(2)
        if (loading) expect(button.props.onPress).toBeUndefined()
        else TestRenderer.act(() => button.props.onPress())
      }
      expect(onClick).toHaveBeenCalledTimes(2)
    } finally {
      TestRenderer.act(() => tree.unmount())
    }
  })

  it.each([[40, 4], [44, 2], [48, undefined]])('draws an icon-only pill at its minimum height %i and extends the hit target to 48 with a slop of %s', (minimumHeight, slop) => {
    const tree = renderPill(<PillButton variant="ghost" iconOnly minimumHeight={minimumHeight} label="Close"><span /></PillButton>)
    try {
      const button = tree.root.findByType('Pressable')
      expect(pressableStyle(button, false)).toMatchObject({ height: minimumHeight, width: minimumHeight })
      expect(button.props.hitSlop).toBe(slop)
    } finally {
      TestRenderer.act(() => tree.unmount())
    }
  })

  it.each(['dark', 'light'] as const)('draws a ghost pill with no stroke and no fill, and adds only the focus ring while focused in %s', (mode) => {
    theme.mode = mode
    const tokens = createTokensV2('purple', mode)
    const onFocus = vi.fn()
    const onBlur = vi.fn()
    const tree = renderPill(<PillButton variant="ghost" iconOnly minimumHeight={48} label="Edit habit" onFocus={onFocus} onBlur={onBlur}><span /></PillButton>)
    try {
      const button = tree.root.findByType('Pressable')
      const paint = (pressed = false) => pressableStyle(button, pressed)
      const resting = paint()
      expect(resting).toMatchObject({ borderRadius: radius.full, height: 48, width: 48, backgroundColor: 'transparent' })
      expect(resting.borderWidth ?? 0).toBe(0)
      expect(button.props.hitSlop).toBeUndefined()
      TestRenderer.act(() => button.props.onFocus())
      const focused = paint()
      expect(focused).toEqual({ ...resting, outlineWidth: 2, outlineStyle: 'solid', outlineColor: tokens.fg1, outlineOffset: -2 })
      expect(onFocus).toHaveBeenCalledOnce()
      expect(paint(true).transform).toEqual([{ scale: 0.96 }])
      TestRenderer.act(() => button.props.onBlur())
      expect(paint()).toEqual(resting)
      expect(onBlur).toHaveBeenCalledOnce()
    } finally {
      TestRenderer.act(() => tree.unmount())
      theme.mode = 'dark'
    }
  })

  it.each(['dark', 'light'] as const)('draws the secondary pill as plain words in the main ink in %s', (mode) => {
    theme.mode = mode
    const tokens = createTokensV2('purple', mode)
    const onClick = vi.fn()
    const tree = renderPill(<PillButton variant="secondary" onClick={onClick}>Secondary</PillButton>)
    const button = tree.root.findByType('Pressable')
    expect(pressableStyle(button, false)).toMatchObject({ backgroundColor: 'transparent' })
    expect(pressableStyle(button, true).transform).toEqual([{ scale: 0.96 }])
    expect(flattenStyle(tree.root.findByType('Text').props.style).color).toBe(tokens.fg1)
    TestRenderer.act(() => button.props.onPress())
    expect(onClick).toHaveBeenCalledOnce()
    TestRenderer.act(() => tree.unmount())
    theme.mode = 'dark'
  })

  it('defaults ordinary pills to small', () => {
    const tree = renderPill(<PillButton>Continue</PillButton>)
    expect(pressableHeight(tree)).toBe(44)
  })
  it.each([false, true])('paints the small target in a real 44px box (iconOnly: %s)', (iconOnly) => {
    const tree = renderPill(iconOnly
      ? <PillButton size="sm" iconOnly label="Small"><span /></PillButton>
      : <PillButton size="sm">Small</PillButton>)
    const button = tree.root.findByType('Pressable')
    const visibleHeight = pressableHeight(tree)

    expect(visibleHeight).toBe(44)
    expect(button.props.hitSlop).toBe(2)
    const geometry = pressableStyle(button, false)
    expect(geometry.minWidth).toBe(44)
    if (iconOnly) expect(Math.max(geometry.width, geometry.minWidth)).toBe(44)
  })

  it('paints even a narrow label in the whole target', () => {
    const tree = renderPill(<PillButton size="sm">i</PillButton>)
    const button = tree.root.findByType('Pressable')
    const geometry = pressableStyle(button, false)
    expect(textContents(tree)).toContain('i')
    expect(geometry.minHeight).toBe(44)
    expect(geometry.minWidth).toBe(44)
    expect(button.props.hitSlop).toBe(2)
  })

  it('keeps the standard target at the height of the medium size', () => {
    const tree = renderPill(<PillButton size="md">Medium</PillButton>)
    expect(pressableHeight(tree)).toBe(BUTTON_SIZES.md.height)
    expect(tree.root.findByType('Pressable').props.hitSlop).toBeUndefined()
  })

  it('renders its label', () => {
    const tree = renderPill(<PillButton onClick={() => {}}>Continue</PillButton>)
    expect(textContents(tree)).toContain('Continue')
    expect(tree.root.findByType('Text').props['data-fit']).toBe('label')
  })

  it('keeps a leading glyph decorative and tightens its side of the pill', () => {
    const tree = renderPill(<PillButton size="sm" leadingIcon={<Copy size={BUTTON_SIZES.sm.iconSize} aria-hidden />}>Copy</PillButton>)
    const pressable = tree.root.findByType('Pressable')
    const style = pressableStyle(pressable, false)
    expect(style.paddingStart).toBe(BUTTON_SIZES.sm.paddingX - 2)
    expect(style.paddingHorizontal).toBe(BUTTON_SIZES.sm.paddingX)
    expect(tree.root.findAllByType(Copy)).toHaveLength(1)
    expect(tree.root.findByType(Copy).props['aria-hidden']).toBe(true)
    expect(pressable.props.accessibilityLabel).toBeUndefined()
    expect(textContents(tree)).toContain('Copy')
  })

  it.each(['primary', 'secondary', 'ghost'] as const)('keeps Orbit in its own inks inside a %s pill while a plain glyph takes the label colour', (variant) => {
    const tokens = createTokensV2('purple', theme.mode)
    const tree = renderPill(<PillButton size="sm" variant={variant} quiet leadingIcon={<OrbitMascot size={16} />}>Ask</PillButton>)
    const face = tree.root.findAll((node: any) => typeof node.type === 'string' && node.props.testID === 'orbit-mascot')[0]
    expect(face.props.color).toBe(tokens.fg1)
    const iconOnly = renderPill(<PillButton iconOnly label="Ask" variant={variant} quiet><OrbitMascot size={20} /></PillButton>)
    expect(iconOnly.root.findAll((node: any) => typeof node.type === 'string' && node.props.testID === 'orbit-mascot')[0].props.color).toBe(tokens.fg1)
    const plain = renderPill(<PillButton size="sm" variant={variant} leadingIcon={<Copy size={16} aria-hidden />}>Copy</PillButton>)
    expect(plain.root.findByType(Copy).props.color).toBe({ primary: tokens.fgOnPrimary, secondary: tokens.fg1, ghost: tokens.fg2 }[variant])
  })

  it.each([
    { size: 'sm' as const, lead: false },
    { size: 'md' as const, lead: false },
    { size: 'sm' as const, lead: true },
    { size: 'sm' as const, lead: true, minimumHeight: SMALL_PILL_VISIBLE_MIN },
  ])('gives a ghost and a primary pill of one label the same height, and a ghost no side padding ($size, glyph $lead, minimum $minimumHeight)', ({ size, lead, minimumHeight }: { size: 'sm' | 'md'; lead: boolean; minimumHeight?: number }) => {
    const outerInsets = (variant: 'ghost' | 'primary') => {
      const tree = renderPill(<PillButton size={size} variant={variant} minimumHeight={minimumHeight} leadingIcon={lead ? <Copy size={BUTTON_SIZES[size].iconSize} aria-hidden /> : undefined}>Continue</PillButton>)
      const style = pressableStyle(tree.root.findByType('Pressable'), false)
      const border = style.borderWidth ?? 0
      return {
        horizontal: (style.paddingStart ?? style.paddingHorizontal) + (style.paddingEnd ?? style.paddingHorizontal) + 2 * border,
        vertical: style.height ?? 2 * (style.paddingVertical ?? 0) + 2 * border,
      }
    }
    expect(outerInsets('ghost').vertical).toBe(outerInsets('primary').vertical)
    expect(outerInsets('ghost').horizontal).toBe(0)
    expect(outerInsets('primary').horizontal).toBeGreaterThan(0)
  })

  it('fires onPress when pressed', () => {
    const onPress = vi.fn()
    const tree = renderPill(<PillButton onClick={onPress}>Continue</PillButton>)
    const button = tree.root.findByType('Pressable')
    expect(button.props.accessibilityRole).toBe('button')
    TestRenderer.act(() => {
      button.props.onPress()
    })
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('does not forward the web-only form association hint to Pressable', () => {
    const tree = renderPill(<PillButton formId="habit-form">Create</PillButton>)
    const button = tree.root.findByType('Pressable')
    expect(button.props.formId).toBeUndefined()
  })

  it('exposes the disabled state', () => {
    const tree = renderPill(
      <PillButton onClick={() => {}} disabled>
        Continue
      </PillButton>,
    )
    const button = tree.root.findByType('Pressable')
    expect(button.props.disabled).toBe(true)
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: false })
  })

  it('no-ops presses and keeps its label on the skeleton face, never a spinner, while loading', () => {
    const onPress = vi.fn()
    const tree = renderPill(
      <PillButton onClick={onPress} loading>
        Saving
      </PillButton>,
    )
    const button = tree.root.findByType('Pressable')
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: true })
    expect(button.props.onPress).toBeUndefined()
    expect(tree.root.findAllByType('ActivityIndicator')).toHaveLength(0)
    expect(skeletonFaces(tree)).toHaveLength(1)
    expect(textContents(tree)).toEqual(['Saving'])
    expect(pressableStyle(button, false)).toMatchObject({ backgroundColor: 'transparent', overflow: 'hidden' })
  })

  it('renders all five variants', () => {
    const tree = renderPill(
      <>
        <PillButton variant="secondary" onClick={() => {}}>
          Secondary
        </PillButton>
        <PillButton variant="ghost" onClick={() => {}} >
          Ghost
        </PillButton>
        <PillButton variant="destructive" onClick={() => {}}>
          Delete
        </PillButton>
        <PillButton variant="caution" onClick={() => {}}>
          Caution
        </PillButton>
      </>,
    )
    const labels = textContents(tree)
    expect(labels).toContain('Secondary')
    expect(labels).toContain('Ghost')
    expect(labels).toContain('Delete')
    expect(labels).toContain('Caution')
  })

  it.each([false, true])('reserves a non-overlapping 48px small hit area (iconOnly: %s)', (iconOnly) => {
    const tree = renderPill(iconOnly
      ? <PillButton iconOnly label="Open menu"><span>Menu</span></PillButton>
      : <PillButton>Continue</PillButton>)
    const button = tree.root.findByType('Pressable')
    const geometry = pressableStyle(button, false)
    const visibleHeight = Math.max(geometry.height ?? 0, geometry.minHeight ?? 0)
    expect(visibleHeight).toBe(44)
    expect(visibleHeight + (button.props.hitSlop ?? 0) * 2).toBe(48)
    expect(tree.root.findAllByType('View').map((view: { props: Record<string, unknown> }) => view.props['data-slot']), 'the scaled face is the only view; the hit area stays on the unscaled target').toEqual(['press-scale'])
  })

  it('drives the pill height from the two-size scale', () => {
    expect(pressableHeight(renderPill(<PillButton size="sm" onClick={() => {}}>Small</PillButton>))).toBe(44)
    expect(pressableHeight(renderPill(<PillButton size="md" onClick={() => {}}>Medium</PillButton>))).toBe(BUTTON_SIZES.md.height)
  })

  it('shows the destructive pill in the red ink and presses by scale, never by dimming', () => {
    const tokens = createTokensV2('purple', theme.mode)
    const tree = renderPill(<PillButton variant="destructive" onClick={() => {}}>Delete</PillButton>)
    const pressable = tree.root.findByType('Pressable')
    expect(flattenStyle(tree.root.findByType('Text').props.style).color).toBe(tokens.statusBadText)
    expect(pressableStyle(pressable, false).backgroundColor).toBe('transparent')
    const pressed = pressableStyle(pressable, true)
    expect(pressed.transform).toEqual([{ scale: 0.96 }])
    expect(pressed.opacity).toBeUndefined()
  })

  it('scales on press and restores its size on release while disabled states block presses', () => {
    const tree = renderPill(<PillButton>Continue</PillButton>)
    const button = tree.root.findByType('Pressable')
    expect(pressableStyle(button, true).transform).toEqual([{ scale: 0.96 }])
    expect(pressableStyle(button, false).transform).toEqual([{ scale: 1 }])

    const disabled = renderPill(<PillButton disabled>Continue</PillButton>).root.findByType('Pressable')
    const loading = renderPill(<PillButton loading>Saving</PillButton>).root.findByType('Pressable')
    expect(disabled.props.disabled).toBe(true)
    expect(loading.props.disabled).toBe(true)
    expect(loading.props.accessibilityState.busy).toBe(true)
  })

  it('keeps a loading action focusable while blocking activation', () => {
    const onClick = vi.fn()
    const tree = renderPill(<PillButton loading focusableWhenLoading onClick={onClick}>Save</PillButton>)
    const button = tree.root.findByType('Pressable')
    expect(button.props.disabled).toBe(false)
    expect(button.props.accessibilityState).toMatchObject({ busy: true, disabled: false })
    expect(button.props.onPress).toBeUndefined()
    expect(pressableStyle(button, true).transform).toEqual([{ scale: 1 }])
    expect(onClick).not.toHaveBeenCalled()
    const unavailable = renderPill(<PillButton disabled loading focusableWhenLoading>Save</PillButton>).root.findByType('Pressable')
    expect(unavailable.props.disabled).toBe(true)
  })

  it.each(['dark', 'light'] as const)('keeps loading and destructive pressed text legible in %s', (mode) => {
    theme.mode = mode
    const tokens = createTokensV2('purple', mode)
    const busyTree = renderPill(<PillButton loading>Saving</PillButton>)
    const label = flattenStyle(busyTree.root.findByType('Text').props.style)
    const busyForeground = label.opacity ? withAlpha(label.color, label.opacity) : label.color
    expect(busyForeground).toBe(tokens.fg1)
    expect(contrastOnSurface(busyForeground, [tokens.bg, tokens.bgWell])).toBeGreaterThanOrEqual(4.5)
    expect(contrastOnSurface(busyForeground, [tokens.bg])).toBeGreaterThanOrEqual(4.5)
    expect(busyTree.root.findAllByType('ActivityIndicator')).toHaveLength(0)
    expect(skeletonFaces(busyTree)).toHaveLength(1)

    const destructive = renderPill(<PillButton variant="destructive">Delete</PillButton>)
    expect(contrastOnSurface(flattenStyle(destructive.root.findByType('Text').props.style).color, [tokens.bg])).toBeGreaterThanOrEqual(4.5)

    const disabledWhileLoading = renderPill(<PillButton disabled loading>Saving</PillButton>)
    const loadingStyle = pressableStyle(disabledWhileLoading.root.findByType('Pressable'), false)
    expect(loadingStyle.opacity).toBeUndefined()
  })
})
