import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { StyleSheet, Text } from 'react-native'
import { WrappedCover } from '@/components/wrapped/wrapped-cover'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const TestRenderer = require('react-test-renderer')

type Tree = ReturnType<typeof TestRenderer.create>
type Node = { type: unknown; props: Record<string, any>; findAll: (test: (node: Node) => boolean) => Node[] }

function renderCover(props: Partial<React.ComponentProps<typeof WrappedCover>> = {}) {
  const spies = { onSelectPeriod: vi.fn(), onStart: vi.fn(), onRetry: vi.fn() }
  let tree!: Tree
  TestRenderer.act(() => {
    tree = TestRenderer.create(<WrappedCover top={<Text>top</Text>} period="week" state="ready" {...spies} {...props} />)
  })
  return { tree, spies }
}
const texts = (tree: Tree) => (tree.root.findAll((node: Node) => String(node.type) === 'Text') as Node[]).map((node) => [node.props.children].flat().join(''))
const radios = (tree: Tree) => tree.root.findAll((node: Node) => typeof node.type === 'string' && node.props.accessibilityRole === 'radio') as Node[]
const press = (node: Node) => TestRenderer.act(() => { (node.props.onPress as () => void)() })
const button = (tree: Tree, label: string) => (tree.root.findAll((node: Node) => typeof node.type === 'string' && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function') as Node[])[0]

describe('WrappedCover', () => {
  it('asks the period as three words, one of them checked, and sends the chosen one', () => {
    const { tree, spies } = renderCover({ period: 'month' })
    const words = radios(tree)
    expect(words).toHaveLength(3)
    expect(words.map((node) => node.props.accessibilityState.checked)).toEqual([false, true, false])
    expect(texts(tree)).toEqual(expect.arrayContaining(['wrapped.periods.week', 'wrapped.periods.month', 'wrapped.periods.year']))
    press(words[2]!)
    expect(spies.onSelectPeriod).toHaveBeenCalledExactlyOnceWith('year')
  })

  it.each(['ready', 'empty'] as const)('marks only the chosen period on the %s page', (state) => {
    const { tree } = renderCover({ period: 'month', state })
    const looks = radios(tree).map((node) => {
      const word = node.findAll((child) => String(child.type) === 'Text')[0]!
      const dots = node.findAll((child) => String(child.type) === 'View' && child.props.testID === 'chosen-dot').length
      return JSON.stringify([StyleSheet.flatten(word.props.style).color, dots])
    })
    expect(looks[0]).toBe(looks[2])
    expect(looks[1]).not.toBe(looks[0])
  })

  it('titles the ready cover with the period, adds the subtitle and the closed month, and starts the player', () => {
    const { tree, spies } = renderCover({ period: 'year', closedMonthLabel: 'August 2026' })
    const read = texts(tree).join(' | ')
    expect(read).toContain('wrapped.coverSubtitle')
    expect(read).toContain('August 2026')
    expect(tree.root.findAll((node: Node) => node.props.accessibilityRole === 'header').length).toBeGreaterThan(0)
    const start = tree.root.findAll((node: Node) => typeof node.props.onClick === 'function' && node.props.children === 'wrapped.start')[0] as Node
    TestRenderer.act(() => { (start.props.onClick as () => void)() })
    expect(spies.onStart).toHaveBeenCalledOnce()
  })

  it('tells that no data exists, keeps the three periods, and has no start way', () => {
    const { tree } = renderCover({ state: 'empty' })
    const read = texts(tree).join(' | ')
    expect(read).toContain('pro.wrapped.none')
    expect(read).toContain('wrapped.empty')
    expect(radios(tree)).toHaveLength(3)
    expect(read).not.toContain('wrapped.start')
  })

  it.each(['loading', 'failed'] as const)('keeps the three periods while the state is %s, so another one can be chosen', (state) => {
    const { tree, spies } = renderCover({ state, period: 'year' })
    press(radios(tree)[0]!)
    expect(spies.onSelectPeriod).toHaveBeenCalledExactlyOnceWith('week')
  })

  it('names the failure and retries from a named button', () => {
    const { tree, spies } = renderCover({ state: 'failed' })
    expect(texts(tree).join(' | ')).toContain('wrapped.error')
    const retry = tree.root.findAll((node: Node) => typeof node.props.onClick === 'function' && node.props.children === 'wrapped.retry')[0] as Node
    expect(retry).toBeDefined()
    TestRenderer.act(() => { (retry.props.onClick as () => void)() })
    expect(spies.onRetry).toHaveBeenCalledOnce()
  })

  it('shows a busy skeleton with its name and keeps the way back while it loads', () => {
    const { tree } = renderCover({ state: 'loading' })
    const busy = tree.root.findAll((node: Node) => node.props.accessibilityLabel === 'wrapped.loading')
    expect(busy.length).toBeGreaterThan(0)
    expect(texts(tree)).toContain('top')
  })
})
