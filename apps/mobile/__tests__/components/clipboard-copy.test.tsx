import { captureError } from '@/lib/sentry'
import React from 'react'
import { AccessibilityInfo } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReferralDrawer } from '@/components/referral/referral-drawer'

const clipboard = vi.hoisted(() => ({ setStringAsync: vi.fn(), getStringAsync: vi.fn() }))
const referral = vi.hoisted(() => ({ url: 'https://app.useorbit.org/r/test-code' }))

vi.mock('expo-clipboard', () => clipboard)
vi.mock('@/lib/sentry', () => ({ captureError: vi.fn() }))
vi.mock('@/hooks/use-referral', () => ({
  useReferral: () => ({ referralUrl: referral.url, stats: null, isLoading: false, isError: false }),
}))
vi.mock('@/components/ui/markdown', () => ({
  Markdown: ({ children }: { children: React.ReactNode }) => React.createElement('Text', null, children),
}))

interface TestNode {
  type: unknown
  props: { accessibilityLabel?: string; children?: unknown; onPress?: () => void; testID?: string; style?: { opacity?: number } }
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}
interface TestTree {
  root: { findAll: (predicate: (node: TestNode) => boolean) => TestNode[] }
  unmount: () => void
}
const TestRenderer: {
  create: (element: React.ReactNode) => TestTree
  act: (callback: () => void | Promise<void>) => void | Promise<void>
} = require('react-test-renderer')

const copyActions = [
  {
    name: 'referral link',
    label: 'referral.drawer.copyLink',
    text: referral.url,
    element: <ReferralDrawer open onClose={vi.fn()} />,
  },
]

let tree: TestTree
async function render(element: React.ReactNode) {
  await TestRenderer.act(() => { tree = TestRenderer.create(element) })
}
function copy(label: string) {
  const button = tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && node.findAll((child) => child.props.children === label).length > 0)[0]
  return button!.props.onPress!()
}
function copiedIcons() {
  return tree.root.findAll((node) => typeof node.type === 'string' && node.props.children === 'referral.drawer.linkCopied')
}

beforeEach(() => {
  vi.useFakeTimers()
  clipboard.setStringAsync.mockReset().mockResolvedValue(true)
  clipboard.getStringAsync.mockReset().mockImplementation(() => Promise.resolve(clipboard.setStringAsync.mock.calls.at(-1)![0]))
  vi.mocked(captureError).mockClear()
  vi.spyOn(AccessibilityInfo, 'announceForAccessibility')
})
afterEach(async () => {
  await TestRenderer.act(() => { tree.unmount() })
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe.each(copyActions)('$name copy', ({ element, label, text }) => {
  it('confirms only after writing the exact text and retains the surface confirmation lifetime', async () => {
    let finishWrite!: (value: boolean) => void
    const write = new Promise<boolean>((resolve) => { finishWrite = resolve })
    clipboard.setStringAsync.mockReturnValueOnce(write)
    await render(element)
    await TestRenderer.act(() => { copy(label) })
    expect(clipboard.setStringAsync).toHaveBeenCalledWith(text)
    expect(copiedIcons()).toHaveLength(0)
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled()
    await TestRenderer.act(async () => { finishWrite(true); await write })
    expect(copiedIcons()).toHaveLength(1)
    if (label === 'referral.drawer.copyLink') {
      expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('referral.drawer.linkCopied')
    }
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(copiedIcons()).toHaveLength(label === 'referral.drawer.copyLink' ? 0 : 1)
  })

  it('does not confirm a rejected clipboard write', async () => {
    const failure = new Error('Clipboard unavailable')
    clipboard.setStringAsync.mockRejectedValueOnce(failure)
    await render(element)
    await TestRenderer.act(() => { copy(label) })
    expect(captureError).toHaveBeenCalledWith(failure)
    expect(copiedIcons()).toHaveLength(0)
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled()
  })
})

it('leaves no referral confirmation timer after the drawer unmounts', async () => {
  await render(<ReferralDrawer open onClose={vi.fn()} />)
  await TestRenderer.act(() => { copy('referral.drawer.copyLink') })
  expect(copiedIcons()).toHaveLength(1)
  await TestRenderer.act(() => { tree.unmount() })
  expect(vi.getTimerCount()).toBe(0)
})

it('does not copy a missing referral link', async () => {
  referral.url = ''
  await render(<ReferralDrawer open onClose={vi.fn()} />)
  await TestRenderer.act(() => { copy('referral.drawer.copyLink') })
  expect(clipboard.setStringAsync).not.toHaveBeenCalled()
  expect(copiedIcons()).toHaveLength(0)
})
