import { measureClampedPersonalText } from '@/__tests__/support/personal-text'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createTranslator } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { API } from '@orbit/shared/api'
import { createNotionAuthorization, createNotionConnection } from '@orbit/shared/__tests__/notion-fixtures'
import { useAuthStore } from '@/stores/auth-store'
import { AstraConnections } from '@/components/profile/astra-connections'
import { NotionConnectionSheet } from '@/components/profile/notion-connection-sheet'
import { useNotionConnectionController } from '@/components/profile/astra-settings-controller'

const mocks = vi.hoisted(() => ({ enabled: true, online: true, locale: 'en', push: vi.fn(), authorize: vi.fn(), disconnect: vi.fn(), fetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }), useSearchParams: () => new URLSearchParams() }))
vi.mock('next-intl', async (original) => ({ ...await original<typeof import('next-intl')>(), useLocale: () => mocks.locale,
  useTranslations: () => createTranslator({ locale: mocks.locale, messages: mocks.locale === 'en' ? en : ptBR }) }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { features: { notion_integration: { enabled: mocks.enabled } } } }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/lib/actions/profile', () => ({ authorizeNotion: mocks.authorize, disconnectNotion: mocks.disconnect }))
vi.mock('@/lib/throttle-fetch', () => ({ fetchWithThrottle: mocks.fetch }))

beforeEach(() => {
  mocks.enabled = true; mocks.online = true; mocks.locale = 'en'
  vi.clearAllMocks()
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Account', email: 'account@example.com' })
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => createNotionConnection() })
  mocks.authorize.mockResolvedValue(createNotionAuthorization())
  mocks.disconnect.mockResolvedValue(undefined)
})
afterEach(cleanup)
let mountedClient: QueryClient
let asked = 0
let view: ReturnType<typeof render>
function tree(pro: boolean) {
  return <QueryClientProvider client={mountedClient}><AstraConnections hasProAccess={pro} request={asked} /></QueryClientProvider>
}
function mount(pro = true) {
  mountedClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  asked = 0
  view = render(tree(pro))
  return view
}
function pressNotionWord(pro = true) {
  asked += 1
  view.rerender(tree(pro))
}
async function openNotion() {
  pressNotionWord()
  await screen.findByRole('dialog', { name: en.profile.connections.notionQuestion })
  await waitFor(() => expect(screen.queryByRole('status', { name: en.common.loading })).toBeNull())
}
beforeEach(() => measureClampedPersonalText())

it('opens no Notion sheet and loads nothing when the feature is off', () => {
  mocks.enabled = false; mount()
  pressNotionWord()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(mocks.fetch).not.toHaveBeenCalled()
})
it.each([[createNotionConnection({ connected: true }), en.profile.connections.connected], [createNotionConnection(), en.profile.connections.notConnected], [createNotionConnection({ status: 'ReconnectRequired' }), en.profile.connections.renew]])('says the state of the connection on the page, and its row opens the sheet', async (connection, words) => {
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => connection })
  mount()
  expect(await screen.findByText(words)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: new RegExp(en.profile.connections.notion) }))
  expect(await screen.findByRole('dialog', { name: en.profile.connections.notionQuestion })).toBeInTheDocument()
})

