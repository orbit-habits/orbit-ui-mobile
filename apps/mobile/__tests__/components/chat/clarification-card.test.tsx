import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { ClarificationRequest } from '@orbit/shared/types'

import { ClarificationCard } from '@/components/chat/clarification-card'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { AccessibilityInfo } from 'react-native'
import { renderedText } from '../../support/react-test-renderer'
import { expectOptionColumn, expectOptionTwoColumns } from '../../support/option-grid'
import { __setWindowDimensions } from '../../../test-mocks/react-native'

interface TestNode {
  type: unknown
  props: {
    children?: unknown
    onPress?: (...args: unknown[]) => unknown
    [key: string]: unknown
  }
}

interface TestTreeRoot extends TestNode {
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
}

interface TestInstance {
  root: TestTreeRoot
  update(element: React.ReactNode): void
}

interface TestRendererApi {
  create(element: React.ReactNode): TestInstance
  act(callback: () => Promise<void> | void): Promise<void>
}

 
const TestRenderer: TestRendererApi = require('react-test-renderer')

interface ColorRecord {
  [key: string]: string
}

const colorProxy = new Proxy<ColorRecord>(
  {},
  {
    get: (_target, prop) => {
      if (prop === 'white') return '#ffffff'
      return '#111111'
    },
  },
)

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-i18next')>(),
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}))

vi.mock('@/hooks/use-time-format', () => ({
  useTimeFormat: () => ({ displayTime: (value: string) => value }),
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({
    colors: colorProxy,
    currentScheme: 'purple',
    currentTheme: 'dark',
  }),
}))

vi.mock('@/lib/theme', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/theme')>()),
  radius: { xl: 20, full: 9999 },
  shadows: { sm: {} },
  createTokensV2: () => new Proxy({}, {
    get: (_target, prop) => {
      if (prop === 'fgOnPrimary') return '#ffffff'
      return '#111111'
    },
  }),
}))

const mutateAsync = vi.fn()
const isPendingRef = { current: false }

vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))
vi.mock('@/hooks/use-resolve-clarification', () => ({
  useResolveClarification: () => ({
    mutateAsync,
    get isPending() {
      return isPendingRef.current
    },
  }),
}))

function findPressables(root: TestTreeRoot): TestNode[] {
  return root.findAll(
    (node) =>
      typeof node.props.onPress === 'function' &&
      typeof node.type === 'string',
  )
}

function findTextNodesWithChild(root: TestTreeRoot, text: string): TestNode[] {
  return root.findAll((node) => {
    if (typeof node.type !== 'function' && node.type !== 'Text') return false
    const children = node.props.children
    if (typeof children === 'string' && children === text) return true
    if (Array.isArray(children) && children.includes(text)) return true
    return false
  })
}

const baseClarification: ClarificationRequest = {
  question: 'habits.clarification.questionFallback',
  operationId: '00000000-0000-0000-0000-000000000001',
  missingArgumentKey: 'frequency_unit',
  quickActions: [
    { label: 'habits.clarification.quickAction.daily', value: '{"frequency_unit":"Day","frequency_quantity":1}', description: null },
    { label: 'habits.clarification.quickAction.weekly', value: '{"frequency_unit":"Week","frequency_quantity":1}', description: null },
    { label: 'habits.clarification.quickAction.threePerWeek', value: '{"frequency_unit":"Week","frequency_quantity":3,"is_flexible":true}', description: null },
    { label: 'habits.clarification.quickAction.oneTime', value: '{"frequency_unit":null}', description: null },
  ],
}

describe('ClarificationCard quick options (mobile)', () => {
  beforeEach(() => {
    mutateAsync.mockReset()
    isPendingRef.current = false
  })

  it('answers with OptionCard quick options and sends the value the button sends', async () => {
    enableTestFlags('orbit_guided_flows')
    mutateAsync.mockResolvedValueOnce({ operation: { status: 'Succeeded' } })
    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={baseClarification} />)
    })
    const cards = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'option-card')
    expect(cards.map((card) => card.props.accessibilityLabel)).toEqual(baseClarification.quickActions.map((action) => action.label))
    await TestRenderer.act(async () => { await cards[1]!.props.onPress!() })
    expect(mutateAsync).toHaveBeenCalledWith({ operationId: baseClarification.operationId, value: baseClarification.quickActions[1]!.value })
  })

  it.each([[412, expectOptionColumn], [1024, expectOptionTwoColumns]] as const)('lays the quick options out for a %i dp window', async (width, expectGrid) => {
    enableTestFlags('orbit_guided_flows')
    __setWindowDimensions({ width: width, height: 900, scale: 1, fontScale: 1 })
    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={baseClarification} />)
    })
    expectGrid(tree.root)
  })

  it('keeps the button row for more than four answers', async () => {
    enableTestFlags('orbit_guided_flows')
    const five = { ...baseClarification, quickActions: [...baseClarification.quickActions, { label: 'habits.clarification.quickAction.daily', value: 'extra', description: null }] }
    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={five} />)
    })
    expect(tree.root.findAll((node) => node.props.testID === 'option-card')).toHaveLength(0)
    expect(findPressables(tree.root)).toHaveLength(5)
  })

  it('keeps the button row when one answer holds more than four words', async () => {
    enableTestFlags('orbit_guided_flows')
    const long = { ...baseClarification, quickActions: [baseClarification.quickActions[0]!, { label: 'Three times every single week', value: 'long', description: null }] }
    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={long} />)
    })
    expect(tree.root.findAll((node) => node.props.testID === 'option-card')).toHaveLength(0)
    expect(findPressables(tree.root)).toHaveLength(2)
  })
})

