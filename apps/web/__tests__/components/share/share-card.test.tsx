import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import QRCode from 'qrcode'
import { POSTER_QR_SIZE } from '@/components/share/share-poster'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) => {
    if (key === 'shareCard.weeklyBarLabel') return String(params?.day)
    return params ? `${key}:${JSON.stringify(params)}` : key
  },
}))

vi.mock('@/components/share/share-card-qr', () => ({
  ShareCardQr: ({ value, size }: { value: string; size: number }) => <div data-testid="qr" data-size={size}>{value}</div>,
}))

import { ShareCard } from '@/components/share/share-card'

describe('ShareCard', () => {
  it('draws the streak as the large number, the words under it, and the rate and the completions at the foot', () => {
    const recap = createMockRecap({ metrics: createMockRetrospectiveMetrics({ currentStreak: 12, bestStreak: 20, activeDays: 5, completionRate: 73.5, totalCompletions: 40 }) })
    render(<ShareCard recap={recap} variant="progress" link="https://useorbit.org/r/XY" />)
    const card = screen.getByTestId('share-card')
    const figures = within(card).getAllByTestId('share-card-figure')
    expect(figures.map((figure) => figure.textContent)).toEqual(['12', '74%', '40'])
    expect(within(card).getByTestId('share-card-unit')).toHaveTextContent('shareCard.daysInARow:{"count":12}')
    expect(within(card).getByText('shareCard.stats.completionRate')).toBeInTheDocument()
    expect(within(card).getByText('shareCard.stats.completions')).toBeInTheDocument()
    expect(card.querySelector('button, a, input, select, textarea, [role="button"]')).toBeNull()
  })

  it('keeps the active days, the best streak, the period and the strongest weekday in the small lines', () => {
    const recap = createMockRecap({ period: 'month', metrics: createMockRetrospectiveMetrics({ currentStreak: 12, bestStreak: 20, activeDays: 5, weeklyConsistency: [10, 90, 20, 30, 40, 50, 60] }) })
    render(<ShareCard recap={recap} variant="progress" link="https://useorbit.org/r/XY" />)
    const facts = screen.getByTestId('share-card-facts')
    expect(facts).toHaveTextContent('shareCard.periods.month')
    expect(facts).toHaveTextContent('shareCard.stats.activeDays 5')
    expect(facts).toHaveTextContent('shareCard.stats.bestStreak 20')
    expect(screen.getByTestId('share-card-weekday')).toHaveTextContent('dates.daysShort.tuesday')
    for (const line of [facts, screen.getByTestId('share-card-weekday')]) expect(line, 'small words on the orange card need the full white').toHaveStyle({ color: 'rgb(255, 255, 255)' })
  })

  it('tells the active days, never a streak of zero, for a person with no streak', () => {
    const recap = createMockRecap({ metrics: createMockRetrospectiveMetrics({ currentStreak: 0, bestStreak: 3, activeDays: 4 }) })
    render(<ShareCard recap={recap} variant="progress" link="https://useorbit.org/r/XY" />)
    const card = screen.getByTestId('share-card')
    expect(within(card).getAllByTestId('share-card-figure')[0]).toHaveTextContent('4')
    expect(within(card).getByTestId('share-card-unit')).toHaveTextContent('shareCard.stats.activeDays')
    expect(card).not.toHaveTextContent('shareCard.daysInARow')
  })

  it('puts a code of the link on a white pad with a quiet zone of at least 4 modules, at least 72 px wide, in the exported picture', async () => {
    const link = 'https://app.useorbit.org/r/ABC123'
    render(<ShareCard recap={createMockRecap()} variant="progress" link={link} />)
    const card = screen.getByTestId('share-card')
    const qr = within(card).getByTestId('qr')
    const tile = within(card).getByTestId('share-card-qr-tile')
    expect(qr).toHaveTextContent(link)
    expect(Number(qr.dataset.size)).toBe(POSTER_QR_SIZE)
    expect(POSTER_QR_SIZE).toBeGreaterThanOrEqual(72)
    const modules = QRCode.create(link, {}).modules.size
    const pad = Number.parseFloat(tile.style.padding)
    expect(pad).toBeGreaterThanOrEqual(4 * (POSTER_QR_SIZE / modules))
    expect(tile).toHaveStyle({ background: '#ffffff' })
  })

  it('renders the branded capture target at the 9 by 16 story ratio', () => {
    const { container } = render(<ShareCard recap={createMockRecap()} />)
    expect(screen.getByTestId('share-card')).toHaveStyle({ width: '360px', height: '640px' })
    expect(container.querySelector('[data-asset="orbit-mascot"]')).toBeInTheDocument()
  })

  it('contains no controls and exactly one primary figure with two supporting figures', () => {
    const { container } = render(<ShareCard recap={createMockRecap()} />)
    const card = screen.getByTestId('share-card')

    expect(within(card).getAllByTestId('share-card-figure')).toHaveLength(3)
    expect(container.querySelector('button, a, input, select, textarea, [role="button"]')).toBeNull()
  })

  it('prints the same three-letter weekday form as the weekday page', () => {
    const recap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({ weeklyConsistency: [91, 20, 30, 40, 50, 60, 70] }),
    })
    render(<ShareCard recap={recap} />)

    expect(screen.getByTestId('share-card-weekday')).toHaveTextContent('dates.daysShort.monday')
  })

  it('renders closed goals for a goal-only recap', () => {
    render(
      <ShareCard
        recap={createMockRecap({
          goalCompletions: 3,
          shareDeepLink: '',
          metrics: createMockRetrospectiveMetrics({
            completionRate: 0,
            totalCompletions: 0,
            bestStreak: 0,
            currentStreak: 0,
            activeDays: 0,
            topHabits: [],
            weeklyConsistency: [0, 0, 0, 0, 0, 0, 0],
          }),
        })}
      />,
    )

    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('shareCard.stats.goalsClosed')).toBeInTheDocument()
  })
})
