import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { SPACING } from '@orbit/shared/theme'
import type { Recap } from '@orbit/shared/types/gamification'
import {
  createMockRecap,
  createMockRetrospectiveMetrics,
} from '@orbit/shared/__tests__/factories'
import QRCode from 'qrcode'
import { ShareCard } from '@/components/share/share-card'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'

const TestRenderer = require('react-test-renderer')

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === 'shareCard.weeklyBarLabel') return String(params?.day)
      return params ? `${key}:${JSON.stringify(params)}` : key
    },
  }),
}))

function collectText(node: unknown): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  if (typeof node === 'object' && 'children' in (node as Record<string, unknown>)) {
    return collectText((node as { children: unknown }).children)
  }
  return ''
}

function render(props: { recap: Recap; variant?: 'progress' | 'wrapped'; link?: string }) {
  let tree: {
    toJSON: () => unknown
    root: {
      findAll: (
        predicate: (node: { type?: unknown; props?: Record<string, unknown> }) => boolean,
      ) => unknown[]
    }
  }
  TestRenderer.act(() => {
    tree = TestRenderer.create(<ShareCard {...props} />)
  })
  return tree!
}

describe('ShareCard (mobile)', () => {
  it.each([
    { variant: 'wrapped' as const, inset: SPACING.s32, bottom: SPACING.s32 },
    { variant: 'progress' as const, inset: SPACING.s24, bottom: SPACING.s16 },
  ])('draws the $variant card hairline inside its edge, so the copy starts at the web inset', ({ variant, inset, bottom: foot }) => {
    const tree = render({ recap: createMockRecap(), variant, link: 'https://useorbit.org/r/XY' })
    const card = tree.root.findAll((node) => typeof node.type === 'string' && node.props?.testID === 'share-card')[0] as { props: { style: unknown } }
    const cardStyle = StyleSheet.flatten(card.props.style as ViewStyle)
    expect(cardStyle.borderWidth, 'the card hairline takes no layout space').toBeUndefined()
    expect(cardStyle.outlineWidth, 'the orange poster has no hairline').toBeUndefined()

    const measured = measureProfileRow(tree.toJSON() as Parameters<typeof measureProfileRow>[0], 360, 1)
    const box = (testID: string) => measured.boxes.find((candidate) => candidate.testID === testID)!
    const frame = box('share-card')
    expect(box('share-card-figure'), 'the primary figure spans the card padding, as on web').toMatchObject({ left: inset, right: frame.right - inset })
    if (variant === 'wrapped') expect(box('share-card-weekday'), 'the weekday line ends at the card padding, as on web').toMatchObject({ left: inset, right: frame.right - inset, bottom: frame.bottom - foot })
    else {
      expect(box('share-card-weekday'), 'the weekday line spans the poster padding').toMatchObject({ left: inset, right: frame.right - inset })
      expect(box('share-card-qr-tile'), 'the code sits at the foot of the poster').toMatchObject({ bottom: frame.bottom - foot })
    }
  })

  it('draws the streak as the large number, the words under it, and the rate and the completions at the foot', () => {
    const recap = createMockRecap({ metrics: createMockRetrospectiveMetrics({ currentStreak: 12, bestStreak: 20, activeDays: 5, completionRate: 73.5, totalCompletions: 40 }) })
    const tree = render({ recap, variant: 'progress', link: 'https://useorbit.org/r/XY' })
    const figures = tree.root.findAll((node) => typeof node.type === 'string' && node.props?.testID === 'share-card-figure').map(collectText)
    expect(figures).toEqual(['12', '74%', '40'])
    const text = collectText(tree.toJSON())
    expect(text).toContain('shareCard.daysInARow:{"count":12}')
    expect(text).toContain('shareCard.stats.completionRate')
    expect(text).toContain('shareCard.stats.completions')
    expect(tree.root.findAll((node) => node.props?.accessibilityRole === 'button')).toHaveLength(0)
  })

  it('keeps the active days, the best streak and the period in the small lines', () => {
    const recap = createMockRecap({ period: 'month', metrics: createMockRetrospectiveMetrics({ currentStreak: 12, bestStreak: 20, activeDays: 5 }) })
    const tree = render({ recap, variant: 'progress', link: 'https://useorbit.org/r/XY' })
    const line = tree.root.findAll((node) => typeof node.type === 'string' && node.props?.testID === 'share-card-facts')[0] as { props: { style: TextStyle } }
    const facts = collectText(line)
    expect(StyleSheet.flatten(line.props.style).color, 'small words on the orange card need the full white').toBe('#fff')
    expect(facts).toContain('shareCard.periods.month')
    expect(facts).toContain('shareCard.stats.activeDays 5')
    expect(facts).toContain('shareCard.stats.bestStreak 20')
  })

  it('tells the active days, never a streak of zero, for a person with no streak', () => {
    const recap = createMockRecap({ metrics: createMockRetrospectiveMetrics({ currentStreak: 0, bestStreak: 3, activeDays: 4 }) })
    const tree = render({ recap, variant: 'progress', link: 'https://useorbit.org/r/XY' })
    const text = collectText(tree.toJSON())
    expect(collectText(tree.root.findAll((node) => typeof node.type === 'string' && node.props?.testID === 'share-card-figure')[0])).toBe('4')
    expect(text).not.toContain('shareCard.daysInARow')
  })

  it('puts a code of the link on a white pad with a quiet zone of at least 4 modules, at least 72 points wide', () => {
    const link = 'https://app.useorbit.org/r/ABC123'
    const tree = render({ recap: createMockRecap(), variant: 'progress', link })
    const code = tree.root.findAll((node) => (node.props as { value?: string; size?: number }).value === link && (node.props as { size?: number }).size !== undefined)[0] as { props: { size: number; backgroundColor: string } }
    expect(code.props.size).toBeGreaterThanOrEqual(72)
    expect(code.props.backgroundColor).toBe('#ffffff')
    const tile = tree.root.findAll((node) => typeof node.type === 'string' && node.props?.testID === 'share-card-qr-tile')[0] as { props: { style: unknown } }
    const pad = StyleSheet.flatten(tile.props.style as ViewStyle).padding as number
    const modules = QRCode.create(link, {}).modules.size
    expect(pad).toBeGreaterThanOrEqual(4 * (code.props.size / modules))
  })

  it('renders the branded capture target at the 9 by 16 story ratio', () => {
    const tree = render({ recap: createMockRecap() })
    const card = tree.root.findAll((node) => node.props?.testID === 'share-card')[0] as {
      props: { style: unknown }
    }
    const marks = tree.root.findAll((node) => node.props?.testID === 'orbit-mascot')
    expect(StyleSheet.flatten(card.props.style)).toMatchObject({ width: 360, height: 640 })
    expect(marks.length).toBeGreaterThan(0)
  })

  it('contains no controls and exactly one primary figure with two supporting figures', () => {
    const tree = render({ recap: createMockRecap() })
    const controls = tree.root.findAll((node) => node.props?.accessibilityRole === 'button')
    const figures = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props?.testID === 'share-card-figure',
    )

    expect(controls).toHaveLength(0)
    expect(figures).toHaveLength(3)
  })

  it('prints the same three-letter weekday form as the weekday page', () => {
    const recap = createMockRecap({
      metrics: {
        ...createMockRecap().metrics,
        weeklyConsistency: [91, 20, 30, 40, 50, 60, 70],
      },
    })
    const tree = render({ recap })
    const weekday = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props?.testID === 'share-card-weekday',
    )[0]

    expect(collectText(weekday)).toContain('dates.daysShort.monday')
  })

  it('renders closed goals for a goal-only recap', () => {
    const text = collectText(
      render({
        recap: createMockRecap({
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
        }),
      }).toJSON(),
    )

    expect(text).toContain('3 shareCard.stats.goalsClosed')
  })
})