describe('ClarificationCard (mobile)', () => {
  beforeEach(() => {
    mutateAsync.mockReset()
    isPendingRef.current = false
  })

  it('renders four quick-action buttons', async () => {
    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={baseClarification} />)
    })

    const buttons = findPressables(tree.root)
    expect(buttons).toHaveLength(4)
  })

  it('renders the question text', async () => {
    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={baseClarification} />)
    })

    const questions = findTextNodesWithChild(tree.root, 'habits.clarification.questionFallback')
    expect(questions.length).toBeGreaterThan(0)
  })

  it('calls mutateAsync with the chosen value when a button is pressed', async () => {
    mutateAsync.mockResolvedValueOnce({ operation: { status: 'Succeeded' } })

    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={baseClarification} />)
    })

    const [firstButton] = findPressables(tree.root)
    if (!firstButton?.props.onPress) throw new Error('first button missing onPress')
    await TestRenderer.act(async () => {
      await firstButton.props.onPress!()
    })

    expect(mutateAsync).toHaveBeenCalledWith({
      operationId: '00000000-0000-0000-0000-000000000001',
      value: '{"frequency_unit":"Day","frequency_quantity":1}',
    })
  })

  it('shows success text after a successful resolve', async () => {
    mutateAsync.mockResolvedValueOnce({ operation: { status: 'Succeeded' } })

    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(
        <ClarificationCard clarificationRequest={baseClarification} entityName="meditation" />,
      )
    })

    const [firstButton] = findPressables(tree.root)
    if (!firstButton?.props.onPress) throw new Error('first button missing onPress')
    await TestRenderer.act(async () => {
      await firstButton.props.onPress!()
    })

    const successNodes = findTextNodesWithChild(tree.root, 'habits.clarification.successCreated')
    expect(successNodes.length).toBeGreaterThan(0)
  })

  it('replaces the question with an editable pending preview', async () => {
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {})
    const pendingOperation = makeHeldHabitMessage().pendingOperations![0]!
    const onPreview = vi.fn()
    mutateAsync.mockResolvedValueOnce({ operation: { status: 'PendingConfirmation' }, pendingOperation })
    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={baseClarification} onPreview={onPreview} onPendingOperationConfirmExecute={vi.fn()} onPendingOperationPrepareStepUp={vi.fn()} onPendingOperationVerifyStepUp={vi.fn()} onPendingOperationRevise={vi.fn()} />)
    })
    const [firstButton] = findPressables(tree.root)
    await TestRenderer.act(async () => { await firstButton!.props.onPress!() })
    const output = renderedText(tree.root)
    expect(output).toContain('Beber água')
    expect(output).toContain('chat.operation.approve')
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'chat.operation.edit').length).toBeGreaterThan(0)
    expect(output).toContain('chat.operation.reject')
    expect(announce).toHaveBeenCalledWith('chat.operation.pendingTitle')
    expect(output).not.toContain('habits.clarification.errorGeneric')
    expect(onPreview).toHaveBeenCalledWith(pendingOperation)
    await TestRenderer.act(() => { tree.update(<></>) })
    await TestRenderer.act(() => { tree.update(<ClarificationCard clarificationRequest={baseClarification} pendingOperation={pendingOperation} onPendingOperationConfirmExecute={vi.fn()} onPendingOperationPrepareStepUp={vi.fn()} onPendingOperationVerifyStepUp={vi.fn()} onPendingOperationRevise={vi.fn()} />) })
    expect(renderedText(tree.root)).toContain('chat.operation.approve')
  })

  it.each<{ name: string; error: Error; expectedKey: string }>([
    { name: 'shows expired-error text when resolve throws a 404', error: Object.assign(new Error('expired'), { status: 404 }), expectedKey: 'habits.clarification.errorExpired' },
    { name: 'shows generic-error text when resolve throws a non-404 error', error: new Error('network error'), expectedKey: 'habits.clarification.errorGeneric' },
    { name: 'shows already-resolved error when resolve throws a 409', error: Object.assign(new Error('conflict'), { status: 409 }), expectedKey: 'habits.clarification.errorAlreadyResolved' },
    { name: 'shows expired-error text when resolve throws a 410 Gone', error: Object.assign(new Error('gone'), { status: 410 }), expectedKey: 'habits.clarification.errorExpired' },
  ])('$name', async ({ error, expectedKey }) => {
    mutateAsync.mockRejectedValueOnce(error)

    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={baseClarification} />)
    })

    const [firstButton] = findPressables(tree.root)
    if (!firstButton?.props.onPress) throw new Error('first button missing onPress')
    await TestRenderer.act(async () => {
      await firstButton.props.onPress!()
    })

    const errorNodes = findTextNodesWithChild(tree.root, expectedKey)
    expect(errorNodes.length).toBeGreaterThan(0)
  })

  it('shows generic-error text when operation.status is not Succeeded', async () => {
    mutateAsync.mockResolvedValueOnce({ operation: { status: 'Denied' } })

    let tree!: TestInstance
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<ClarificationCard clarificationRequest={baseClarification} />)
    })

    const [firstButton] = findPressables(tree.root)
    if (!firstButton?.props.onPress) throw new Error('first button missing onPress')
    await TestRenderer.act(async () => {
      await firstButton.props.onPress!()
    })

    const errorNodes = findTextNodesWithChild(tree.root, 'habits.clarification.errorGeneric')
    expect(errorNodes.length).toBeGreaterThan(0)
  })
})
