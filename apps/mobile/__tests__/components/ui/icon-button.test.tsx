import { describe, expect, it, vi } from 'vitest'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { controlStyle, pressableStyle } from '@/__tests__/support/press-feedback'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
const renderer = require('react-test-renderer')

describe('IconButton', () => {
  it.each(['Refresh', 'Atualizar'])('keeps one named target with press and busy feedback: %s', async (label) => {
    const onClick = vi.fn()
    let tree: any
    renderer.act(() => { tree = renderer.create(<IconButton label={label} onClick={onClick}><RefreshCw /></IconButton>) })
    try {
      const button = tree.root.findByType('Pressable')
      const paint = (pressed = false) => pressableStyle(button, pressed)
      expect(button.props.accessibilityLabel).toBe(label)
      expect(tree.root.findAllByType('Text')).toHaveLength(0)
      expect(paint()).toMatchObject({ minWidth: 44, minHeight: 44 })
      expect(paint().borderWidth ?? 0).toBe(0)
      expect(Math.min(paint().borderRadius, paint().minWidth / 2, paint().minHeight / 2)).toBe(22)
      expect(button.props.hitSlop).toBe(2)
      expect(paint().minWidth + 2 * button.props.hitSlop).toBe(48)
      expect(paint().minHeight + 2 * button.props.hitSlop).toBe(48)
      renderer.act(() => button.props.onPress())
      expect(onClick).toHaveBeenCalledOnce()
      expect(paint().backgroundColor ?? 'transparent', 'no fill at rest').toBe('transparent')
      const target = () => tree.root.findByType('Pressable')
      await renderer.act(async () => { target().props.onPressIn(); await Promise.resolve() })
      expect(controlStyle(target()).transform, 'a press is a scale').toEqual([{ scale: expect.any(Number) }])
      expect(controlStyle(target()).transform[0].scale).toBeLessThan(1)
      expect(controlStyle(target()).backgroundColor ?? 'transparent', 'no fill pressed').toBe('transparent')
      await renderer.act(async () => { target().props.onPressOut(); await Promise.resolve() })
      expect(controlStyle(target()).transform).toEqual([{ scale: 1 }])
      renderer.act(() => tree.update(<IconButton label={label} onClick={onClick} loading><RefreshCw /></IconButton>))
      expect(button.props.accessibilityState).toMatchObject({ busy: true, disabled: true })
      expect(button.props.onPress).toBeUndefined()
      expect(tree.root.findAllByType('ActivityIndicator')).toHaveLength(0)
      expect(tree.root.findAllByType(RefreshCw)).toHaveLength(1)
      expect(tree.root.findAll((node: any) => typeof node.type === 'string' && node.props.testID === 'skeleton-face')).toHaveLength(1)
    } finally {
      renderer.act(() => tree.unmount())
    }
  })

  it('moves only a start-edge paint back by the glyph inset', () => {
    let tree: any
    renderer.act(() => { tree = renderer.create(<IconButton label="Clear" onClick={vi.fn()}><RefreshCw size={20} /></IconButton>) })
    try {
      const paint = () => pressableStyle(tree.root.findByType('Pressable'), false)
      expect(paint().marginStart).toBeUndefined()
      renderer.act(() => tree.update(<IconButton edge="start" label="Clear" onClick={vi.fn()}><RefreshCw size={20} /></IconButton>))
      expect(paint()).toMatchObject({ width: 44, height: 44, marginStart: -(44 - 20) / 2 })
    } finally {
      renderer.act(() => tree.unmount())
    }
  })
})
