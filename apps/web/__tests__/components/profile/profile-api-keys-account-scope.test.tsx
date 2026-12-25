import { openApiKeyCreation, walkApiKeyCreation } from '@/__tests__/support/api-key-creation'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTranslator } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { bindStepUpStateToAccount, retainApiKeyExpiryDraft, clearApiKeyCreationGrant, hasApiKeyCreationGrant, markStepUpVerified, readStepUpTiming } from '@/lib/step-up-storage'
import { confirmApiKeyCreationChallenge, requestApiKeyCreationChallenge } from '@/lib/actions/api-keys'
import { resetAuthStore, retireHeldAccount } from '@/__tests__/support/account-change'
import type { ApiKey } from '@orbit/shared/types'
import type { Profile } from '@orbit/shared/types/profile'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

const management = vi.hoisted(() => ({ locale: 'en' as 'en' | 'pt-BR', handleCreateKey: vi.fn(), push: vi.fn(), replace: vi.fn(), canCreate: true, grantAvailable: true, error: null as string | null, apiKeys: [] as ApiKey[], loading: false, loadError: null as Error | null, retry: vi.fn() }))

vi.mock('next/navigation', () => ({ useRouter: () => management, useSearchParams: () => new URLSearchParams('operation=keys') }))
vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  const portugueseMessages = (await import('@orbit/shared/i18n/pt-BR.json')).default
  return {
    ...actual,
    useLocale: () => management.locale,
    useTranslations: (namespace?: 'stepUp') => actual.createTranslator({ locale: management.locale, messages: management.locale === 'en' ? messages : portugueseMessages, namespace }),
  }
})
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/lib/actions/api-keys', () => ({ requestApiKeyCreationChallenge: vi.fn(), confirmApiKeyCreationChallenge: vi.fn() }))
vi.mock('@/hooks/use-api-key-management', () => ({
  useApiKeyManagement: () => ({
    apiKeysQuery: { isLoading: management.loading, error: management.loadError, refetch: management.retry },
    apiKeys: management.apiKeys,
    canCreateKey: management.canCreate,
    createGrantAvailable: management.grantAvailable,
    createKeyError: management.error,
    clearCreateKeyError: vi.fn(),
    revokingKeyId: null,
    setRevokingKeyId: vi.fn(),
    revokeKeyMutation: { mutate: vi.fn(), isPending: false },
    handleCreateKey: management.handleCreateKey,
  }),
}))

vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined }) }))
vi.mock('@/components/shell/flow-shell', () => ({ FlowShell: ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => <div>{children}{action}</div> }))

import { StepUpScreen } from '@/app/step-up/step-up-screen'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { useAuthStore } from '@/stores/auth-store'

const ACCOUNT_A_KEY = 'orbit_sk_account_a_2f8c41'

let queryClient: QueryClient

function proProfile(): Profile {
  return { hasProAccess: true } as Profile
}

it.each([
  ['en', en, ['No keys|yet', '1 active|key', '3 active|keys']],
  ['pt-BR', ptBR, ['Nenhuma chave|ativa', '1 chave|ativa', '3 chaves|ativas']],
] as const)('formats active key counts in %s', (locale, messages, expected) => {
  const t = createTranslator({ locale, messages })
  expect(t('profile.keys.title', { count: 0 })).toBe(expected[0])
  expect(t('profile.keys.title', { count: 1 })).toBe(expected[1])
  expect(t('profile.keys.title', { count: 3 })).toBe(expected[2])
})

function respondWithAccount(userId: string) {
  vi.mocked(globalThis.fetch).mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ expiresAt: Date.now() + 3600000, userId, refreshFailed: false }),
  } as unknown as Response)
}

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn())
  await resetAuthStore()
  localStorage.clear()
  vi.mocked(requestApiKeyCreationChallenge).mockReset()
  management.canCreate = true
  management.grantAvailable = true
  management.error = null
  management.apiKeys = []
  management.loading = false
  management.loadError = null
  management.retry.mockReset()
  management.handleCreateKey.mockReset()
  management.locale = 'en'
  management.push.mockReset()
  management.replace.mockReset()
  vi.mocked(confirmApiKeyCreationChallenge).mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  management.handleCreateKey.mockResolvedValue({ id: 'key-1', name: 'Orbit key', key: ACCOUNT_A_KEY })
})

afterEach(async () => {
  cleanup()
  queryClient.clear()
  await resetAuthStore()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})