it('locks Notion for a free account without loading its connection', () => {
  mount(false)
  pressNotionWord(false)
  expect(mocks.push).toHaveBeenCalledWith('/upgrade?from=%2Fprofile%2Fai')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(mocks.fetch).not.toHaveBeenCalled()
})
it('holds the sheet details with skeletons while the connection loads', async () => {
  mocks.fetch.mockReturnValue(new Promise(() => {}))
  mount()
  pressNotionWord()
  const details = await screen.findByRole('status', { name: en.common.loading })
  expect(details).toHaveAttribute('aria-busy', 'true')
  expect(details.querySelectorAll('.k-load-part')).toHaveLength(2)
  expect(screen.queryByText(en.common.loading)).toBeNull()
  expect(document.querySelector('.animate-spin, .search-dot')).toBeNull()
})
it('retains Connect and shows its skeleton face while requesting authorization', async () => {
  mocks.authorize.mockReturnValue(new Promise(() => {}))
  mount(); await openNotion()
  expect(screen.getByText(en.profile.connections.description)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: en.profile.connections.connect }))
  await waitFor(() => expect(screen.getByRole('button', { name: en.profile.connections.connect })).toHaveAttribute('aria-busy', 'true'))
  expect(screen.getByRole('button', { name: en.profile.connections.connect }).querySelector('[data-slot="skeleton-face"]')).not.toBeNull()
  expect(mocks.authorize).toHaveBeenCalledExactlyOnceWith({ redirectUri: `${window.location.origin}/auth-callback/notion` }, 'account-a')
  expect(mocks.fetch).toHaveBeenCalledWith(API.connections.notion)
})
it.each(['connect', 'choosePages', 'reconnect'] as const)('closes the sheet and then opens the %s URL once', async (mode) => {
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => createNotionConnection({ connected: mode === 'choosePages', status: mode === 'reconnect' ? 'ReconnectRequired' : 'Idle' }) })
  const opened = vi.fn()
  const closed = vi.fn()
  function Harness() {
    const controller = useNotionConnectionController(true)
    return <NotionConnectionSheet callbackFailed={false} controller={controller} onClose={closed}
      onAuthorize={(ready) => controller.authorize.mutate(undefined, { onSuccess: (response) => ready(response.authorizeUrl) })} onOpenUrl={opened} />
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>)
  await waitFor(() => expect(screen.getByRole('button', { name: en.profile.connections[mode] })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: en.profile.connections[mode] }))
  await waitFor(() => expect(opened).toHaveBeenCalledExactlyOnceWith(createNotionAuthorization().authorizeUrl))
  expect(closed).toHaveBeenCalledOnce()
  expect(closed.mock.invocationCallOrder[0]!).toBeLessThan(opened.mock.invocationCallOrder[0]!)
})
it('names the Notion sheet with its question, never the bare product noun', async () => {
  mount(); await openNotion()
  expect(screen.getByRole('dialog', { name: en.profile.connections.notionQuestion })).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: en.profile.connections.notion })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 1, name: en.profile.connections.notion })).not.toBeInTheDocument()
})
it.each([
  ['the feature flag turns off', (): void => { mocks.enabled = false }, true],
  ['Pro access ends', (): void => undefined, false],
] as const)('closes the open Notion sheet when %s', async (_reason, change, pro) => {
  mount(); await openNotion()
  expect(screen.getByRole('dialog', { name: en.profile.connections.notionQuestion })).toBeInTheDocument()
  change()
  view.rerender(tree(pro))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: en.profile.connections.notionQuestion })).not.toBeInTheDocument())
})
it('shows workspace, sync time and page picker, then confirms one disconnect', async () => {
  let finishDisconnect!: () => void
  mocks.disconnect.mockReturnValue(new Promise<void>((resolve) => { finishDisconnect = resolve }))
  mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => createNotionConnection({ connected: true, workspaceName: 'Shared tasks', lastPollAtUtc: '2026-10-17T12:00:00Z' }) })
  mount()
  pressNotionWord()
  expect(await screen.findByRole('button', { name: 'Shared tasks' })).toBeInTheDocument()
  expect(document.body).toHaveTextContent('Shared tasks')
  fireEvent.click(screen.getByRole('button', { name: 'Shared tasks' }))
  expect(screen.getByRole('button', { name: 'Shared tasks' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText(/Last sync:/)).toBeInTheDocument()
  expect(screen.getByText(en.profile.connections.description), 'the connected sheet answers its question too').toBeInTheDocument()
  expect(screen.getByRole('button', { name: en.profile.connections.choosePages })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: en.profile.connections.disconnect }))
  const confirmation = screen.getByRole('dialog', { name: en.profile.connections.disconnectTitle })
  expect(within(confirmation).getByText(en.profile.connections.disconnectBody)).toBeInTheDocument()
  expect(mocks.disconnect).not.toHaveBeenCalled()
  fireEvent.click(within(confirmation).getByRole('button', { name: en.profile.connections.disconnect }))
  await waitFor(() => expect(mocks.disconnect).toHaveBeenCalledExactlyOnceWith('account-a'))
  expect(screen.getByRole('button', { name: en.profile.connections.disconnect })).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('button', { name: en.profile.connections.choosePages })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: en.common.back }))
  expect(screen.queryByRole('dialog', { name: en.profile.connections.notionQuestion })).not.toBeInTheDocument()
  pressNotionWord()
  expect(screen.getByRole('button', { name: en.profile.connections.choosePages })).toBeDisabled()
  expect(screen.getByRole('button', { name: en.profile.connections.disconnect })).toBeDisabled()
  expect(screen.getByRole('button', { name: en.profile.connections.disconnect })).toHaveAttribute('aria-busy', 'true')
  expect(mocks.disconnect).toHaveBeenCalledOnce()
  expect(mocks.authorize).not.toHaveBeenCalled()
  await act(async () => finishDisconnect())
  await screen.findByRole('button', { name: en.profile.connections.connect })
  expect(screen.getByRole('button', { name: en.profile.connections.connect })).toBeEnabled()
  expect(screen.queryByRole('button', { name: en.profile.connections.disconnect })).not.toBeInTheDocument()
})
it('shows Reconnect for an expired connection', async () => {
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => createNotionConnection({ status: 'ReconnectRequired', workspaceName: 'Shared tasks' }) })
  mount(); pressNotionWord()
  await within(await screen.findByRole('dialog')).findByText(en.profile.connections.renew)
  expect(screen.getByRole('button', { name: en.profile.connections.reconnect })).toBeEnabled()
})
it('disables offline actions with a reason and keeps failures visible', async () => {
  mocks.online = false; mount()
  pressNotionWord()
  expect(screen.getByRole('button', { name: en.profile.connections.connect })).toBeDisabled()
  expect(screen.getByText(en.profile.connections.offline)).toBeInTheDocument()
  cleanup(); mocks.online = true; mocks.authorize.mockRejectedValue(new Error('Unavailable'))
  mount(); await openNotion()
  fireEvent.click(screen.getByRole('button', { name: en.profile.connections.connect }))
  await screen.findByText(en.profile.connections.error)
  expect(screen.getByRole('button', { name: en.profile.connections.connect })).toBeEnabled()
})
it('keeps an unavailable connection retryable', async () => {
  mocks.fetch.mockResolvedValue({ ok: false, status: 403 })
  mount(); pressNotionWord()
  expect(await screen.findByRole('button', { name: en.common.retry })).toBeEnabled()
  await waitFor(() => expect(screen.getAllByText(en.profile.connections.error).length).toBeGreaterThan(0))
  expect(screen.queryByRole('button', { name: en.profile.connections.connect })).not.toBeInTheDocument()
})
it('draws a skeleton and no spinner while the Notion connection loads', () => {
  mocks.fetch.mockReturnValue(new Promise(() => {}))
  function Harness() {
    const controller = useNotionConnectionController(true)
    return <NotionConnectionSheet callbackFailed={false} controller={controller} onClose={vi.fn()} onAuthorize={vi.fn()} onOpenUrl={vi.fn()} />
  }
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Harness /></QueryClientProvider>)
  const details = screen.getByRole('status', { name: en.common.loading })
  expect(details).toHaveAttribute('aria-busy', 'true')
  expect(details.querySelectorAll('.k-load-part')).toHaveLength(2)
  expect(document.querySelector('.animate-spin')).toBeNull()
  expect(screen.queryByText(en.common.loading)).not.toBeInTheDocument()
})
