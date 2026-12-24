import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { Pressable, Text } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { buildMcpConfigJson, getMcpEndpointUrl } from '@orbit/shared/utils/advanced-settings'
import { API_BASE } from '@/lib/api-base'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { ProfileMcp } from '@/components/profile/profile-mcp'

const mocks = vi.hoisted(() => ({ clipboard: '' }))

const TestRenderer = require('react-test-renderer')

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn((content: string) => { mocks.clipboard = content }), getStringAsync: vi.fn(() => Promise.resolve(mocks.clipboard)) }))
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }))
vi.mock('@/app/advanced-api-keys', () => ({
  useApiKeyManagement: () => ({
    apiKeysQuery: { isLoading: false, error: null, refetch: vi.fn() },
    apiKeys: [],
    canCreateKey: true,
    createGrantAvailable: true,
    createKeyError: null,
    clearCreateKeyError: vi.fn(),
    revokingKeyId: null,
    setRevokingKeyId: vi.fn(),
    revokeKeyMutation: { mutate: vi.fn(), isPending: false },
    handleCreateKey: vi.fn(),
  }),
}))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/stores/auth-store', () => ({ useAuthStore: () => null }))
vi.mock('@/components/ui/pro-badge', () => ({ ProBadge: () => null }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

type Node = { props: Record<string, any>; findAllByType: (type: unknown) => Node[] }
let tree: ReturnType<typeof TestRenderer.create>
afterEach(() => { TestRenderer.act(() => tree?.unmount()); vi.clearAllMocks() })

function renderMcp() {
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileMcp top={null} />) })
}

function renderKeys(unlocked: boolean, onMcp = vi.fn()) {
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileApiKeys profile={createMockProfile({ hasProAccess: unlocked })} unlocked={unlocked} top={null} onBack={vi.fn()} onMcp={onMcp} />) })
  return onMcp
}

const pressables = () => tree.root.findAllByType(Pressable) as Node[]
const wordsOf = (node: Node) => node.findAllByType(Text).map((text) => text.props.children).join('')

function way(label: string) {
  const match = pressables().find((node) => node.props.accessibilityLabel === label || wordsOf(node) === label)
  expect(match, `Missing way: ${label}`).toBeDefined()
  return match!
}

function textValues(): string[] {
  return tree.root.findAllByType(Text).map((node: Node) => node.props.children)
}

const endpoint = getMcpEndpointUrl(API_BASE)

it('opens on the Web way and switches to the code client with its JSON, and back', async () => {
  renderMcp()
  for (const step of ['webStep1', 'webStep2', 'webStep3', 'webStep4', 'webNoApiKey']) expect(textValues()).toContain(`orbitMcp.${step}`)
  expect(textValues()).toContain(endpoint)
  expect(way('orbitMcp.claudeWeb').props.accessibilityState.checked).toBe(true)
  TestRenderer.act(() => way('orbitMcp.claudeCode').props.onPress())
  const configuration = buildMcpConfigJson(endpoint)
  expect(textValues()).toContain('orbitMcp.configInstructions')
  expect(textValues()).toContain('orbitMcp.replaceKey')
  expect(textValues()).toContain(configuration)
  expect(textValues()).not.toContain('orbitMcp.webStep1')
  await TestRenderer.act(async () => { await way('orbitMcp.copyConfig').props.onPress() })
  expect(Clipboard.setStringAsync).toHaveBeenCalledExactlyOnceWith(configuration)
  expect(JSON.parse(mocks.clipboard)).toEqual({ mcpServers: { orbit: { type: 'http', url: endpoint, headers: { Authorization: 'Bearer YOUR_API_KEY' } } } })
  expect(textValues()).toContain('orbitMcp.copied')
  TestRenderer.act(() => way('orbitMcp.claudeWeb').props.onPress())
  expect(textValues()).toContain(endpoint)
  expect(textValues()).not.toContain('orbitMcp.replaceKey')
  expect(textValues()).not.toContain('orbitMcp.copied')
  TestRenderer.act(() => way('orbitMcp.claudeCode').props.onPress())
  expect(textValues()).not.toContain('orbitMcp.copied')
})

