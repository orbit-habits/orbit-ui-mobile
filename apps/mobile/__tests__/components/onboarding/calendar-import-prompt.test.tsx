import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CalendarImportPrompt } from '@/components/onboarding/calendar-import-prompt'
import { useUIStore } from '@/stores/ui-store'
import { setAccountId } from '@/lib/account-scope'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'

const TestRenderer = require('react-test-renderer')
const renderedTrees: any[] = []

const mocks = vi.hoisted(() => ({
  profile: undefined as Record<string, unknown> | undefined,
  pathname: '/',
  push: vi.fn(),
  guided: false,
}))

vi.mock('@/hooks/use-flag', () => ({ useFlag: () => mocks.guided }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

vi.mock('expo-router', () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
}))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: mocks.profile, invalidate: vi.fn() }),
}))

vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: vi.fn(async () => { await Promise.resolve(); return undefined; }),
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }),
}))

function renderPrompt() {
  let tree: any = null
  TestRenderer.act(() => {
    tree = TestRenderer.create(React.createElement(CalendarImportPrompt, { suppressed: false }))
  })
  renderedTrees.push(tree)
  return tree!
}

function sheetCount(tree: { root: { findAll: (predicate: (node: any) => boolean) => unknown[] } }): number {
  return tree.root.findAll((node) => node.type === 'View' && node.props.testID === 'moment-overlay').length
}

function action(tree: { root: { findAll: (predicate: (node: any) => boolean) => any[] } }, label: string) {
  const found = tree.root.findAll((node) => typeof node.props.onClick === 'function' && node.props.children === label)[0]
  if (!found) throw new Error(`Action not found: ${label}`)
  return found
}

function baseProfile(overrides: Record<string, unknown> = {}) {
  return {
    hasCompletedOnboarding: true,
    hasCompletedTour: true,
    hasImportedCalendar: false,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.profile = undefined
  mocks.pathname = '/'
  useUIStore.setState({ openOverlayIds: [], showCreateModal: false })
})
afterEach(() => {
  TestRenderer.act(() => {
    for (const tree of renderedTrees.splice(0)) tree.unmount()
  })
})

describe('CalendarImportPrompt navigation', () => {
  it('opens calendar sync at once and dismisses the prompt', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    TestRenderer.act(() => { action(tree, 'onboarding.wizard.calendarButton').props.onClick() })
    expect(mocks.push).toHaveBeenCalledWith('/calendar?import=1')
    expect(mocks.push).toHaveBeenCalledTimes(1)
    expect(sheetCount(tree)).toBe(0)
    expect(performQueuedApiMutation).toHaveBeenCalledOnce()
  })

  it.each([
    ['the route moves to the calendar', () => { mocks.pathname = '/calendar' }],
    ['a profile refresh records the import', () => { mocks.profile = baseProfile({ hasImportedCalendar: true }) }],
  ])('closes the prompt without opening calendar sync when %s', (_reason, change) => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    expect(sheetCount(tree)).toBe(1)
    TestRenderer.act(() => {
      change()
      tree.update(React.createElement(CalendarImportPrompt, { suppressed: false }))
    })
    expect(sheetCount(tree)).toBe(0)
    expect(mocks.push).not.toHaveBeenCalled()
  })
})

describe('CalendarImportPrompt gating', () => {
  it('waits until another sheet closes', async () => {
    mocks.profile = baseProfile()
    useUIStore.getState().registerOpenOverlay('already-open')
    const tree = renderPrompt()
    expect(sheetCount(tree)).toBe(0)

    await TestRenderer.act(async () => {
      useUIStore.getState().unregisterOpenOverlay('already-open')
      await Promise.resolve()
    })
    expect(sheetCount(tree)).toBe(1)
    await TestRenderer.act(async () => {
      tree.unmount()
      await Promise.resolve()
    })
  })

  it('shows the prompt once onboarding is complete', () => {
    mocks.profile = baseProfile()
    expect(sheetCount(renderPrompt())).toBe(1)
  })

  it.each([[false, 'onboarding.wizard.calendarTitle'], [true, 'onboarding.wizard.calendarQuestion']])('titles the prompt as a question in the person\'s words with orbit_guided_flows %s', (guided, title) => {
    mocks.profile = baseProfile()
    mocks.guided = guided
    const tree = renderPrompt()
    expect(tree.root.findAll((node: any) => node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === title)).not.toHaveLength(0)
    mocks.guided = false
  })

  it('says its copy once and offers Import and Later as the only ways, Later as plain words', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    expect(tree.root.findAll((node: any) => node.type === 'Text' && node.props.children === 'onboarding.wizard.calendarDescription')).toHaveLength(1)
    expect(action(tree, 'onboarding.wizard.calendarButton')).toBeDefined()
    expect(action(tree, 'common.later').props.variant).toBe('ghost')
  })

  it('does not wait for the retired tour state', () => {
    mocks.profile = baseProfile({ hasCompletedTour: false })
    expect(sheetCount(renderPrompt())).toBe(1)
  })

  it('stays hidden before onboarding completes', () => {
    mocks.profile = baseProfile({ hasCompletedOnboarding: false })
    expect(sheetCount(renderPrompt())).toBe(0)
  })

  it('stays hidden once the calendar has been imported', () => {
    mocks.profile = baseProfile({ hasImportedCalendar: true })
    expect(sheetCount(renderPrompt())).toBe(0)
  })

  it('stays hidden on the calendar-sync route', () => {
    mocks.profile = baseProfile()
    mocks.pathname = '/calendar'
    expect(sheetCount(renderPrompt())).toBe(0)
  })
})

describe('CalendarImportPrompt quiet dismissal', () => {
  it('closes at once on Later and dismisses the prompt', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    expect(sheetCount(tree)).toBe(1)
    TestRenderer.act(() => { action(tree, 'common.later').props.onClick() })
    expect(sheetCount(tree)).toBe(0)
    expect(performQueuedApiMutation).toHaveBeenCalledOnce()
    expect(mocks.push).not.toHaveBeenCalled()
  })
})

describe('CalendarImportPrompt under the overlay layer', () => {
  afterEach(() => {
    TestRenderer.act(() => setAccountId(null))
  })

  it('closes when suppressed, without dismissing the prompt, and returns after', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    expect(sheetCount(tree)).toBe(1)
    TestRenderer.act(() => {
      tree.update(React.createElement(CalendarImportPrompt, { suppressed: true }))
    })
    expect(sheetCount(tree)).toBe(0)
    expect(performQueuedApiMutation).not.toHaveBeenCalled()
    TestRenderer.act(() => {
      tree.update(React.createElement(CalendarImportPrompt, { suppressed: false }))
    })
    expect(sheetCount(tree)).toBe(1)
  })

  it('keeps a dismissal to the account that made it while the prompt stays mounted across accounts', () => {
    mocks.profile = baseProfile()
    TestRenderer.act(() => setAccountId('account-a'))
    const tree = renderPrompt()
    TestRenderer.act(() => action(tree, 'common.later').props.onClick())
    expect(sheetCount(tree)).toBe(0)
    TestRenderer.act(() => {
      tree.update(React.createElement(CalendarImportPrompt, { suppressed: true }))
      setAccountId('account-b')
    })
    TestRenderer.act(() => {
      tree.update(React.createElement(CalendarImportPrompt, { suppressed: false }))
    })
    expect(sheetCount(tree)).toBe(1)
  })
})
