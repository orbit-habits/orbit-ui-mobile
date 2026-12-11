import { describe, expect, it, vi } from 'vitest'
import { StyleSheet } from 'react-native'
import { OptionCard } from '@/components/ui/option-card'
import { OptionIcon } from '@/components/ui/option-icon'
import { Calendar } from '@/components/ui/icons'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/components/ui/flow-look', () => ({ useFlowLook: () => ({ lookAtControl: vi.fn(), lookAway: vi.fn() }) }))
const TestRenderer = require('react-test-renderer')

type Node = { type: unknown; props: Record<string, unknown> }

function mount(element: React.ReactElement) {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree!
}

describe('OptionCard leading icon on mobile', () => {
  it('renders the icon in a wrapper hidden from assistive technology and keeps the accessible label exactly the label', () => {
    const tree = mount(<OptionCard label="Hoje" leading={<OptionIcon icon={Calendar} />} onSelect={vi.fn()} />)
    const card = tree.root.findAll((node: Node) => typeof node.type !== 'string' && node.props.testID === 'option-card' && node.props.accessibilityLabel === 'Hoje').at(-1)!
    expect(card.props.accessibilityLabel).toBe('Hoje')
    const wrapper = tree.root.findAll((node: Node) => typeof node.type === 'string' && node.props.testID === 'option-card-leading')[0]!
    expect(wrapper.props.accessible).toBe(false)
    expect(wrapper.props.importantForAccessibility).toBe('no-hide-descendants')
    const icon = tree.root.findAll((node: Node) => node.props.size === 20 && node.props.strokeWidth === 1.75)
    expect(icon.length).toBeGreaterThan(0)
    TestRenderer.act(() => tree.unmount())
  })

  it('lays the card out as a row with a 10 gap only when a leading icon is set', () => {
    const withIcon = mount(<OptionCard label="Hoje" leading={<OptionIcon icon={Calendar} />} onSelect={vi.fn()} />)
    const without = mount(<OptionCard label="Hoje" onSelect={vi.fn()} />)
    const faceStyle = (tree: ReturnType<typeof TestRenderer.create>) => tree.root.findAll((node: Node) => typeof node.type === 'string')
      .map((node: Node) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>)
    expect(faceStyle(withIcon).some((style: Record<string, unknown>) => style.flexDirection === 'row' && style.gap === 10)).toBe(true)
    expect(faceStyle(without).some((style: Record<string, unknown>) => style.flexDirection === 'row')).toBe(false)
    expect(without.root.findAll((node: Node) => node.props.testID === 'option-card-leading')).toHaveLength(0)
    TestRenderer.act(() => { withIcon.unmount(); without.unmount() })
  })
})