const noop = () => {}

function renderKeys(unlocked = true, props: Partial<Parameters<typeof ProfileApiKeys>[0]> = {}) {
  return render(
    <QueryClientProvider client={queryClient}>
      <ProfileApiKeys profile={proProfile()} unlocked={unlocked} top={null} onBack={noop} onMcp={noop} {...props} />
    </QueryClientProvider>,
  )
}

function renderUnlockedKeys() {
  useAuthStore.getState().setAuth({ userId: 'user-1', name: 'Ada', email: 'ada@example.com' })
  return renderKeys()
}

function lockedTitle(count: number) {
  return createTranslator({ locale: 'en', messages: en })('profile.keys.title', { count })
}

it.each([0, 1, 3])('names the locked keys page with the count of active keys (%i)', (count) => {
  renderKeys(false, { profile: { ...proProfile(), activeApiKeyCount: count } })
  expect(screen.getByRole('dialog', { name: lockedTitle(count) })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: en.profile.apiKeys.stepUpAction })).toBeInTheDocument()
})

it('opens the MCP page from its row', () => {
  const onMcp = vi.fn()
  renderKeys(true, { onMcp })
  fireEvent.click(screen.getByRole('button', { name: en.profile.apiKeys.mcpTitle }))
  expect(onMcp).toHaveBeenCalledOnce()
})

async function revealAccountAKey() {
  renderUnlockedKeys()
  openApiKeyCreation(en.profile.apiKeys.create)
  await walkApiKeyCreation(en)
  expect(screen.getByText(ACCOUNT_A_KEY)).toBeInTheDocument()
}

it.each([
  ['simple', false, undefined],
  ['scoped', true, ['readHabits']],
] as const)('creates a %s key to the end of the flow, with no expiry by default', async (_mode, scoped, scopes) => {
  renderUnlockedKeys()
  openApiKeyCreation(scoped ? en.profile.apiKeys.createScoped : en.profile.apiKeys.create)
  await walkApiKeyCreation(en, { scopes })
  expect(management.handleCreateKey).toHaveBeenCalledExactlyOnceWith(
    { name: 'Personal key', ...(scopes ? { scopes: ['read_habits'] } : {}), isReadOnly: false, expiresAtUtc: null },
    expect.any(Function),
  )
  expect(screen.getByText(ACCOUNT_A_KEY)).toBeInTheDocument()
})

it('takes the revealed API key off the screen when another account replaces the tab', async () => {
  await revealAccountAKey()

  respondWithAccount('user-2')
  await act(async () => { await useAuthStore.getState().checkSession() })

  expect(screen.queryByText(ACCOUNT_A_KEY)).not.toBeInTheDocument()
})

it('keeps the revealed API key when the same account recovers from a rejected refresh', async () => {
  await revealAccountAKey()

  vi.mocked(globalThis.fetch).mockResolvedValue({
    ok: false, status: 401, json: () => Promise.resolve({ refreshFailed: true }),
  } as unknown as Response)
  await act(async () => { await useAuthStore.getState().confirmSessionRefreshFailure() })
  respondWithAccount('user-1')
  await act(async () => { await useAuthStore.getState().recoverSessionRefreshFailure() })

  expect(screen.getByText(ACCOUNT_A_KEY)).toBeInTheDocument()
})

it('does not reveal an old key when creation resolves after replacement', async () => {
  let releaseCreate!: (value: object) => void
  management.handleCreateKey.mockImplementationOnce(() => new Promise((resolve) => {
    releaseCreate = resolve
  }))
  renderUnlockedKeys()
  openApiKeyCreation(en.profile.apiKeys.create)
  await walkApiKeyCreation(en)

  respondWithAccount('user-2')
  await act(async () => { await useAuthStore.getState().checkSession() })
  await act(async () => {
    releaseCreate({ id: 'key-1', name: 'Orbit key', key: ACCOUNT_A_KEY })
    await Promise.resolve()
  })

  expect(screen.queryByText(ACCOUNT_A_KEY)).not.toBeInTheDocument()
})

