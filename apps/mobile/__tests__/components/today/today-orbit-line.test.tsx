import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { formatAPIDateInTimeZone } from '@orbit/shared/utils'
import { TodayAstra } from '@/components/today/today-astra'
import { useUIStore } from '@/stores/ui-store'

const mocks = vi.hoisted(() => {
  const profile: { id: string; timeZone: string; hasProAccess: boolean; aiMessagesUsed: number; aiMessagesLimit: number; lastCompletionDate?: string } = { id: 'profile', timeZone: 'UTC', hasProAccess: false, aiMessagesUsed: 0, aiMessagesLimit: 5 }
  return { online: true, proactive: true, profile }
})

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('expo-router', () => ({ useRouter: () => ({ navigate: vi.fn() }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: mocks.profile, isPending: false, isError: false }) }))
vi.mock('@/hooks/use-proactive-item', () => ({ useProactiveItem: () => ({ item: mocks.proactive ? createMockProactiveItem({ text: 'Check in' }) : null, openItem: vi.fn() }) }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
type Tree = import('react-test-renderer').ReactTestRenderer

const DAY = 86_400_000
const beyondTheWindow = () => formatAPIDateInTimeZone(new Date(Date.now() - 40 * DAY), 'UTC')

async function renderLine(): Promise<Tree> {
  let tree!: Tree
  await renderer.act(async () => {
    tree = renderer.create(<TodayAstra today={formatAPIDateInTimeZone(new Date(), 'UTC')} isTodaySelected suppressed={false} />)
    await Promise.resolve()
  })
  return tree
}
const row = (tree: Tree) => tree.root.findAll(node => typeof node.type === 'string' && node.props.testID === 'today-astra-slot')[0]!

describe('Android Orbit line on Hoje', () => {
  beforeEach(() => {
    mocks.online = true
    mocks.proactive = true
    mocks.profile = { id: 'profile', timeZone: 'UTC', hasProAccess: false, aiMessagesUsed: 0, aiMessagesLimit: 5 }
    useUIStore.setState({ astraConversationOpen: false })
  })

  it('names the row by the sentence and hints the conversation', async () => {
    enableTestFlags('orbit_guided_flows')
    const tree = await renderLine()
    expect(tree.root.findAll((node) => String(node.type) === 'OrbitMascotProbe' || node.props.testID === 'orbit-mascot')).toHaveLength(0)
    expect(row(tree).props.accessibilityLabel).toBe('Check in')
    expect(row(tree).props.accessibilityHint).toBe('todayAstra.openConversation')
  })

  it('shows a first person reason offline, and the press opens the conversation', async () => {
    enableTestFlags('orbit_guided_flows')
    mocks.online = false
    const tree = await renderLine()
    expect(row(tree).props.accessibilityLabel).toBe('todayAstra.guided.offline')
    await renderer.act(() => { (row(tree).props.onPress as () => void)() })
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
  })

  it('shows the rest reason at the message limit', async () => {
    enableTestFlags('orbit_guided_flows')
    mocks.profile = { ...mocks.profile, aiMessagesUsed: 5 }
    const tree = await renderLine()
    expect(row(tree).props.accessibilityLabel).toBe('conversation.restLimit')
  })

  it('shows the sentence with no count of days for a gap beyond the window, as a link to Progresso', async () => {
    enableTestFlags('orbit_guided_flows')
    mocks.proactive = false
    mocks.profile = { ...mocks.profile, lastCompletionDate: beyondTheWindow() }
    const tree = await renderLine()
    expect(row(tree).props.accessibilityLabel).toBe('todayAstra.guided.returning')
    expect(row(tree).props.accessibilityRole).toBe('link')
    expect(row(tree).props.accessibilityHint).toBe('todayAstra.viewProgress')
  })

  it('keeps the bounded sentence for a gap beyond the window while the flag is off', async () => {
    mocks.proactive = false
    mocks.profile = { ...mocks.profile, lastCompletionDate: beyondTheWindow() }
    const tree = await renderLine()
    expect(row(tree).props.accessibilityLabel).toBe('todayAstra.returningBounded')
  })

  it('keeps the sentence row while the flag is off and the phone is offline', async () => {
    mocks.online = false
    const tree = await renderLine()
    expect(row(tree).props.accessibilityLabel).toBe('Check in')
  })
})
