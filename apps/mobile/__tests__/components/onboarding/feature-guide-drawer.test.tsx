import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Platform } from 'react-native'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { FeatureGuideDrawer } from '@/components/onboarding/feature-guide-drawer'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/components/ui/chip', () => ({
  Chip: ({
    children,
    onPress,
  }: {
    children: React.ReactNode
    onPress: () => void
  }) => React.createElement('ChipStub', { onPress }, children),
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({
    currentScheme: 'purple',
    currentTheme: 'dark',
  }),
}))

const TestRenderer = require('react-test-renderer')

type RenderedNode = {
  props: Record<string, unknown>
  type?: unknown
}

type RenderedTree = {
  root: {
    findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[]
  }
  toJSON: () => unknown
}

function pressTab(tree: RenderedTree, label: string) {
  const tab = tree.root.findAll(
    (node) => node.props.children === label && typeof node.props.onPress === 'function',
  )[0]
  if (!tab) throw new Error(`Missing tab: ${label}`)
  TestRenderer.act(() => {
    ;(tab.props.onPress as () => void)()
  })
}

function getTabLabels(tree: RenderedTree) {
  return tree.root.findAll(
    (node) => node.type === 'ChipStub'
      && typeof node.props.onPress === 'function'
      && typeof node.props.children === 'string'
      && node.props.children.startsWith('onboarding.featureGuide.'),
  ).map((node) => node.props.children)
}

describe('FeatureGuideDrawer (mobile)', () => {
  it('names the sheet with its question, never the bare guide noun', () => {
    let tree: RenderedTree
    TestRenderer.act(() => { tree = TestRenderer.create(<FeatureGuideDrawer open onClose={vi.fn()} />) })
    const titles = tree!.root.findAll((node) => typeof node.props.title === 'string' && 'open' in node.props).map((node) => node.props.title)
    expect([...new Set(titles)]).toEqual(['onboarding.featureGuide.question'])
  })

  it('omits internal habit type entries from the habits guide', () => {
    let tree: RenderedTree
    TestRenderer.act(() => { tree = TestRenderer.create(<FeatureGuideDrawer open onClose={vi.fn()} />) })
    expect(JSON.stringify(tree!.toJSON())).not.toMatch(/habitsSection\.(oneTimeTasks|flexible|general)(Title|Desc)/)
  })

  it('renders the eight guide subjects in their product order', () => {
    let tree: RenderedTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<FeatureGuideDrawer open onClose={vi.fn()} />)
    })

    expect(getTabLabels(tree!)).toEqual([
      'onboarding.featureGuide.habits',
      'onboarding.featureGuide.astra',
      'onboarding.featureGuide.connect',
      'onboarding.featureGuide.progress',
      'onboarding.featureGuide.calendar',
      'onboarding.featureGuide.rewards',
      'onboarding.featureGuide.reminders',
      'onboarding.featureGuide.widget',
    ])

    pressTab(tree!, 'onboarding.featureGuide.progress')
    expect(JSON.stringify(tree!.toJSON())).toContain(
      'onboarding.featureGuide.progressSection.goalsTitle',
    )
    expect(JSON.stringify(tree!.toJSON())).not.toContain(
      'onboarding.featureGuide.progressSection.metricsTitle',
    )
  })

  it('opens the reminders and widget entry sets', () => {
    let tree: RenderedTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<FeatureGuideDrawer open onClose={vi.fn()} />)
    })

    pressTab(tree!, 'onboarding.featureGuide.reminders')
    expect(JSON.stringify(tree!.toJSON())).toContain(
      'onboarding.featureGuide.remindersSection.configuringRemindersTitle',
    )

    pressTab(tree!, 'onboarding.featureGuide.widget')
    expect(JSON.stringify(tree!.toJSON())).toContain(
      'onboarding.featureGuide.widgetSection.opensTitle',
    )
  })

  it('describes the iOS widget on iOS without the Android name or refresh', () => {
    const platform = Platform.OS
    Platform.OS = 'ios'
    try {
      let tree: RenderedTree
      TestRenderer.act(() => {
        tree = TestRenderer.create(<FeatureGuideDrawer open onClose={vi.fn()} />)
      })
      pressTab(tree!, 'onboarding.featureGuide.widget')
      const rendered = JSON.stringify(tree!.toJSON())
      expect(rendered).toContain('onboarding.featureGuide.widgetSection.todayDescIos')
      expect(rendered).toContain('onboarding.featureGuide.widgetSection.opensDescIos')
      expect(rendered).not.toContain('onboarding.featureGuide.widgetSection.todayDesc"')
      expect(rendered).not.toContain('onboarding.featureGuide.widgetSection.opensDesc"')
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
    let tree: RenderedTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<FeatureGuideDrawer open onClose={vi.fn()} />)
    })

    pressTab(tree!, 'onboarding.featureGuide.calendar')
    expect(JSON.stringify(tree!.toJSON())).not.toContain(
      `onboarding.featureGuide.calendarSection.${['colors', 'Title'].join('')}`,
    )

    pressTab(tree!, 'onboarding.featureGuide.rewards')
    for (const prefix of ['insights', 'retrospective']) {
      expect(JSON.stringify(tree!.toJSON())).not.toContain(
        `onboarding.featureGuide.rewardsSection.${prefix}Title`,
      )
    }
  })
})
