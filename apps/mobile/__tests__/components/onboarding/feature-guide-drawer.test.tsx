import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Platform } from 'react-native'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { FeatureGuideDrawer } from '@/components/onboarding/feature-guide-drawer'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const TestRenderer = require('react-test-renderer')

interface RenderedNode {
  type: unknown
  props: Record<string, unknown>
  children: unknown[]
  findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[]
}
interface RenderedTree { root: RenderedNode; unmount: () => void }

const trees: RenderedTree[] = []
function show(): RenderedTree {
  let tree!: RenderedTree
  TestRenderer.act(() => { tree = TestRenderer.create(<FeatureGuideDrawer open onClose={vi.fn()} />) })
  trees.push(tree)
  return tree
}
afterEach(() => { TestRenderer.act(() => { for (const tree of trees.splice(0)) tree.unmount() }) })

const hosts = (tree: RenderedTree) => tree.root.findAll((node) => typeof node.type === 'string')
const textOf = (node: RenderedNode): string => node.children.map((child) => typeof child === 'string' ? child : textOf(child as RenderedNode)).join('')
const rendered = (tree: RenderedTree) => hosts(tree).filter((node) => node.type === 'Text').map(textOf).join('\n')
const headings = (tree: RenderedTree) => hosts(tree).filter((node) => node.props.accessibilityRole === 'header' && typeof node.props.accessibilityLabel === 'string').map((node) => node.props.accessibilityLabel as string)
const rows = (tree: RenderedTree) => hosts(tree).filter((node) => typeof node.props.onPress === 'function' && textOf(node).startsWith('onboarding.featureGuide.'))

function pressTab(tree: RenderedTree, label: string) {
  const row = rows(tree).find((node) => textOf(node) === label)
  if (!row) throw new Error(`Missing subject: ${label}`)
  TestRenderer.act(() => { (row.props.onPress as () => void)() })
}

