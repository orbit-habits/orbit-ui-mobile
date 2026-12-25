import React from 'react'
import { Text } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { API } from '@orbit/shared/api'
import { createNotionAuthorization, createNotionConnection } from '@orbit/shared/__tests__/notion-fixtures'
import { AstraConnections } from '@/components/profile/astra-connections'
import { NotionConnectionSheet } from '@/components/profile/notion-connection-sheet'
import { useNotionConnectionController } from '@/components/profile/astra-settings-controller'
import { PillButton } from '@/components/ui/pill-button'
import { getAccountGeneration } from '@/lib/session-epoch'

const TestRenderer = require('react-test-renderer')
const mocks = vi.hoisted(() => ({ enabled: true, online: true, push: vi.fn(), api: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: mocks.push }), useLocalSearchParams: () => ({}) }))
vi.mock('react-i18next', async (original) => ({ ...await original<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string, values?: Record<string, string>) => {
  let value: unknown = en
  for (const segment of key.split('.')) value = (value as Record<string, unknown>)[segment]
  return String(value).replace(/\{(\w+)\}/g, (token, name: string) => values?.[name] ?? token)
}, i18n: { language: 'en' } }) }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { features: { notion_integration: { enabled: mocks.enabled } } } }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/lib/api-client', () => ({ apiClient: mocks.api }))