it('does not route the next account after an old key challenge resolves', async () => {
  let releaseChallenge!: () => void
  vi.mocked(requestApiKeyCreationChallenge).mockImplementationOnce(() =>
    new Promise((resolve) => { releaseChallenge = () => resolve(undefined as never) }),
  )
  useAuthStore.getState().setAuth({ userId: 'user-1', name: 'Ada', email: 'ada@example.com' })
  renderKeys(false)
  expect(readStepUpTiming('keys', 'user-1')).toBeNull()
  expect(readStepUpTiming('keys', 'user-2')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: en.profile.apiKeys.stepUpAction }))

  respondWithAccount('user-2')
  await act(async () => { await useAuthStore.getState().checkSession() })
  await act(async () => { releaseChallenge(); await Promise.resolve() })

  expect(readStepUpTiming('keys', 'user-1')).toBeNull()
  expect(readStepUpTiming('keys', 'user-2')).toBeNull()
  expect(management.push).not.toHaveBeenCalled()

  vi.mocked(requestApiKeyCreationChallenge).mockResolvedValueOnce(undefined as never)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.profile.apiKeys.stepUpAction })) })

  expect(readStepUpTiming('keys', 'user-1')).toBeNull()
  expect(readStepUpTiming('keys', 'user-2')).not.toBeNull()
  expect(management.push).toHaveBeenCalledExactlyOnceWith('/step-up?operation=keys')
})

it('waits for the first account check before requesting an API key challenge', async () => {
  await retireHeldAccount()
  useAuthStore.setState({ isAuthenticated: true, sessionInactive: false })
  let finishSession!: (response: Response) => void
  vi.mocked(globalThis.fetch).mockImplementationOnce(() => new Promise((resolve) => {
    finishSession = resolve
  }))
  const firstCheck = useAuthStore.getState().checkSession()
  vi.mocked(requestApiKeyCreationChallenge).mockResolvedValue(undefined as never)
  renderKeys(false)
  const sendButton = screen.getByRole('button', { name: en.profile.apiKeys.stepUpAction })
  expect(sendButton).toBeDisabled()
  expect(sendButton).not.toHaveAttribute('data-loading')
  fireEvent.click(sendButton)
  expect(requestApiKeyCreationChallenge).not.toHaveBeenCalled()

  await act(async () => {
    finishSession({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ expiresAt: Date.now() + 3600000, userId: 'user-1' }),
    } as Response)
    await firstCheck
  })
  fireEvent.click(screen.getByRole('button', { name: en.profile.apiKeys.stepUpAction }))
  await act(async () => { await Promise.resolve() })
  expect(requestApiKeyCreationChallenge).toHaveBeenCalledTimes(1)
  expect(readStepUpTiming('keys', 'user-1')).not.toBeNull()
  expect(management.push).toHaveBeenCalledWith('/step-up?operation=keys')
})

it.each([false, true])('asks for a name before the next question, with scoped=%s', async (scoped) => {
  renderUnlockedKeys()
  openApiKeyCreation(scoped ? en.profile.apiKeys.createScoped : en.profile.apiKeys.create)
  expect(management.handleCreateKey).not.toHaveBeenCalled()
  const name = screen.getByRole('textbox', { name: en.orbitMcp.keyName })
  expect(name).toHaveAttribute('placeholder', en.orbitMcp.keyNamePlaceholder)
  expect(name).toBeRequired()
  const next = screen.getByRole('button', { name: en.common.continue })
  fireEvent.change(name, { target: { value: '   ' } })
  fireEvent.click(next)
  expect(name).toHaveAccessibleDescription(en.orbitMcp.keyNameRequired)
  expect(name).toHaveFocus()
  for (const value of ['x'.repeat(51), 'x'.repeat(49) + '😀']) {
    fireEvent.change(name, { target: { value } })
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(name).toHaveAccessibleDescription(en.orbitMcp.keyNameMaxLength)
  }
  const longest = 'x'.repeat(48) + '😀'
  await walkApiKeyCreation(en, { name: `  ${longest}  `, scopes: scoped ? ['readHabits'] : undefined })
  expect(management.handleCreateKey).toHaveBeenCalledWith(
    { name: longest, ...(scoped ? { scopes: ['read_habits'] } : {}), isReadOnly: false, expiresAtUtc: null },
    expect.any(Function),
  )
  expect(screen.getByText(ACCOUNT_A_KEY)).toBeInTheDocument()
})

