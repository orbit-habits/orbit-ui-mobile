import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import type { ChartBlock } from '@orbit/shared/types/chat'
import { ChatBlock } from '@/components/chat/block-registry'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const chart = (kind: ChartBlock['kind'], count: number): ChartBlock => ({
  kind, title: 'Pages', unit: 'km', points: Array.from({ length: count }, (_, index) => ({ label: `Day ${index + 1}`, value: index + 1.5 })),
})

describe('chart block on web', () => {
  it.each([
    { locale: 'en', messages: en, kind: 'bar', rows: [10, 12], text: 'Bar chart with 12 values. Highest: Day 12, 12.5 km. Lowest: Day 1, 1.5 km.' },
    { locale: 'pt-BR', messages: pt, kind: 'line', rows: [0, 10], text: 'Gráfico de linha com 12 valores. Maior: Day 12, 12,5 km. Menor: Day 1, 1,5 km.' },
  ] as const)('reads a $kind chart in $locale and shows more values on request', ({ locale, messages, kind, rows, text }) => {
    render(<NextIntlClientProvider locale={locale} messages={messages}><ChatBlock part={{ kind: 'chart', block: chart(kind, 12) }} onActionChipClick={undefined} /></NextIntlClientProvider>)
    expect(screen.getByRole('heading', { name: 'Pages' })).toBeInTheDocument()
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryAllByRole('listitem')).toHaveLength(rows[0])
    fireEvent.click(screen.getByRole('button', { name: messages.chat.chart.more }))
    expect(screen.getAllByRole('listitem')).toHaveLength(rows[1])
  })

  it('names each slice of a donut', () => {
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}><ChatBlock part={{ kind: 'chart', block: chart('donut', 3) }} onActionChipClick={undefined} /></NextIntlClientProvider>)
    expect(container.querySelectorAll('[data-chart-plot="donut"] path')).toHaveLength(3)
    expect(screen.getAllByRole('listitem').map(row => row.textContent)).toEqual(['Day 11.5', 'Day 22.5', 'Day 33.5'])
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
  it.each([
    { name: 'a week', points: [['Mon', 3], ['Tue', 5], ['Wed', 1], ['Thu', 2], ['Fri', 4], ['Sat', 0], ['Sun', 6]], strokes: true },
    { name: 'habits with one first letter and an emoji', points: [['Read', 3], ['Run', 5], ['🏃 Walk', 1], ['Rest', 2], ['Row', 4], ['Relax', 0], ['Reply', 6]], strokes: false },
    { name: 'a value below zero', points: [['Aug', -5], ['Sep', 5]], strokes: false },
  ])('shows each name, each value and the unit in words for $name', ({ points, strokes }) => {
    const block: ChartBlock = { kind: 'bar', title: 'Pages', unit: 'km', points: points.map(([label, value]) => ({ label: String(label), value: Number(value) })) }
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}><ChatBlock part={{ kind: 'chart', block }} onActionChipClick={undefined} /></NextIntlClientProvider>)
    const rows = screen.getAllByRole('listitem')
    expect(rows.map(row => row.textContent)).toEqual(points.map(([label, value]) => `${label}${value}`))
    expect(rows[0]!.closest('.sr-only')).toBeNull()
    expect(screen.getByText('km').closest('.sr-only')).toBeNull()
    expect(container.querySelector('.cv-bars') !== null).toBe(strokes)
    const bars = [...container.querySelectorAll<HTMLElement>('.cv-bar i')]
    if (!strokes) expect(new Set(bars.map(bar => `${bar.style.insetInlineStart} ${bar.style.width}`)).size).toBeGreaterThan(1)
  })
})
