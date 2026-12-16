import React from 'react'
import { StyleSheet } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CalendarImportPrompt } from '@/components/onboarding/calendar-import-prompt'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import { useUIStore } from '@/stores/ui-store'
import { setAccountId } from '@/lib/account-scope'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { expectStackedSheetActions, sheetActionsUseActionPair, sheetSlotButtons } from '@/__tests__/support/sheet-slots'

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

vi.mock('@/lib/theme', () => ({
  createTokensV2: () => new Proxy({}, { get: () => '#111111' }),
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) =>
    React.createElement('PillButton', { ...props, onPress: props.onClick, accessibilityLabel: props.accessibleName ?? (typeof children === 'string' ? children : undefined) }, children),
}))

function renderPrompt() {
  let tree: any = null
  TestRenderer.act(() => {
    tree = TestRenderer.create(React.createElement(CalendarImportPrompt, { suppressed: false }))
  })
  renderedTrees.push(tree)
  return tree!
}

function sheetCount(tree: { root: { findAllByType: (type: string) => unknown[] } }): number {
  return tree.root.findAllByType('Sheet').length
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
  beforeEach(() => {
    sheetTestControls.defer(true)
  })

  afterEach(() => {
    sheetTestControls.defer(false)
  })

  it('opens calendar sync only after the sheet dismisses', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    const importAction = tree.root.findAllByType('PillButton').find((node: any) => node.props.variant !== 'ghost')

    TestRenderer.act(() => {
      importAction.props.onClick()
    })

    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(mocks.push).not.toHaveBeenCalled()

    TestRenderer.act(() => {
      sheetTestControls.completeDismissal()
    })

    expect(mocks.push).toHaveBeenCalledWith('/calendar?import=1')
    expect(mocks.push).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the route moves to the calendar', () => { mocks.pathname = '/calendar' }],
    ['a profile refresh records the import', () => { mocks.profile = baseProfile({ hasImportedCalendar: true }) }],
  ])('keeps the presented prompt mounted until its native dismissal finishes when %s', (_reason, change) => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    expect(sheetCount(tree)).toBe(1)

    TestRenderer.act(() => {
      change()
      tree.update(React.createElement(CalendarImportPrompt, { suppressed: false }))
    })

    expect(sheetCount(tree)).toBe(1)
    expect(sheetTestControls.isDismissPending).toBe(true)

    TestRenderer.act(() => {
      sheetTestControls.completeDismissal()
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
  it('shows the sheet once onboarding is complete', () => {
    mocks.profile = baseProfile()
    expect(sheetCount(renderPrompt())).toBe(1)
  })

  it.each([[false, 'onboarding.wizard.calendarTitle'], [true, 'onboarding.wizard.calendarQuestion']])('titles the sheet as a question in the person\'s words with orbit_guided_flows %s', (guided, title) => {
    mocks.profile = baseProfile()
    mocks.guided = guided
    const sheet = renderPrompt().root.findAll((node: any) => node.props?.title !== undefined && typeof node.type !== 'string')[0]
    expect(sheet.props.title).toBe(title)
    mocks.guided = false
  })

  it('centres its copy and uses a ghost pill to dismiss', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    const quiet = tree.root.findAll((node: any) => node.type === 'PillButton' && node.props.variant === 'ghost')[0]
    const description = tree.root.findAll((node: any) => node.type === 'Text' && node.props.children === 'onboarding.wizard.calendarDescription')[0]

    expect(quiet.props.variant).toBe('ghost')
    expect(StyleSheet.flatten(description.props.style).textAlign).toBe('center')
  })

  it('leaves the body outer inset to the sheet primitive', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    const body = tree.root.findByType('SheetBody')
    const caller = body.findByProps({ testID: 'prompt-sheet' })
    const style = StyleSheet.flatten(caller.props.style) ?? {}
    expect(Object.entries(style).filter(([property]) => property.startsWith('padding'))).toEqual([])
    expect(caller.findAll((node: any) => node.type === 'Text' && node.props.children === 'onboarding.wizard.calendarDescription')).toHaveLength(1)
  })

  it('pins Import and Later in the sheet footer, never in the scrolling body', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()

    expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['onboarding.wizard.calendarButton', 'common.later'])
    expectStackedSheetActions(tree.root)
    expect(sheetActionsUseActionPair(tree.root)).toBe(true)
    expect(sheetSlotButtons(tree.root, 'SheetBody')).toEqual([])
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
  beforeEach(() => {
    sheetTestControls.defer(true)
  })

  afterEach(() => {
    sheetTestControls.defer(false)
  })

  it('keeps the sheet mounted until the dismissal completes, then dismisses the prompt', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    expect(sheetCount(tree)).toBe(1)

    const later = tree.root.findAll((node: any) => node.type === 'PillButton' && node.props.variant === 'ghost')[0]
    if (!later) throw new Error('Later action not found')
    TestRenderer.act(() => {
      later.props.onPress()
    })

    expect(sheetCount(tree)).toBe(1)
    expect(sheetTestControls.isDismissPending).toBe(true)

    TestRenderer.act(() => {
      sheetTestControls.completeDismissal()
    })

    expect(sheetCount(tree)).toBe(0)
  })
})

describe('CalendarImportPrompt under the overlay layer', () => {
  afterEach(() => {
    sheetTestControls.defer(false)
    TestRenderer.act(() => setAccountId(null))
  })

  it('closes through the native dismissal when suppressed, without dismissing the prompt', () => {
    mocks.profile = baseProfile()
    const tree = renderPrompt()
    expect(sheetCount(tree)).toBe(1)
    sheetTestControls.defer(true)
    TestRenderer.act(() => {
      tree.update(React.createElement(CalendarImportPrompt, { suppressed: true }))
    })
    expect(sheetCount(tree)).toBe(1)
    expect(sheetTestControls.isDismissPending).toBe(true)
    TestRenderer.act(() => sheetTestControls.completeDismissal())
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
    const later = tree.root.findAll((node: any) => node.type === 'PillButton' && node.props.variant === 'ghost')[0]
    TestRenderer.act(() => later.props.onPress())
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