it('freezes the flow while the request runs, then keeps every answer after a failed request', async () => {
  let finish!: () => void
  management.handleCreateKey.mockImplementationOnce(() => new Promise((resolve) => {
    finish = () => { management.error = en.orbitMcp.createKeyError; resolve(null) }
  }))
  const view = renderUnlockedKeys()
  openApiKeyCreation(en.profile.apiKeys.create)
  fireEvent.change(screen.getByRole('textbox', { name: en.orbitMcp.keyName }), { target: { value: 'Home automation' } })
  fireEvent.click(screen.getByRole('button', { name: en.common.continue }))
  fireEvent.click(screen.getByRole('radio', { name: en.orbitMcp.permReadOnly }))
  const never = screen.getByRole('radio', { name: en.common.never })
  fireEvent.click(never)
  expect(never).toBeDisabled()
  expect(screen.queryByRole('button', { name: en.common.back })).toBeNull()
  expect(screen.queryByRole('button', { name: en.common.close })).toBeNull()
  expect(management.handleCreateKey).toHaveBeenCalledTimes(1)
  await act(async () => finish())
  view.rerender(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={proProfile()} unlocked top={null} onBack={noop} onMcp={noop} /></QueryClientProvider>)
  expect(screen.getByText(en.orbitMcp.createKeyError)).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: en.common.never })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: en.common.back }))
  expect(screen.getByRole('radio', { name: en.orbitMcp.permReadOnly })).toHaveAttribute('aria-checked', 'true')
  fireEvent.click(screen.getByRole('button', { name: en.common.back }))
  expect(screen.getByRole('textbox', { name: en.orbitMcp.keyName })).toHaveValue('Home automation')
})

it('clears the name when creation is explicitly cancelled', () => {
  renderUnlockedKeys()
  openApiKeyCreation(en.profile.apiKeys.create)
  fireEvent.change(screen.getByRole('textbox', { name: en.orbitMcp.keyName }), { target: { value: 'Cancelled key' } })
  fireEvent.click(screen.getByRole('button', { name: en.common.close }))
  fireEvent.click(screen.getByText(en.common.keepEditing))
  expect(screen.getByRole('textbox', { name: en.orbitMcp.keyName })).toHaveValue('Cancelled key')
  fireEvent.click(screen.getByRole('button', { name: en.common.close }))
  fireEvent.click(screen.getByText(en.common.discardChangesAction))
  expect(screen.queryByRole('textbox', { name: en.orbitMcp.keyName })).toBeNull()
  openApiKeyCreation(en.profile.apiKeys.create)
  expect(screen.getByRole('textbox', { name: en.orbitMcp.keyName })).toHaveValue('')
  expect(management.handleCreateKey).not.toHaveBeenCalled()
})

it.each([['en', en], ['pt-BR', ptBR]] as const)('labels the name and required error in %s', (locale, messages) => {
  management.locale = locale
  renderUnlockedKeys()
  openApiKeyCreation(messages.profile.apiKeys.create)
  const name = screen.getByRole('textbox', { name: messages.orbitMcp.keyName })
  expect(name).toHaveAttribute('placeholder', messages.orbitMcp.keyNamePlaceholder)
  fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
  expect(name).toHaveAccessibleDescription(messages.orbitMcp.keyNameRequired)
  expect(management.handleCreateKey).not.toHaveBeenCalled()
})

it.each([true, false])('submits read-only permission %s for simple and scoped keys', async (readOnly) => {
  renderUnlockedKeys()
  openApiKeyCreation(en.profile.apiKeys.create)
  await walkApiKeyCreation(en, { readOnly })
  expect(management.handleCreateKey).toHaveBeenLastCalledWith({ name: 'Personal key', isReadOnly: readOnly, expiresAtUtc: null }, expect.any(Function))
  fireEvent.click(screen.getByRole('button', { name: en.orbitMcp.done }))
  openApiKeyCreation(en.profile.apiKeys.createScoped)
  await walkApiKeyCreation(en, { readOnly, scopes: ['readHabits'] })
  expect(management.handleCreateKey).toHaveBeenLastCalledWith({ name: 'Personal key', scopes: ['read_habits'], isReadOnly: readOnly, expiresAtUtc: null }, expect.any(Function))
})

