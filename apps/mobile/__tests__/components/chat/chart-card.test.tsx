import { beforeAll, describe, expect, it, vi } from 'vitest'
import { View } from 'react-native'
import type { ChartBlock } from '@orbit/shared/types/chat'
import { i18n } from '@/lib/i18n'
import { ChatBlock } from '@/components/chat/block-registry'
import { IconButton } from '@/components/ui/icon-button'

const TestRenderer = require('react-test-renderer')

vi.unmock('react-i18next')
vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const chart = (kind: ChartBlock['kind'], count: number): ChartBlock => ({
  kind, title: 'Pages', unit: 'km', points: Array.from({ length: count }, (_, index) => ({ label: `Day ${index + 1}`, value: index + 1.5 })),
})

function render(block: ChartBlock) {
  let tree: any
  TestRenderer.act(() => { tree = TestRenderer.create(<ChatBlock part={{ kind: 'chart', block }} onActionChipClick={undefined} />) })
  const labels = () => tree.root.findAllByType(View).map((node: any) => node.props.accessibilityLabel).filter(Boolean) as string[]
  return { tree, labels, rows: () => labels().filter(label => /^Day \d+: /.test(label)) }
}

describe('chart block on the phone', () => {
  beforeAll(async () => { await i18n.changeLanguage('en') })

  it.each([
    { locale: 'en', kind: 'bar', rows: [10, 12], text: 'Bar chart with 12 values. Highest: Day 12, 12.5 km. Lowest: Day 1, 1.5 km.' },
    { locale: 'pt-BR', kind: 'line', rows: [0, 10], text: 'Gráfico de linha com 12 valores. Maior: Day 12, 12,5 km. Menor: Day 1, 1,5 km.' },
  ] as const)('reads a $kind chart in $locale and shows more values on request', async ({ locale, kind, rows, text }) => {
    await i18n.changeLanguage(locale)
    const view = render(chart(kind, 12))
    expect(view.labels()).toContain(text)
    expect(view.rows()).toHaveLength(rows[0])
    TestRenderer.act(() => { view.tree.root.findByType(IconButton).props.onClick() })
    expect(view.rows()).toHaveLength(rows[1])
    TestRenderer.act(() => view.tree.unmount())
  })

  it('names each slice of a donut', async () => {
    await i18n.changeLanguage('en')
    const view = render(chart('donut', 3))
    expect(view.tree.root.findAll((node: any) => node.type === 'Path' && node.props.strokeWidth === 20)).toHaveLength(3)
    expect(view.rows()).toEqual(['Day 1: 1.5', 'Day 2: 2.5', 'Day 3: 3.5'])
    expect(view.tree.root.findAllByType(IconButton)).toHaveLength(0)
    TestRenderer.act(() => view.tree.unmount())
  })
  it('shows each name, each value and the unit of a bar chart, and reads each value once', async () => {
    await i18n.changeLanguage('en')
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    const view = render({ kind: 'bar', title: 'Pages', unit: 'km', points: days.map((label, value) => ({ label, value })) })
    const words = JSON.stringify(view.tree.toJSON())
    for (const [value, day] of days.entries()) {
      expect(words).toContain(`"${day}"`)
      expect(view.labels().filter(label => label === `${day}: ${value}`)).toHaveLength(1)
    }
    expect(words).toContain('"km"')
    expect(view.tree.root.findAllByProps({ testID: 'chart-strokes' })[0].props.accessibilityElementsHidden).toBe(true)
    TestRenderer.act(() => view.tree.unmount())
  })
})
