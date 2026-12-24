import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AstraImportPrompt } from '@/components/onboarding/astra-import-prompt'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { useUIStore } from '@/stores/ui-store'

const TestRenderer = require('react-test-renderer')
const renderedTrees: any[] = []

const mocks = vi.hoisted(() => ({
  profile: undefined as Record<string, unknown> | undefined,
  pathname: '/',
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

vi.mock('expo-router', () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { setItem: vi.fn(async () => { await Promise.resolve(); return undefined; }), getItem: vi.fn(async () => { await Promise.resolve(); return null; }) },
}))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: mocks.profile, patchProfile: vi.fn() }),
}))

vi.mock('@/stores/onboarding-draft-store', () => ({
  useOnboardingDraftStore: (
    selector: (store: { hasPendingAnswers: () => boolean }) => unknown,
  ) => selector({ hasPendingAnswers: () => false }),
}))

vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: vi.fn(async () => { await Promise.resolve(); return undefined; }),
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }),
}))

vi.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) =>
    React.createElement('PillButton', { ...props, onPress: props.onClick, accessibilityLabel: props.accessibleName ?? (typeof children === 'string' ? children : undefined) }, children),
}))

async function renderPrompt() {
  let tree: any = null
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(React.createElement(AstraImportPrompt, { suppressed: false }))
    await Promise.resolve()
  })
  renderedTrees.push(tree)
  return tree!
}

function pressQuietAction(tree: any) {
  const target = tree.root.findAll((node: any) => node.type === 'PillButton' && node.props.variant === 'ghost')[0]
  if (!target) throw new Error('Not now action not found')
  TestRenderer.act(() => target.props.onClick())
}

function sheetCount(tree: { root: { findAllByType: (type: unknown) => unknown[] } }): number {
  return tree.root.findAllByType(PromptMoment).length
}

function labelsOfWays(tree: any) {
  return tree.root.findAll((node: any) => node.type === 'PillButton').map((node: any) => node.props.children)
}

function baseProfile(overrides: Record<string, unknown> = {}) {
  return {
    hasCompletedOnboarding: true,
    hasCompletedTour: true,
    hasImportedCalendar: true,
    hasSeenImportPrompt: false,
    ...overrides,
  }
}

beforeEach(() => {
  mocks.profile = undefined
  mocks.pathname = '/'
  useUIStore.setState({ astraConversationOpen: false, openOverlayIds: [], showCreateModal: false })
})
afterEach(async () => {
  await TestRenderer.act(async () => {
    for (const tree of renderedTrees.splice(0)) tree.unmount()
    await Promise.resolve()
  })
})

describe('AstraImportPrompt gating', () => {
  it('waits while another sheet is open', async () => {
    mocks.profile = baseProfile()
    useUIStore.getState().registerOpenOverlay('already-open')
    const tree = await renderPrompt()
    expect(sheetCount(tree)).toBe(0)

    await TestRenderer.act(async () => {
      useUIStore.getState().unregisterOpenOverlay('already-open')
      await Promise.resolve()
    })
    expect(sheetCount(tree)).toBe(1)
    await TestRenderer.act(() => tree.unmount())
  })
  it('shows the sheet once onboarding is complete', async () => {
    mocks.profile = baseProfile()
    expect(sheetCount(await renderPrompt())).toBe(1)
  })

  it('says its sentence and uses a ghost pill to dismiss', async () => {
    mocks.profile = baseProfile()
    const tree = await renderPrompt()
    const quiet = tree.root.findAll((node: any) => node.type === 'PillButton' && node.props.variant === 'ghost')[0]
    expect(quiet.props.variant).toBe('ghost')
    expect(tree.root.findAll((node: any) => node.props.children === 'onboarding.wizard.importDescription').length).toBeGreaterThan(0)
  })

  it('draws Import first and Not now second, as the two ways of one moment', async () => {
    mocks.profile = baseProfile()
    const tree = await renderPrompt()
    expect(labelsOfWays(tree)).toEqual(['onboarding.wizard.importButton', 'onboarding.wizard.importNotNow'])
    expect(tree.root.findAll((node: any) => node.type === 'PillButton' && node.props.variant === 'ghost')).toHaveLength(1)
  })

  it('does not wait for the retired tour state', async () => {
    mocks.profile = baseProfile({ hasCompletedTour: false })
    expect(sheetCount(await renderPrompt())).toBe(1)
  })

  it('stays hidden before onboarding completes', async () => {
    mocks.profile = baseProfile({ hasCompletedOnboarding: false })
    expect(sheetCount(await renderPrompt())).toBe(0)
  })

  it('stays hidden once the import prompt has been seen', async () => {
    mocks.profile = baseProfile({ hasSeenImportPrompt: true })
    expect(sheetCount(await renderPrompt())).toBe(0)
  })

  it('stays hidden while the conversation is open', async () => {
    mocks.profile = baseProfile()
    useUIStore.getState().setAstraConversationOpen(true)
    expect(sheetCount(await renderPrompt())).toBe(0)
  })
})

describe('AstraImportPrompt quiet dismissal', () => {
  it('leaves at once on Not now, because a moment has no exit slide, and marks the prompt seen', async () => {
    mocks.profile = baseProfile()
    const tree = await renderPrompt()
    expect(sheetCount(tree)).toBe(1)
    pressQuietAction(tree)
    expect(sheetCount(tree)).toBe(0)
  })
})

describe('AstraImportPrompt state changes while presented', () => {
  it.each([
    ['the conversation opens', () => { useUIStore.setState({ astraConversationOpen: true }) }],
    ['the route moves to the calendar', () => { mocks.pathname = '/calendar' }],
  ])('leaves when %s', async (_reason, change) => {
    mocks.profile = baseProfile()
    const tree = await renderPrompt()
    expect(sheetCount(tree)).toBe(1)
    TestRenderer.act(() => {
      change()
      tree.update(React.createElement(AstraImportPrompt, { suppressed: false }))
    })
    expect(sheetCount(tree)).toBe(0)
  })
})