let tree: ReturnType<typeof TestRenderer.create>
const clients: QueryClient[] = []
function mount(pro = true, child?: React.ReactNode) {
  requests = 0
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); clients.push(client)
  TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={client}>{child ?? <AstraConnections hasProAccess={pro} />}</QueryClientProvider>) })
}
let requests = 0
const element = (pro: boolean) => <QueryClientProvider client={clients.at(-1)!}><AstraConnections hasProAccess={pro} request={requests} /></QueryClientProvider>
function requestNotion(pro = true) { requests += 1; TestRenderer.act(() => { tree.update(element(pro)) }) }
function action(label: string) { return tree.root.findAllByType(PillButton).find((node: { props: { children: string } }) => node.props.children === label)! }
function text() { return tree.root.findAllByType(Text).map((node: { props: { children: React.ReactNode } }) => node.props.children).flat().join(' ') }
async function settle() { await TestRenderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) }) }
const reading = () => clients.at(-1)!.isFetching()
const writing = () => clients.at(-1)!.isMutating()
async function settleUntilIdle(pending: () => number) {
  await settle()
  await vi.waitFor(() => expect(pending()).toBe(0), { timeout: 5000 })
  await settle()
}
async function openNotion() { await settleUntilIdle(reading); requestNotion(); await settleUntilIdle(reading) }
beforeEach(() => {
  mocks.enabled = true; mocks.online = true; vi.clearAllMocks()
  mocks.api.mockImplementation((path: string, options?: { method?: string }) => {
    if (path === API.connections.notionAuthorize) return Promise.resolve(createNotionAuthorization())
    if (options?.method === 'DELETE') return Promise.resolve(undefined)
    return Promise.resolve(createNotionConnection())
  })
})
afterEach(() => { TestRenderer.act(() => tree?.unmount()); clients.splice(0).forEach((client) => client.clear()) })
it('opens no Notion sheet and reads nothing when the feature is off', async () => {
  mocks.enabled = false; mount(); requestNotion(); await settle()
  expect(tree.root.findAllByType(NotionConnectionSheet)).toHaveLength(0)
  expect(mocks.api).not.toHaveBeenCalledWith(API.connections.notion, expect.anything(), expect.anything())
})
it('says the state of the connection on the page', async () => {
  mount(); await settleUntilIdle(reading)
  expect(text()).toContain(en.profile.connections.notConnected)
})
it('uses the Pro lock without reading Notion for free accounts', () => {
  mount(false); requestNotion(false)
  expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/upgrade' }))
  expect(tree.root.findAllByType(NotionConnectionSheet)).toHaveLength(0)
  expect(mocks.api).not.toHaveBeenCalledWith(API.connections.notion, expect.anything(), expect.anything())
})
it('holds the sheet details with a skeleton while the connection loads', async () => {
  mocks.api.mockImplementation(() => new Promise(() => {}))
  mount(); await settle(); requestNotion(); await settle()
  const details = tree.root.findAll((node: { type: unknown; props: { testID?: string } }) => typeof node.type === 'string' && node.props.testID === 'notion-details-skeleton')
  expect(details).toHaveLength(1)
  expect(details[0]!.props).toMatchObject({ accessible: true, accessibilityRole: 'progressbar', accessibilityLabel: en.common.loading, accessibilityState: { busy: true } })
  expect(details[0]!.findAll((node: { type: unknown; props: { testID?: string } }) => typeof node.type === 'string' && node.props.testID === 'skeleton-unit-fill')).toHaveLength(2)
  expect(text()).not.toContain(en.common.loading)
})
it('keeps Connect busy on its skeleton face while requesting authorization', async () => {
  mocks.api.mockImplementation((path: string) => path === API.connections.notionAuthorize ? new Promise(() => {}) : Promise.resolve(createNotionConnection()))
  mount(); await openNotion()
  expect(text()).toContain(en.profile.connections.description)
  TestRenderer.act(() => action(en.profile.connections.connect).props.onPress()); await settle()
  expect(action(en.profile.connections.connect).props.loading).toBe(true)
  expect(mocks.api).toHaveBeenCalledWith(API.connections.notionAuthorize, expect.objectContaining({ method: 'POST', body: JSON.stringify({ redirectUri: 'https://app.useorbit.org/auth-callback/notion' }) }), expect.anything())
})
it.each(['connect', 'choosePages', 'reconnect'] as const)('closes the Notion page and opens the %s URL once authorization is given', async (mode) => {
  mocks.api.mockImplementation((path: string) => Promise.resolve(path === API.connections.notionAuthorize ? createNotionAuthorization() : createNotionConnection({ connected: mode === 'choosePages', status: mode === 'reconnect' ? 'ReconnectRequired' : 'Connected' })))
  const opened = vi.fn(); const closed = vi.fn()
  function Harness() {
    const controller = useNotionConnectionController(true)
    return <NotionConnectionSheet callbackFailed={false} controller={controller} onClose={closed}
      onAuthorize={(ready) => controller.authorize.mutate(getAccountGeneration(), { onSuccess: (response) => ready(response.authorizeUrl) })} onOpenUrl={opened} />
  }
  mount(true, <Harness />); await settleUntilIdle(reading)
  TestRenderer.act(() => action(en.profile.connections[mode]).props.onPress()); await settleUntilIdle(writing)
  expect(closed).toHaveBeenCalledOnce()
  expect(opened).toHaveBeenCalledExactlyOnceWith(createNotionAuthorization().authorizeUrl)
})
it('names the Notion page with its question, never the bare product noun', async () => {
  mount(); await openNotion()
  const names = tree.root.findAll((node: { props: Record<string, unknown> }) => typeof node.props.label === 'string' && typeof node.props.onDismiss === 'function').map((node: { props: { label: string } }) => node.props.label)
  expect(names).toContain(en.profile.connections.notionQuestion)
  expect(names).not.toContain(en.profile.connections.notion)
})
it.each([
  ['the feature flag turns off', (): void => { mocks.enabled = false }, true],
  ['Pro access ends', (): void => undefined, false],
] as const)('closes the presented Notion page when %s', async (_reason, change, pro) => {
  mount(); await openNotion()
  expect(tree.root.findAllByType(NotionConnectionSheet)).toHaveLength(1)
  change()
  TestRenderer.act(() => { tree.update(element(pro)) })
  await settle()
  expect(tree.root.findAllByType(NotionConnectionSheet)).toHaveLength(0)
})
it('shows the workspace and last sync, then deletes only after confirmation', async () => {
  let disconnected = false
  let finishDisconnect!: () => void
  const pendingDelete = new Promise<void>((resolve) => { finishDisconnect = resolve })
  mocks.api.mockImplementation(async (_path: string, options?: { method?: string }) => {
    await Promise.resolve()
    if (options?.method === 'DELETE') { await pendingDelete; disconnected = true; return undefined }
    return disconnected ? createNotionConnection() : createNotionConnection({ connected: true, workspaceName: 'Shared tasks', lastPollAtUtc: '2026-10-17T12:00:00Z' })
  })
  mount(); await openNotion()
  expect(text()).toContain('Shared tasks'); expect(text()).toContain('Last sync:')
  expect(text(), 'the connected page answers its question too').toContain(en.profile.connections.description)
  expect(action(en.profile.connections.choosePages).props.disabled).toBe(false)
  TestRenderer.act(() => action(en.profile.connections.disconnect).props.onPress())
  expect(text()).toContain(en.profile.connections.disconnectBody)
  expect(disconnected).toBe(false)
  expect(mocks.api.mock.calls.filter((call: unknown[]) => (call[1] as { method?: string } | undefined)?.method === 'DELETE')).toHaveLength(0)
  TestRenderer.act(() => action(en.profile.connections.disconnect).props.onPress()); await settle()
  expect(mocks.api.mock.calls.filter((call: unknown[]) => (call[1] as { method?: string } | undefined)?.method === 'DELETE')).toHaveLength(1)
  expect(action(en.profile.connections.disconnect).props.loading).toBe(true)
  expect(action(en.profile.connections.choosePages).props.disabled).toBe(true)
  await TestRenderer.act(async () => { finishDisconnect(); await pendingDelete }); await settle()
  expect(action(en.profile.connections.connect).props.disabled).toBe(false)
  expect(action(en.profile.connections.disconnect)).toBeUndefined()
})
it('offers Reconnect for expired authorization', async () => {
  mocks.api.mockResolvedValue(createNotionConnection({ status: 'ReconnectRequired', workspaceName: 'Shared tasks' }))
  mount(); await openNotion()
  expect(action(en.profile.connections.reconnect).props.disabled).toBe(false)
})
it('disables offline actions and exposes the reason', async () => {
  mocks.online = false; mount(); await openNotion()
  expect(action(en.profile.connections.connect).props.disabled).toBe(true)
  expect(text()).toContain(en.profile.connections.offline)
  expect(mocks.api).not.toHaveBeenCalledWith(API.connections.notion, expect.anything(), expect.anything())
})
it('shows an authorization failure and allows another attempt', async () => {
  mocks.api.mockImplementation(async (path: string) => { await Promise.resolve(); if (path === API.connections.notionAuthorize) throw new Error('Unavailable'); return createNotionConnection() })
  mount(); await openNotion()
  TestRenderer.act(() => action(en.profile.connections.connect).props.onPress()); await settle()
  expect(text()).toContain(en.profile.connections.error)
  expect(action(en.profile.connections.connect).props.disabled).toBe(false)
})
it('draws a skeleton and no spinner while the Notion connection loads', () => {
  mocks.api.mockReturnValue(new Promise(() => {}))
  function Harness() {
    const controller = useNotionConnectionController(true)
    return <NotionConnectionSheet callbackFailed={false} controller={controller} onClose={vi.fn()} onAuthorize={vi.fn()} onOpenUrl={vi.fn()} />
  }
  mount(true, <Harness />)
  const hosts = tree.root.findAll((node: { type: unknown }) => typeof node.type === 'string')
  expect(hosts.some((node: { props: { accessibilityRole?: string; accessibilityLabel?: string } }) => node.props.accessibilityRole === 'progressbar' && node.props.accessibilityLabel === en.common.loading)).toBe(true)
  expect(hosts.some((node: { type: unknown }) => node.type === 'ActivityIndicator')).toBe(false)
})
