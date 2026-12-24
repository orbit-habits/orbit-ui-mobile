import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, create as createRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { buildAccountScopedStorageKey } from '@orbit/shared/utils'
import { TrialExpiredModal } from '@/components/ui/trial-expired-modal'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'
import { PromptMoment } from '@/components/pro/prompt-moment'


const LEGACY_TRIAL_KEY = 'orbit_trial_expired_seen'
const ACCOUNT_A_TRIAL_KEY = buildAccountScopedStorageKey(LEGACY_TRIAL_KEY, 'user-1')
const ACCOUNT_B_TRIAL_KEY = buildAccountScopedStorageKey(LEGACY_TRIAL_KEY, 'user-2')
const renderedTrees: { unmount: () => void }[] = []
function create(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const tree = createRenderer(<QueryClientProvider client={client}>{element}</QueryClientProvider>)
  renderedTrees.push(tree)
  return tree
}

function holdAccount(userId: string): void {
  useAuthStore.setState({
    isAuthenticated: true,
    user: { userId, name: 'Ada', email: `${userId}@example.com` },
  })
}

function storedFlags(stored: Record<string, string>) {
  return vi
    .spyOn(AsyncStorage, 'multiGet')
    .mockImplementation((keys) =>
      Promise.resolve(keys.map((key): [string, string | null] => [key, stored[key] ?? null])),
    )
}

async function renderModal() {
  let tree: import('react-test-renderer').ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<TrialExpiredModal />)
    await Promise.resolve()
  })
  return tree
}

function renderedText(tree: import('react-test-renderer').ReactTestRenderer | undefined) {
  return tree?.root
    .findAll((node) => String(node.type) === 'Text')
    .map((node) => node.props.children)
}

function parentView(node: import('react-test-renderer').ReactTestInstance) {
  type ParentedInstance = import('react-test-renderer').ReactTestInstance & { parent: ParentedInstance | null }
  let parent = (node as ParentedInstance).parent
  while (parent && String(parent.type) !== 'View') parent = parent.parent
  if (!parent) throw new Error('Text has no containing view')
  return parent
}

const paused = (feature: string) => `trial.expired.${feature} · trial.expired.paused`

const push = vi.hoisted(() => vi.fn())
const profileState = vi.hoisted(() => ({ trialExpired: true }))

vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(),
  usePathname: () => '/',
  useRouter: () => ({ push }),
}))

vi.mock('@/hooks/use-profile', () => ({
  useTrialExpired: () => profileState.trialExpired,
}))

