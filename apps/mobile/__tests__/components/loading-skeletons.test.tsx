import type { ReactElement } from 'react'
import { StyleSheet } from 'react-native'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import { PushDevicesRow } from '@/components/profile/push-devices-row'
import NotionCallbackScreen from '@/app/auth-callback/notion'
import { ProactiveAction } from '@/components/chat/proactive-action'
import { createTokensV2 } from '@/lib/theme'
import { getPrefersReducedMotion } from '@/lib/motion'

const system = vi.hoisted(() => ({ top: 0 }))
vi.mock('react-native-safe-area-context', async (original) => ({
  ...await original<typeof import('react-native-safe-area-context')>(),
  useSafeAreaInsets: () => ({ top: system.top, right: 0, bottom: 0, left: 0 }),
}))

const mocks = vi.hoisted(() => ({ reason: null as string | null, waiting: true, act: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('expo-router', () => ({ useRouter: () => ({ replace: vi.fn() }), useLocalSearchParams: () => ({ code: 'c', state: 's' }) }))
vi.mock('@tanstack/react-query', async (original) => ({ ...await original<typeof import('@tanstack/react-query')>(), useQueryClient: () => ({ invalidateQueries: vi.fn() }) }))
vi.mock('@/lib/api-client', () => ({ apiClient: () => new Promise(() => {}) }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))
vi.mock('@/hooks/use-proactive-action', () => ({ useProactiveAction: () => ({ reason: mocks.reason, waiting: mocks.waiting, allowance: 10, act: mocks.act, aiMessagesPeriod: 'day' }) }))

const TestRenderer = require('react-test-renderer')
const tokens = createTokensV2('purple', 'dark')

type Node = { type: unknown; props: Record<string, any>; findAll(predicate: (node: Node) => boolean): Node[] }

let tree: { root: Node; unmount(): void } | undefined

beforeAll(async () => { await getPrefersReducedMotion() })

afterEach(() => { TestRenderer.act(() => tree?.unmount()); tree = undefined; mocks.reason = null; mocks.waiting = true; mocks.act.mockClear() })

function render(element: ReactElement) {
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree!.root
}

function hosts(root: Node, testID: string) {
  return root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID)
}

function texts(root: Node) {
  return root.findAll((node) => node.type === 'Text').flatMap((node) => [node.props.children].flat()).filter((child) => typeof child === 'string')
}

function expectNoSpinner(root: Node) {
  expect(root.findAll((node) => node.type === 'ActivityIndicator' || node.type === 'RefreshControl')).toHaveLength(0)
}

describe('a wait shows a skeleton shaped like its final layout on Android, never Loading text', () => {
  it('holds the device line under the alerts switch with a named skeleton line', () => {
    const root = render(<PushDevicesRow tokens={tokens} count={undefined} max={undefined} currentDeviceRegistered={false} supported loading error={false}
      permissionStatus="granted" registrationStatus="idle" onToggle={vi.fn()} onOpenSettings={vi.fn()} onRetry={vi.fn()} />)
    const slot = hosts(root, 'push-devices-skeleton')
    expect(slot).toHaveLength(1)
    expect(StyleSheet.flatten(slot[0]!.props.style)).toMatchObject({ paddingBottom: 12 })
    expect(hosts(slot[0]!, 'skeleton-unit-fill')[0]!.props).toMatchObject({ accessibilityRole: 'progressbar', accessibilityLabel: 'profile.loading', accessibilityState: { busy: true } })
    expect(texts(root)).not.toContain('profile.loading')
    expectNoSpinner(root)
  })

  it('holds the Notion return with the settings rows it lands on', () => {
    const root = render(<NotionCallbackScreen />)
    const skeleton = hosts(root, 'skeleton-unit-settings')
    expect(skeleton).toHaveLength(1)
    expect(skeleton[0]!.props).toMatchObject({ accessibilityRole: 'progressbar', accessibilityLabel: 'common.loading', accessibilityState: { busy: true } })
    expect(hosts(skeleton[0]!, 'settings-skeleton-row')).toHaveLength(2)
    expect(texts(root)).not.toContain('common.loading')
    expectNoSpinner(root)
  })

  it('draws the skeleton face behind the proactive action text link while its status loads, as on web, with no Loading line', () => {
    const root = render(<ProactiveAction item={createMockProactiveItem()} acted={false} isOnline onSend={vi.fn()} />)
    const action = root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button')[0]!
    expect(action.props).toMatchObject({ disabled: true, accessibilityState: { disabled: true, busy: true }, accessibilityHint: undefined })
    const style = StyleSheet.flatten(typeof action.props.style === 'function' ? action.props.style({ pressed: false }) : action.props.style)
    expect(style).toMatchObject({ opacity: 1 })
    expect(style.backgroundColor).toBeUndefined()
    expect(hosts(action, 'skeleton-face')).toHaveLength(1)
    expect(texts(root)).not.toContain('common.loading')
    expectNoSpinner(root)
  })

  it('dims an unavailable proactive action and explains it without a skeleton face', () => {
    mocks.reason = 'shell.composer.offline.reason'
    mocks.waiting = false
    const root = render(<ProactiveAction item={createMockProactiveItem()} acted={false} isOnline={false} onSend={vi.fn()} />)
    const action = root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button')[0]!
    expect(action.props.accessibilityState).toEqual({ disabled: true, busy: false })
    const style = StyleSheet.flatten(typeof action.props.style === 'function' ? action.props.style({ pressed: false }) : action.props.style)
    expect(style).toMatchObject({ opacity: 0.5 })
    expect(style.backgroundColor).toBeUndefined()
    expect(hosts(action, 'skeleton-face')).toHaveLength(0)
    expect(action.props.accessibilityHint).toBeTruthy()
  })
})

describe('the waiting wheel', () => {
  it('puts the habit in front where the wheel puts it, with room for Orbit', async () => {
    const { Day } = await import('@/components/kit/page-skeleton')
    const root = render(<Day />)
    expect(StyleSheet.flatten(hosts(root, 'waiting-moons')[0]!.props.style).top).toBe('46%')
    const moons = hosts(root, 'waiting-moons')[0]!.findAll((node) => node.type === 'View' && StyleSheet.flatten(node.props.style)?.height === 64)
    expect(moons).toHaveLength(6)
    expect(StyleSheet.flatten(moons[2]!.props.style).top).toBe(-32)
  })
})

describe('a waiting page on Android', () => {
  afterEach(() => { system.top = 0 })
  it.each([[false, 44], [true, 0]] as const)('leaves the bar of the system free one time, taken=%s', async (taken, top) => {
    const { PageSkeleton } = await import('@/components/kit/page-skeleton')
    const { TopInset } = await import('@/components/kit/top-inset')
    system.top = 44
    const root = render(<TopInset taken={taken}><PageSkeleton shape="habit" label="wait" /></TopInset>)
    expect(StyleSheet.flatten(hosts(root, 'page-skeleton-habit')[0]!.props.style).paddingTop).toBe(top)
  })
})

describe('the page of a new habit on Android while its parts load', () => {
  it('shows the dots of the flow, the place of Orbit, two title lines and the panel', async () => {
    const { HabitFlowWaiting } = await import('@/components/habits/guided/habit-flow-waiting')
    const { HABIT_CREATE_DOTS } = await import('@orbit/shared/utils')
    const root = render(<HabitFlowWaiting onClose={() => {}} />)
    expect(hosts(root, 'page-skeleton-flow')).toHaveLength(1)
    const dots = root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === `habits.flow.progress`)
    expect(dots.length).toBeGreaterThan(0)
    expect(root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'habits.flow.close').length).toBeGreaterThan(0)
    expect(dots[0]!.props.children, 'one dot for each step of the create flow, from the first picture').toHaveLength(HABIT_CREATE_DOTS)
    expectNoSpinner(root)
  })
})