it('asks what the scoped key can reach in a checklist, and sends every checked scope in one request', async () => {
  renderUnlockedKeys()
  openApiKeyCreation(en.profile.apiKeys.createScoped)
  fireEvent.change(screen.getByRole('textbox', { name: en.orbitMcp.keyName }), { target: { value: 'Personal key' } })
  fireEvent.click(screen.getByRole('button', { name: en.common.continue }))
  fireEvent.click(screen.getByRole('radio', { name: en.orbitMcp.permReadWrite }))
  expect(screen.getByRole('group', { name: en.profile.apiKeys.scopeLabel })).toContainElement(screen.getByRole('checkbox', { name: en.profile.apiKeys.scopes.readHabits }))
  expect(screen.getByRole('button', { name: en.common.continue })).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: en.profile.apiKeys.scopes.writeHabits }))
  fireEvent.click(screen.getByRole('checkbox', { name: en.profile.apiKeys.scopes.readHabits }))
  fireEvent.click(screen.getByRole('button', { name: en.common.continue }))
  await act(async () => { fireEvent.click(screen.getByRole('radio', { name: en.common.never })) })
  expect(management.handleCreateKey).toHaveBeenCalledExactlyOnceWith({ name: 'Personal key', scopes: ['read_habits', 'write_habits'], isReadOnly: false, expiresAtUtc: null }, expect.any(Function))
})

it('hides both create buttons at key capacity and retains fresh authentication for scoped creation', async () => {
  management.canCreate = false
  const view = renderUnlockedKeys()
  expect(screen.queryByRole('button', { name: en.profile.apiKeys.create })).not.toBeInTheDocument()
  expect(screen.getByText(en.orbitMcp.maxKeysReached)).toBeInTheDocument()
  management.canCreate = true
  management.grantAvailable = false
  view.rerender(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={proProfile()} unlocked top={null} onBack={noop} onMcp={noop} /></QueryClientProvider>)
  await act(async () => { openApiKeyCreation(en.profile.apiKeys.createScoped) })
  expect(requestApiKeyCreationChallenge).toHaveBeenCalledTimes(1)
  expect(management.push).toHaveBeenCalledWith('/step-up?operation=keys')
  expect(management.handleCreateKey).not.toHaveBeenCalled()
})

it.each([
  ['missing', 'simple'], ['missing', 'scoped'], ['expired', 'simple'], ['expired', 'scoped'],
] as const)('keeps read-only intent after %s-grant authentication for %s creation', async (grant, mode) => {
  useAuthStore.getState().setAuth({ userId: 'user-1', name: 'Ada', email: 'ada@example.com' })
  bindStepUpStateToAccount('user-1')
  retainApiKeyExpiryDraft('2099-12-31T23:59')
  const view = renderKeys()
  markStepUpVerified('keys')
  if (grant === 'missing') clearApiKeyCreationGrant()
  management.grantAvailable = grant === 'expired'
  view.rerender(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={proProfile()} unlocked top={null} onBack={noop} onMcp={noop} /></QueryClientProvider>)
  management.handleCreateKey.mockImplementationOnce(async (_request, requireGrant) => {
    clearApiKeyCreationGrant()
    await requireGrant()
    return null
  })
  vi.mocked(requestApiKeyCreationChallenge).mockResolvedValue(undefined as never)
  const open = mode === 'scoped' ? en.profile.apiKeys.createScoped : en.profile.apiKeys.create
  await act(async () => { openApiKeyCreation(open) })
  if (grant === 'expired') await walkApiKeyCreation(en, { readOnly: true, scopes: mode === 'scoped' ? ['readHabits'] : undefined })
  expect(management.push).toHaveBeenCalledWith('/step-up?operation=keys')
  expect(hasApiKeyCreationGrant()).toBe(false)
  view.unmount()

  vi.mocked(confirmApiKeyCreationChallenge).mockResolvedValue({ success: true })
  respondWithAccount('user-1')
  const challenge = render(<StepUpScreen serverAccountId="user-1" />)
  const input = screen.getByRole('textbox', { name: en.stepUp.codeLabel })
  fireEvent.change(input, { target: { value: '123456' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.stepUp.confirm })) })
  expect(confirmApiKeyCreationChallenge).toHaveBeenCalledWith('123456', 'user-1')
  expect(management.replace).toHaveBeenCalledWith('/profile/ai?view=keys')
  expect(hasApiKeyCreationGrant()).toBe(true)
  challenge.unmount()

  management.grantAvailable = true
  const returned = renderKeys()
  openApiKeyCreation(open)
  fireEvent.change(screen.getByRole('textbox', { name: en.orbitMcp.keyName }), { target: { value: 'Personal key' } })
  fireEvent.click(screen.getByRole('button', { name: en.common.continue }))
  expect(screen.getByRole('radio', { name: en.orbitMcp.permReadOnly })).toHaveAttribute('aria-checked', String(grant === 'expired'))
  returned.unmount()
  renderKeys()
  openApiKeyCreation(open)
  fireEvent.change(screen.getByRole('textbox', { name: en.orbitMcp.keyName }), { target: { value: 'Personal key' } })
  fireEvent.click(screen.getByRole('button', { name: en.common.continue }))
  expect(screen.getByRole('radio', { name: en.orbitMcp.permReadOnly })).toHaveAttribute('aria-checked', 'false')
})