it('shows a recoverable clipboard failure and permits a retry', async () => {
  vi.mocked(Clipboard.setStringAsync).mockImplementationOnce(() => { throw new Error('clipboard unavailable') })
  renderMcp()
  TestRenderer.act(() => way('orbitMcp.claudeCode').props.onPress())
  await TestRenderer.act(async () => { await way('orbitMcp.copyConfig').props.onPress() })
  expect(textValues()).toContain('orbitMcp.configCopyError')
  expect(textValues()).not.toContain('orbitMcp.copied')
  await TestRenderer.act(async () => { await way('orbitMcp.copyConfig').props.onPress() })
  expect(textValues()).toContain('orbitMcp.copied')
  expect(textValues()).not.toContain('orbitMcp.configCopyError')
})

it('keeps the connection steps behind the unlocked key page', () => {
  const locked = renderKeys(false)
  expect(textValues()).not.toContain('profile.apiKeys.mcpTitle')
  expect(pressables().some((node) => node.props.accessibilityLabel === 'orbitMcp.claudeCode')).toBe(false)
  TestRenderer.act(() => tree.unmount())
  const onMcp = renderKeys(true)
  TestRenderer.act(() => way('profile.apiKeys.mcpTitle').props.onPress())
  expect(onMcp).toHaveBeenCalledTimes(1)
  expect(locked).not.toHaveBeenCalled()
})

it('allows no second copy until the native write is confirmed', async () => {
  let confirmCopy!: (content: string) => void
  vi.mocked(Clipboard.getStringAsync).mockImplementationOnce(() => new Promise((resolve) => { confirmCopy = resolve }))
  renderMcp()
  TestRenderer.act(() => way('orbitMcp.claudeCode').props.onPress())
  await TestRenderer.act(async () => { way('orbitMcp.copyConfig').props.onPress(); await Promise.resolve() })
  expect(way('orbitMcp.copyConfig').props.accessibilityState.busy).toBe(true)
  expect(way('orbitMcp.copyConfig').props.onPress).toBeUndefined()
  await TestRenderer.act(async () => { confirmCopy(mocks.clipboard); await Promise.resolve() })
  expect(way('orbitMcp.copyConfig').props.accessibilityState.busy).toBe(false)
})

it('reports an unsuccessful native write instead of showing a false confirmation', async () => {
  vi.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('previous clipboard content')
  renderMcp()
  TestRenderer.act(() => way('orbitMcp.claudeCode').props.onPress())
  await TestRenderer.act(async () => { await way('orbitMcp.copyConfig').props.onPress() })
  expect(textValues()).toContain('orbitMcp.configCopyError')
  expect(textValues()).not.toContain('orbitMcp.copied')
})

it.each(['code', 'web'])('waits for the native %s write and allows retry after rejection', async (client) => {
  renderMcp()
  if (client === 'code') TestRenderer.act(() => way('orbitMcp.claudeCode').props.onPress())
  const label = client === 'code' ? 'orbitMcp.copyConfig' : 'orbitMcp.copy'
  const error = client === 'code' ? 'orbitMcp.configCopyError' : 'orbitMcp.copyError'
  const expected = client === 'code' ? buildMcpConfigJson(endpoint) : endpoint
  vi.mocked(Clipboard.getStringAsync).mockClear()
  vi.mocked(Clipboard.setStringAsync).mockRejectedValueOnce(new Error('Clipboard unavailable'))
  await TestRenderer.act(async () => { way(label).props.onPress(); await Promise.resolve() })
  expect(textValues()).toContain(error)
  expect(textValues()).not.toContain('orbitMcp.copied')
  expect(Clipboard.getStringAsync).not.toHaveBeenCalled()
  let finishWrite!: (written: boolean) => void
  const write = new Promise<boolean>((resolve) => { finishWrite = resolve })
  vi.mocked(Clipboard.setStringAsync).mockReturnValueOnce(write)
  await TestRenderer.act(async () => { way(label).props.onPress(); await Promise.resolve() })
  expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith(expected)
  expect(way(label).props.accessibilityState.busy).toBe(true)
  expect(Clipboard.getStringAsync).not.toHaveBeenCalled()
  expect(textValues()).not.toContain('orbitMcp.copied')
  await TestRenderer.act(async () => { mocks.clipboard = expected; finishWrite(true); await write })
  expect(textValues()).toContain('orbitMcp.copied')
  expect(textValues()).not.toContain(error)
  expect(Clipboard.getStringAsync).toHaveBeenCalledTimes(1)
})