describe('TrialExpiredModal (mobile)', () => {
  it('offers Subscribe first and Continue free after it', async () => {
    const tree = await renderModal()
    const names = tree!.root
      .findAll((node) => String(node.type) === 'Pressable' && typeof node.props.onPress === 'function')
      .map((node) => node.findAll((child) => String(child.type) === 'Text').map((child) => child.props.children).join(''))
      .filter((name) => name.startsWith('trial.expired.'))
    expect(names).toEqual(['trial.expired.subscribe', 'trial.expired.continueFree'])
  })

  beforeEach(() => {
    vi.restoreAllMocks()
    profileState.trialExpired = true
    useUIStore.setState({ openOverlayIds: [], showCreateModal: false })
    storedFlags({})
    holdAccount('user-1')
  })

  afterEach(async () => {
    await act(() => {
      for (const tree of renderedTrees.splice(0)) tree.unmount()
    })
  })

  it('waits for an open sheet before presenting the trial notice', async () => {
    useUIStore.getState().registerOpenOverlay('existing-sheet')
    const tree = await renderModal()
    expect(renderedText(tree)).not.toContain(paused('astraCeiling'))

    await act(async () => {
      useUIStore.getState().unregisterOpenOverlay('existing-sheet')
      await Promise.resolve()
    })
    expect(renderedText(tree)).toContain(paused('astraCeiling'))
  })

  it('renders only the current paused Pro features', async () => {
    let tree: import('react-test-renderer').ReactTestRenderer | undefined

    await act(async () => {
      tree = create(<TrialExpiredModal />)
      await Promise.resolve()
    })

    const renderedText = tree?.root
      .findAll((node) => String(node.type) === 'Text')
      .map((node) => node.props.children)

    expect(renderedText).toContain(paused('astraCeiling'))
    expect(renderedText).toContain(paused('calendarSync'))
    expect(renderedText).toContain(paused('retrospective'))
    expect(renderedText).toContain(paused('proactiveAstra'))
    expect(renderedText).not.toContain('trial.expired.savings')
    expect(renderedText).not.toContain('trial.expired.subHabits')
    expect(renderedText).not.toContain('trial.expired.goals')
  })

  it('routes to upgrade at once, and the moment leaves', async () => {
    push.mockClear()
    const tree = await renderModal()

    const subscribe = tree?.root.findAll(
      (node) => String(node.type) === 'Pressable' && node.findAll(
        (child) => String(child.type) === 'Text' && child.props.children === 'trial.expired.subscribe',
      ).length > 0,
    )[0]
    if (!subscribe) throw new Error('Subscribe action not found')

    await act(() => (subscribe.props as { onPress: () => void }).onPress())

    expect(push).toHaveBeenCalledWith({
      pathname: '/upgrade',
      params: { from: '/' },
    })
    expect(push).toHaveBeenCalledTimes(1)
    expect(tree.root.findAll((node) => node.type === PromptMoment)).toHaveLength(0)
  })

  it('lists the four paused features, in order, under one named list', async () => {
    const tree = await renderModal()
    const list = tree!.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'trial.expired.heading',
    )
    expect(list).toHaveLength(1)
    expect(list[0]!.findAll((node) => String(node.type) === 'Text').map((node) => node.props.children))
      .toEqual(['astraCeiling', 'calendarSync', 'retrospective', 'proactiveAstra'].map((feature) => paused(feature)))
  })

  it('shows the notice to the next account after the previous one dismissed it', async () => {
    vi.spyOn(AsyncStorage, 'setItem').mockResolvedValue(undefined)
    const tree = await renderModal()
    const continueFree = tree?.root.findAll(
      (node) => String(node.type) === 'Pressable' && node.findAll(
        (child) => String(child.type) === 'Text' && child.props.children === 'trial.expired.continueFree',
      ).length > 0,
    )[0]
    if (!continueFree) throw new Error('Continue Free action not found')
    await act(() => (continueFree.props as { onPress: () => void }).onPress())
    expect(renderedText(tree)).not.toContain(paused('astraCeiling'))

    await act(async () => {
      holdAccount('user-2')
      await Promise.resolve()
    })

    expect(renderedText(tree)).toContain(paused('astraCeiling'))
    expect(ACCOUNT_B_TRIAL_KEY).not.toBe(ACCOUNT_A_TRIAL_KEY)
  })

  it('waits for the next account seen flag before showing the notice', async () => {
    let finishRead!: (value: [string, string | null][]) => void
    vi.spyOn(AsyncStorage, 'multiGet').mockImplementation((keys) => {
      if (keys[0] === ACCOUNT_B_TRIAL_KEY) {
        return new Promise((resolve) => { finishRead = resolve })
      }
      return Promise.resolve(keys.map((key): [string, string | null] => [key, null]))
    })
    const tree = await renderModal()
    expect(renderedText(tree)).toContain(paused('astraCeiling'))

    await act(async () => {
      holdAccount('user-2')
      await Promise.resolve()
    })
    expect(renderedText(tree)).not.toContain(paused('astraCeiling'))

    await act(async () => {
      finishRead([[ACCOUNT_B_TRIAL_KEY, '1'], [LEGACY_TRIAL_KEY, null]])
      await Promise.resolve()
    })
    expect(renderedText(tree)).not.toContain(paused('astraCeiling'))
  })

  it('gives the pre-rename dismissal to the account signed in now and then consumes it', async () => {
    storedFlags({ [LEGACY_TRIAL_KEY]: '1' })
    const setItem = vi.spyOn(AsyncStorage, 'setItem').mockResolvedValue(undefined)
    const removeItem = vi.spyOn(AsyncStorage, 'removeItem').mockResolvedValue(undefined)

    expect(renderedText(await renderModal())).not.toContain(paused('astraCeiling'))
    expect(setItem).toHaveBeenCalledWith(ACCOUNT_A_TRIAL_KEY, '1')
    expect(removeItem).toHaveBeenCalledWith(LEGACY_TRIAL_KEY)
  })

  it.each([
    ['the next account signs in', () => { holdAccount('user-2') }],
    ['a profile refresh ends the expired trial', (tree: import('react-test-renderer').ReactTestRenderer) => {
      profileState.trialExpired = false
      tree.update(<QueryClientProvider client={new QueryClient()}><TrialExpiredModal /></QueryClientProvider>)
    }],
  ])('closes the presented notice at once, with no route, when %s', async (_reason, change) => {
    push.mockClear()
    vi.spyOn(AsyncStorage, 'multiGet').mockImplementation((keys) => keys[0] === ACCOUNT_B_TRIAL_KEY
      ? new Promise(() => {})
      : Promise.resolve(keys.map((key): [string, string | null] => [key, null])))
    const tree = await renderModal()
    const notices = () => tree!.root.findAll((node) => node.type === PromptMoment)
    expect(notices()).toHaveLength(1)

    await act(async () => {
      change(tree!)
      await Promise.resolve()
    })

    expect(notices()).toHaveLength(0)
    expect(push).not.toHaveBeenCalled()
  })
})
