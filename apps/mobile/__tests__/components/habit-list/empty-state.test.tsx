import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { useUIStore } from '@/stores/ui-store'
import { __setWindowDimensions } from '../../../test-mocks/react-native'
import {
  HabitListEmptyState,
} from '@/components/habit-list/empty-state'

const translations = vi.hoisted<{ labels: Record<string, string> }>(() => ({ labels: {} }))
const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => motion.reduced }))
afterEach(() => {
  translations.labels = {}
  motion.reduced = false
  __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 })
  TestRenderer.act(() => { useUIStore.setState({ activeCelebration: null, queuedCelebrations: [] }) })
})

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => translations.labels[key] ?? key,
    i18n: { language: 'en' },
  }),
}))

interface TestNode {
  type: unknown
  props: Record<string, unknown>
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
  findAllByType(type: unknown): TestNode[]
}
interface TestTree {
  root: TestNode
  toJSON(): unknown
}
interface TestRendererApi {
  create(element: React.ReactNode): TestTree
  act(callback: () => void): void
}
const TestRenderer: TestRendererApi = require('react-test-renderer')

function render(element: React.ReactNode): TestTree {
  let tree!: TestTree
  TestRenderer.act(() => {
    tree = TestRenderer.create(element)
  })
  return tree
}

function textStrings(tree: TestTree): string[] {
  return tree.root
    .findAllByType('Text')
    .flatMap((node) => {
      const children = node.props.children
      return Array.isArray(children) ? children : [children]
    })
    .filter((value): value is string => typeof value === 'string')
}

function pressableWithLabel(tree: TestTree, label: string): TestNode | undefined {
  return tree.root.findAll(
    (node) =>
      node.props.accessibilityRole === 'button' &&
      (node.props.accessibilityLabel === label || node.findAllByType('Text').some(child => (child.props.label ?? child.props.accessibilityLabel ?? child.props.children) === label)),
  )[0]
}

describe('HabitListEmptyState', () => {
  it.each([en, ptBR])('draws the title as a header of the kit with no clipping of large text', (words) => {
    const title = words.habits.emptyState
    const tree = render(<HabitListEmptyState title={title} description="" />)
    const header = tree.root.findAll((node) => node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === title.replaceAll('|', ' ').replaceAll(/\s+/g, ' ').trim())[0]
    expect(header).toBeDefined()
    const lines = tree.root.findAllByType('Text')
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      expect(line.props.numberOfLines).toBeUndefined()
      expect(line.props.ellipsizeMode).toBeUndefined()
      expect(line.props.allowFontScaling).not.toBe(false)
    }
  })

  it('renders the title and a distinct description', () => {
    const tree = render(
      <HabitListEmptyState title="No habits yet" description="Add one to begin" />,
    )
    const texts = textStrings(tree)
    expect(texts.join(' ')).toContain('No habits yet')
    expect(texts).toContain('Add one to begin')
  })

  it('omits the description when it duplicates the title', () => {
    const tree = render(
      <HabitListEmptyState title="Same" description="Same" />,
    )
    expect(textStrings(tree).join(' ').split('Same')).toHaveLength(2)
  })

  it('stacks the primary create pill and the ghost Astra pill in the primary variant', () => {
    const onAskAstra = vi.fn()
    const onAction = vi.fn()
    const tree = render(
      <HabitListEmptyState
        title="Empty"
        description=""
        askAstraLabel="Ask Astra"
        onAskAstra={onAskAstra}
        actionLabel="Create habit"
        onAction={onAction}
      />,
    )
    const texts = textStrings(tree)
    expect(texts).toContain('Ask Astra')
    expect(pressableWithLabel(tree, 'Ask Astra')).toBeTruthy()
    expect(texts).toContain('Create habit')
    expect(tree.root.findAll((node) => node.type === 'Pressable' && typeof node.props.testID === 'string').map((node) => node.props.testID)).toEqual(['button-primary-sm', 'button-ghost-sm'])
    expect(pressableWithLabel(tree, 'Ask Astra')!.findAll((node) => typeof node.type === 'string' && node.props.testID === 'orbit-mascot')).toHaveLength(0)
  })

  it('renders the create pill without the Astra pill when no Astra handler is given', () => {
    const tree = render(
      <HabitListEmptyState title="Empty" description="" actionLabel="Create habit" />,
    )
    const texts = textStrings(tree)
    expect(texts).toContain('Create habit')
    expect(texts).not.toContain('Ask Astra')
  })

  it('falls back to the one action, with no Astra pill, in the secondary variant', () => {
    const onAction = vi.fn()
    const tree = render(
      <HabitListEmptyState
        variant="secondary"
        title="Empty"
        description=""
        actionLabel="Browse all"
        onAction={onAction}
        askAstraLabel="Ask Astra"
        onAskAstra={vi.fn()}
      />,
    )
    expect(textStrings(tree)).not.toContain('Ask Astra')
    const link = pressableWithLabel(tree, 'Browse all')
    expect(link).toBeTruthy()
    TestRenderer.act(() => {
      ;(link!.props as { onPress: () => void }).onPress()
    })
    expect(onAction).toHaveBeenCalledTimes(1)
  })

  it('renders nothing actionable when no labels are provided', () => {
    const tree = render(<HabitListEmptyState title="Empty" description="" />)
    expect(
      tree.root.findAll((node) => node.props.accessibilityRole === 'button'),
    ).toHaveLength(0)
  })
})