describe('FeatureGuideDrawer (mobile)', () => {
  it('opens on its question, never on the bare guide noun', () => {
    expect(headings(show())).toEqual(['onboarding.featureGuide.question'])
  })

  it('renders nothing when closed', () => {
    let tree!: RenderedTree
    TestRenderer.act(() => { tree = TestRenderer.create(<FeatureGuideDrawer open={false} onClose={vi.fn()} />) })
    expect(tree.root.findAll((node) => typeof node.type === 'string')).toHaveLength(0)
    TestRenderer.act(() => { tree.unmount() })
  })

  it('renders the eight guide subjects in the order of the drawing', () => {
    expect(rows(show()).map(textOf)).toEqual([
      'onboarding.featureGuide.habits',
      'onboarding.featureGuide.calendar',
      'onboarding.featureGuide.astra',
      'onboarding.featureGuide.connect',
      'onboarding.featureGuide.rewards',
      'onboarding.featureGuide.progress',
      'onboarding.featureGuide.reminders',
      'onboarding.featureGuide.widget',
    ])
  })

  it('omits internal habit type entries from the habits guide', () => {
    const tree = show()
    pressTab(tree, 'onboarding.featureGuide.habits')
    expect(rendered(tree)).toContain('onboarding.featureGuide.habitsSection.creatingTitle')
    expect(rendered(tree)).not.toMatch(/habitsSection\.(oneTimeTasks|flexible|general)(Title|Desc)/)
  })

  it('opens a subject with its own title, and the back control returns to the question', () => {
    const tree = show()
    pressTab(tree, 'onboarding.featureGuide.progress')
    expect(headings(tree)).toEqual(['about.featureGuide onboarding.featureGuide.progress'])
    expect(rendered(tree)).toContain('onboarding.featureGuide.progressSection.goalsTitle')
    expect(rendered(tree)).not.toContain('onboarding.featureGuide.progressSection.metricsTitle')
    const back = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'common.back')!
    TestRenderer.act(() => { (back.props.onPress as () => void)() })
    expect(headings(tree)).toEqual(['onboarding.featureGuide.question'])
  })

  it('returns from a subject to the question on the Android back', () => {
    const tree = show()
    pressTab(tree, 'onboarding.featureGuide.progress')
    TestRenderer.act(() => { dismissTopOverlay('system-back') })
    expect(headings(tree)).toEqual(['onboarding.featureGuide.question'])
  })

  it('opens the reminders and widget entry sets', () => {
    const tree = show()
    pressTab(tree, 'onboarding.featureGuide.reminders')
    expect(rendered(tree)).toContain('onboarding.featureGuide.remindersSection.configuringRemindersTitle')
    const back = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'common.back')!
    TestRenderer.act(() => { (back.props.onPress as () => void)() })
    pressTab(tree, 'onboarding.featureGuide.widget')
    expect(rendered(tree)).toContain('onboarding.featureGuide.widgetSection.opensTitle')
  })

  it('describes the iOS widget on iOS without the Android name or refresh', () => {
    const platform = Platform.OS
    Platform.OS = 'ios'
    try {
      const tree = show()
      pressTab(tree, 'onboarding.featureGuide.widget')
      const text = rendered(tree)
      expect(text).toContain('onboarding.featureGuide.widgetSection.todayDescIos')
      expect(text).toContain('onboarding.featureGuide.widgetSection.opensDescIos')
      expect(text).not.toContain('onboarding.featureGuide.widgetSection.todayDesc\n')
      expect(text).not.toMatch(/widgetSection\.opensDesc($|\n)/)
      for (const messages of [en, ptBR]) {
        const section = messages.onboarding.featureGuide.widgetSection
        expect(`${section.todayDescIos} ${section.opensDescIos}`).not.toMatch(/android|refresh|atualizar/i)
      }
    } finally {
      Platform.OS = platform
    }
  })

  it('states that the Android widget opens Orbit and never logs', () => {
    expect(en.onboarding.featureGuide.widgetSection.opensDesc).toBe(
      'The widget never logs a habit, and a tap anywhere on it opens Orbit.',
    )
    expect(ptBR.onboarding.featureGuide.widgetSection.opensDesc).toBe(
      'O widget nunca registra um hábito, e um toque em qualquer lugar dele abre o Orbit.',
    )
  })

  it('describes the bell as the inbox for everything Orbit sends', () => {
    expect(en.onboarding.featureGuide.remindersSection.bellDesc).toBe(
      'The bell opens everything Orbit sends you, with a badge that counts the unread ones.',
    )
    expect(ptBR.onboarding.featureGuide.remindersSection.bellDesc).toBe(
      'O sino abre tudo o que o Orbit envia, com um número que mostra quantos você ainda não leu.',
    )
  })

  it('uses count-free tool titles and single-sentence outcome descriptions in both locales', () => {
    expect(en.onboarding.featureGuide.astraSection.toolsBreadthTitle).toBe('Built-in tools')
    expect(ptBR.onboarding.featureGuide.astraSection.toolsBreadthTitle).toBe('Ferramentas integradas')
    expect(en.onboarding.featureGuide.connectSection.assistantCanDoTitle).toBe('Tools')
    expect(ptBR.onboarding.featureGuide.connectSection.assistantCanDoTitle).toBe('Ferramentas')
  })

  it('omits entries for retired surfaces', () => {
    const tree = show()
    pressTab(tree, 'onboarding.featureGuide.calendar')
    expect(rendered(tree)).toContain('onboarding.featureGuide.calendarSection.dayDetailsTitle')
    expect(rendered(tree)).not.toContain(`onboarding.featureGuide.calendarSection.${['colors', 'Title'].join('')}`)
    const back = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'common.back')!
    TestRenderer.act(() => { (back.props.onPress as () => void)() })
    pressTab(tree, 'onboarding.featureGuide.rewards')
    for (const prefix of ['insights', 'retrospective']) {
      expect(rendered(tree)).not.toContain(`onboarding.featureGuide.rewardsSection.${prefix}Title`)
    }
  })
})