const detailKey: ApiKey = {
  id: 'details-key', name: 'External tool', keyPrefix: 'orb_details', scopes: ['habits:read', 'goals:read'],
  isReadOnly: true, createdAtUtc: '2026-01-02T12:00:00Z', lastUsedAtUtc: '2026-02-03T12:00:00Z',
  expiresAtUtc: '2027-04-05T12:00:00Z', isRevoked: false,
}

function keyRowWords(name: string) {
  expect(screen.getByRole('button', { name })).toBeInTheDocument()
  return document.querySelector('[data-slot="list-row-description"]')?.textContent.replace(/\s+/g, ' ').trim()
}

it('shows permission, scopes, last use and expiry in the row of an unlocked key', () => {
  management.apiKeys = [detailKey]
  renderKeys()
  expect(keyRowWords('Revoke External tool')).toBe('orb_details… Read-only. habits:read, goals:read. Created: Jan 2, 2026. Last used: Feb 3, 2026. Expires Apr 5, 2027.')
  expect(document.body).toHaveTextContent('External tool')
})

it('says read/write, never used and no expiry in plain words', () => {
  management.apiKeys = [{ ...detailKey, scopes: [], isReadOnly: false, lastUsedAtUtc: null, expiresAtUtc: null }]
  renderKeys()
  expect(keyRowWords('Revoke External tool')).toBe(`orb_details… Read/write. ${en.orbitMcp.noScopes}. Created: Jan 2, 2026. Last used: ${en.orbitMcp.never}. ${en.orbitMcp.noExpiry}.`)
  expect(keyRowWords('Revoke External tool')).not.toMatch(/Expires/)
})

it.each(['en', 'pt-BR'] as const)('reads an existing key without opening creation or reveal in %s', (locale) => {
  management.locale = locale
  const messages = locale === 'en' ? en : ptBR
  const t = createTranslator({ locale, messages })
  management.apiKeys = [detailKey]
  renderKeys()
  expect(screen.getByRole('button', { name: t('profile.apiKeys.revokeNamed', { name: detailKey.name }) })).toBeInTheDocument()
  const words = keyRowWords(t('profile.apiKeys.revokeNamed', { name: detailKey.name }))
  expect(words).toMatch(new RegExp(`^orb_details… ${messages.orbitMcp.permReadOnly}\\. habits:read, goals:read\\. ${messages.orbitMcp.created}: .+\\. ${messages.orbitMcp.lastUsed}: `))
  expect(words).toMatch(new RegExp(locale === 'en' ? 'Expires Apr 5, 2027' : 'Expira em 5 de abr\\. de 2027'))
  expect(screen.queryByRole('textbox', { name: messages.orbitMcp.keyName })).not.toBeInTheDocument()
  expect(management.handleCreateKey).not.toHaveBeenCalled()
})

it('withholds key details while access is locked or the list is loading', () => {
  management.apiKeys = [detailKey]
  const view = renderKeys(false)
  expect(screen.queryByText('External tool')).not.toBeInTheDocument()
  management.loading = true
  view.rerender(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={proProfile()} unlocked top={null} onBack={noop} onMcp={noop} /></QueryClientProvider>)
  const skeleton = screen.getByRole('progressbar', { name: en.common.loading })
  expect(skeleton).toHaveAttribute('data-variant', 'settings')
  expect(skeleton).toHaveAttribute('aria-busy', 'true')
  expect(skeleton.querySelectorAll('[data-settings-skeleton-row]')).toHaveLength(2)
  expect(screen.queryByText(en.common.loading)).toBeNull()
  expect(screen.queryByText(/habits:read/)).not.toBeInTheDocument()
})

it('offers retry instead of stale key details when loading fails', () => {
  management.apiKeys = [detailKey]
  management.loadError = new Error('unavailable')
  renderKeys()
  expect(screen.getByRole('alert')).toHaveTextContent(en.orbitMcp.apiKeysError)
  expect(screen.queryByText('External tool')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
  expect(management.retry).toHaveBeenCalledTimes(1)
})
