import { expect, it, vi } from 'vitest'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { Sun, Moon } from '@/components/ui/icons'

vi.mock('@/lib/use-app-theme', async () => {
  const { useState } = await import('react')
  return { useAppTheme: () => {
    const [currentTheme, setTheme] = useState<'dark' | 'light'>('dark')
    return { currentScheme: 'orange', currentTheme, toggleTheme: () => setTheme(value => value === 'dark' ? 'light' : 'dark') }
  } }
})
const renderer = require('react-test-renderer')

it('flips the theme action and its target glyph on every press', () => {
  let tree!: ReturnType<typeof renderer.create>
  renderer.act(() => { tree = renderer.create(<ThemeToggle />) })
  try {
    const button = () => tree.root.findAll((node: { props: Record<string, unknown> }) => typeof node.props.onPress === 'function' && typeof node.props.accessibilityLabel === 'string')[0]
    expect(button().props.accessibilityLabel).toBe('settings.theme.switchToLight')
    expect(tree.root.findAllByType(Sun)).toHaveLength(1)
    expect(tree.root.findAllByType(Moon)).toHaveLength(0)
    renderer.act(() => button().props.onPress())
    expect(button().props.accessibilityLabel).toBe('settings.theme.switchToDark')
    expect(tree.root.findAllByType(Moon)).toHaveLength(1)
    expect(tree.root.findAllByType(Sun)).toHaveLength(0)
    renderer.act(() => button().props.onPress())
    expect(button().props.accessibilityLabel).toBe('settings.theme.switchToLight')
    expect(tree.root.findAllByType(Sun)).toHaveLength(1)
  } finally { renderer.act(() => tree.unmount()) }
})
