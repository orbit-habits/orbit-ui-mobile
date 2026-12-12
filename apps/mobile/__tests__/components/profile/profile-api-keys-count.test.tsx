import { chooseApiKeyCreation, revealApiKeyExpiry } from '@/__tests__/support/api-key-creation'
import React from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { Pressable, StyleSheet, Text } from 'react-native'
import { createTokensV2 } from '@/lib/theme'
import type { ApiKey } from '@orbit/shared/types'
import type { Profile } from '@orbit/shared/types/profile'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { i18n } from '@/lib/i18n'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { Input } from '@/components/ui/input'
import { Sheet } from '@/components/ui/sheet'
import { expectSmallSheetActions, sheetSlotButtons } from '@/__tests__/support/sheet-slots'

import StepUpScreen from '@/app/step-up'
import { OtpInput } from '@/components/ui/otp-input'
import { API } from '@orbit/shared/api'
import { bindStepUpStateToAccount, clearApiKeyCreationGrant, clearStepUpState, hasApiKeyCreationGrant, retainApiKeyExpiryDraft, markStepUpVerified } from '@/lib/step-up-storage'


const mocks = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), apiClient: vi.fn(), accountId: 'user-1', create: vi.fn(), canCreate: true, grantAvailable: true, error: null as string | null, localize: false, apiKeys: [] as ApiKey[], loading: false, loadError: null as Error | null, retry: vi.fn() }))


const TestRenderer = require('react-test-renderer')

vi.mock('@react-native-async-storage/async-storage', () => {
  const entries = new Map<string, string>()
  return { default: { getItem: (key: string) => Promise.resolve(entries.get(key) ?? null), setItem: (key: string, value: string) => { entries.set(key, value); return Promise.resolve() }, removeItem: (key: string) => { entries.delete(key); return Promise.resolve() } } }
})

vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-router', () => ({ useRouter: () => mocks, useLocalSearchParams: () => ({ operation: 'keys' }) }))
vi.mock('@/lib/api-client', () => ({ apiClient: (...args: unknown[]) => mocks.apiClient(...args) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined }) }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-logout', () => ({ useLogout: () => vi.fn() }))
vi.mock('@/components/shell/flow-shell', () => ({ FlowShell: ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => <>{children}{action}</> }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-i18next')>(),
  useTranslation: () => mocks.localize
    ? { t: i18n.t.bind(i18n), i18n }
    : { t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, i18n: { language: 'en' } },
}))

vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(true) }))
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }))
vi.mock('@/app/advanced-api-keys', () => ({
  useApiKeyManagement: () => ({
    apiKeysQuery: { isLoading: mocks.loading, error: mocks.loadError, refetch: mocks.retry },
    apiKeys: mocks.apiKeys,
    canCreateKey: mocks.canCreate,
    createGrantAvailable: mocks.grantAvailable,
    createKeyError: mocks.error,
    clearCreateKeyError: vi.fn(),
    revokingKeyId: null,
    setRevokingKeyId: vi.fn(),
    revokeKeyMutation: { mutate: vi.fn(), isPending: false },
    handleCreateKey: mocks.create,
  }),
}))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/stores/auth-store', () => ({ useAuthStore: Object.assign(
  (selector: (state: unknown) => unknown) => selector({ user: { userId: mocks.accountId }, sessionPhase: 'signed-in' }),
  { getState: () => ({ user: { userId: mocks.accountId }, sessionPhase: 'signed-in' }) },
) }))
vi.mock('@/components/ui/pro-badge', () => ({ ProBadge: () => null }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

it.each([0, 1, 3])('shows the count before key step-up for %i active keys', (count) => {
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => {
    tree = TestRenderer.create(
      <ProfileApiKeys
        profile={{ hasProAccess: true, activeApiKeyCount: count } as Profile}
        unlocked={false}
      />,
    )
  })

  const rows = tree.root.findAllByType(ListRow)
  expect(rows).toHaveLength(1)
  expect(rows[0].props.title).toBe('profile.apiKeys.open')
  expect(rows[0].props.wrapTitle).toBe(true)
  expect(rows[0].props.wrapValue).toBe(true)
  expect(rows[0].props.value).toBe(count === 0
    ? 'profile.apiKeys.noKeys'
    : `profile.apiKeys.activeCount:{"count":${count}}`)
})

it.each([
  ['', null],
  ['2099-12-31T23:59', '2099-12-31T23:59:00.000Z'],
])('uses small intrinsic Cancel then Create actions in the scoped-key sheet with expiry %j', async (expiry, expiresAtUtc) => {
  mocks.create.mockClear()
  mocks.create.mockResolvedValueOnce({ id: 'key', name: 'Key', key: 'key-value' })
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked />) })
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  revealApiKeyExpiry(tree)
  const expiryField = tree.root.findAllByType(Input).find((field: { props: { label: string } }) => field.props.label === 'orbitMcp.expiresAtLabel')!
  TestRenderer.act(() => expiryField.props.onChange(expiry))
  TestRenderer.act(() => tree.root.findAllByType(Input).find((field: { props: { label: string } }) => field.props.label === 'orbitMcp.keyName')!.props.onChange('Personal key'))
  expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['common.cancel', 'profile.apiKeys.scopeAction'])
  expectSmallSheetActions(tree.root)
  const createAction = () => tree.root.findAllByType(PillButton).find((button: { props: { label?: string; children: string } }) => (button.props.label ?? button.props.children) === 'profile.apiKeys.scopeAction')!
  expect(createAction().props.disabled).toBe(true)
  TestRenderer.act(() => checkScope(tree.root))
  expect(createAction().props.disabled).toBe(false)
  expect(expiryField.props.value).toBe(expiry)
  await TestRenderer.act(async () => { createAction().props.onClick(); await Promise.resolve() })
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith({
    name: 'Personal key', scopes: ['read_habits'], isReadOnly: false, expiresAtUtc,
  }, expect.any(Function))
  expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['orbitMcp.done'])
  TestRenderer.act(() => tree.unmount())
})

it('uses a small intrinsic acknowledgement for the revealed key', async () => {
  mocks.create.mockResolvedValueOnce({ id: 'key', name: 'Key', key: 'key-value' })
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked />) })
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  TestRenderer.act(() => tree.root.findAllByType(Input).find((field: { props: { label: string } }) => field.props.label === 'orbitMcp.keyName')!.props.onChange('Personal key'))
  const submit = tree.root.findAllByType(PillButton).find((button: { props: { label?: string; children: string } }) => (button.props.label ?? button.props.children) === 'profile.apiKeys.scopeAction')!
  await TestRenderer.act(async () => { await submit.props.onClick() })
  expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['orbitMcp.done'])
  expectSmallSheetActions(tree.root)
})

it.each([0, 1, 3])('uses the meta role for %i active keys', (count) => {
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => {
    tree = TestRenderer.create(<ProfileApiKeys profile={{ hasProAccess: true, activeApiKeyCount: count } as Profile} unlocked={false} />)
  })
  const row = tree.root.findByType(ListRow)
  const value = row.findAllByType(Text).find((node: { props: { label?: string; children: string } }) => node.props.children === row.props.value)!
  const style = StyleSheet.flatten(value.props.style)
  expect(style).toMatchObject({ fontFamily: 'GeistMono_400Regular', fontSize: 12, letterSpacing: 0.24, fontVariant: ['tabular-nums'] })
  expect(style.lineHeight).toBeCloseTo(16.8, 5)
  expect(value.props.numberOfLines).toBeUndefined()
  TestRenderer.act(() => tree.unmount())
})

it('keeps key metadata legible on the pressed card surface', () => {
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileApiKeys profile={{ hasProAccess: true, activeApiKeyCount: 0 } as Profile} unlocked={false} />) })
  const row = tree.root.findByType(ListRow)
  const value = () => row.findAllByType(Text).find((node: { props: { label?: string; children: string } }) => node.props.children === row.props.value)!
  const tokens = createTokensV2('purple', 'dark')
  expect(StyleSheet.flatten(value().props.style).color).toBe(tokens.fg3)
  TestRenderer.act(() => row.findByType(Pressable).props.onPressIn())
  expect(StyleSheet.flatten(value().props.style).color).toBe(tokens.fg2)
  TestRenderer.act(() => row.findByType(Pressable).props.onPressOut())
  expect(StyleSheet.flatten(value().props.style).color).toBe(tokens.fg3)
  TestRenderer.act(() => tree.unmount())
})

it.each([false, true])('asks for a name before creating a key with scoped=%s', async (scoped) => {
  mocks.create.mockResolvedValueOnce({ id: 'key', name: 'Key', key: 'key-value' })
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked />) })
  const button = (label: string) => tree.root.findAllByType(PillButton).find((node: { props: { label?: string; children: string } }) => (node.props.label ?? node.props.children) === label)!
  await chooseApiKeyCreation(tree, scoped ? 'profile.apiKeys.createScoped' : 'profile.apiKeys.create')
  expect(mocks.create).not.toHaveBeenCalled()
  const name = () => tree.root.findAllByType(Input).find((node: { props: { label: string } }) => node.props.label === 'orbitMcp.keyName')!
  expect(name().props.placeholder).toBe('orbitMcp.keyNamePlaceholder')
  expect(name().props.required).toBe(true)
  if (scoped) TestRenderer.act(() => checkScope(tree.root))
  TestRenderer.act(() => name().props.onChange('   '))
  await TestRenderer.act(async () => { await button('profile.apiKeys.scopeAction').props.onClick() })
  expect(name().props.error).toBe('orbitMcp.keyNameRequired')
  expect(name().props.focusRequest).toBeGreaterThan(0)
  expect(mocks.create).not.toHaveBeenCalled()
  for (const value of ['x'.repeat(51), 'x'.repeat(49) + '😀']) {
    TestRenderer.act(() => name().props.onChange(value))
    await TestRenderer.act(async () => { await name().props.onSubmit() })
    expect(name().props.error).toBe('orbitMcp.keyNameMaxLength')
    expect(mocks.create).not.toHaveBeenCalled()
  }
  TestRenderer.act(() => name().props.onChange(`  ${('x'.repeat(48) + '😀')}  `))
  await TestRenderer.act(async () => { await button('profile.apiKeys.scopeAction').props.onClick() })
  expect(mocks.create).toHaveBeenCalledWith({ name: ('x'.repeat(48) + '😀'), ...(scoped ? { scopes: ['read_habits'] } : {}), isReadOnly: false, expiresAtUtc: null }, expect.any(Function))
  expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['orbitMcp.done'])
  TestRenderer.act(() => tree.unmount())
})

it('keeps the name after a failed request and disables repeat submissions while pending', async () => {
  let finish!: () => void
  mocks.create.mockImplementationOnce(() => new Promise((resolve) => {
    finish = () => { mocks.error = 'orbitMcp.createKeyError'; resolve(null) }
  }))
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked />) })
  const button = (label: string) => tree.root.findAllByType(PillButton).find((node: { props: { label?: string; children: string } }) => (node.props.label ?? node.props.children) === label)!
  const name = () => tree.root.findAllByType(Input).find((node: { props: { label: string } }) => node.props.label === 'orbitMcp.keyName')!
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  TestRenderer.act(() => name().props.onChange('Home automation'))
  await TestRenderer.act(async () => { await button('profile.apiKeys.scopeAction').props.onClick() })
  expect(button('profile.apiKeys.scopeAction').props.loading).toBe(true)
  expect(name().props.disabled).toBe(true)
  expect(button('common.cancel').props.disabled).toBe(true)
  await TestRenderer.act(async () => { await name().props.onSubmit() })
  expect(mocks.create).toHaveBeenCalledTimes(1)
  await TestRenderer.act(async () => { finish(); await Promise.resolve() })
  expect(tree.root.findAllByType(Text).some((node: { props: { label?: string; children: string } }) => node.props.children === 'orbitMcp.createKeyError')).toBe(true)
  expect(name().props.value).toBe('Home automation')
  expect(button('profile.apiKeys.scopeAction').props.loading).toBe(false)
  mocks.error = null
  TestRenderer.act(() => button('common.cancel').props.onClick())
  TestRenderer.act(() => button('common.keepEditing').props.onClick())
  expect(name().props.value).toBe('Home automation')
  TestRenderer.act(() => button('common.cancel').props.onClick())
  TestRenderer.act(() => button('common.discardChangesAction').props.onClick())
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  expect(name().props.value).toBe('')
  TestRenderer.act(() => tree.unmount())
})
beforeEach(() => {
  clearStepUpState()
  mocks.accountId = 'user-1'
  bindStepUpStateToAccount(mocks.accountId)
  mocks.push.mockReset()
  mocks.replace.mockReset()
  mocks.apiClient.mockReset().mockResolvedValue(undefined)
  mocks.create.mockReset()
  mocks.canCreate = true
  mocks.grantAvailable = true
  mocks.error = null
  mocks.localize = false
  mocks.apiKeys = []
  mocks.loading = false
  mocks.loadError = null
  mocks.retry.mockReset()
})

async function submitNamedKey(tree: ReturnType<typeof TestRenderer.create>) {
  TestRenderer.act(() => tree.root.findByProps({ label: 'orbitMcp.keyName' }).props.onChange('Personal key'))
  await TestRenderer.act(async () => { await buttonByLabel(tree, 'profile.apiKeys.scopeAction').props.onClick() })
}

function renderUnlockedKeys() {
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked />) })
  return tree
}

function buttonByLabel(tree: ReturnType<typeof TestRenderer.create>, label: string) {
  return tree.root.findAllByType(PillButton).find((button: { props: { label?: string; children: string } }) => (button.props.label ?? button.props.children) === label)!
}

function permissionSwitch(tree: ReturnType<typeof TestRenderer.create>) {
  return tree.root.findAllByType(Pressable).find((node: { props: { accessibilityRole?: string; accessibilityLabel?: string } }) =>
    node.props.accessibilityRole === 'switch' && node.props.accessibilityLabel === 'orbitMcp.readOnlyKeyLabel')!
}

it.each([true, false])('submits read-only permission %s for simple and scoped keys', async (readOnly) => {
  mocks.create.mockResolvedValue(null)
  const tree = renderUnlockedKeys()
  expect(permissionSwitch(tree).props.accessibilityState.checked).toBe(false)
  TestRenderer.act(() => permissionSwitch(tree).props.onPress())
  if (!readOnly) TestRenderer.act(() => permissionSwitch(tree).props.onPress())
  expect(permissionSwitch(tree).props.accessibilityState.checked).toBe(readOnly)
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  await submitNamedKey(tree)
  expect(mocks.create).toHaveBeenLastCalledWith({ name: 'Personal key', isReadOnly: readOnly, expiresAtUtc: null }, expect.any(Function))
  TestRenderer.act(() => buttonByLabel(tree, 'common.cancel').props.onClick())
  TestRenderer.act(() => buttonByLabel(tree, 'common.discardChangesAction').props.onClick())
  expect(permissionSwitch(tree).props.accessibilityState.checked).toBe(readOnly)
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  expect(buttonByLabel(tree, 'profile.apiKeys.scopeAction').props.disabled).toBe(true)
  TestRenderer.act(() => checkScope(tree.root))
  await submitNamedKey(tree)
  expect(mocks.create).toHaveBeenLastCalledWith({ name: 'Personal key', scopes: ['read_habits'], isReadOnly: readOnly, expiresAtUtc: null }, expect.any(Function))
  TestRenderer.act(() => tree.unmount())
})

it('shows the scope question as visible text above the list in the scoped sheet', async () => {
  const tree = renderUnlockedKeys()
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  expect(tree.root.findAllByType(Text).some((node: { props: { children: unknown } }) => node.props.children === 'profile.apiKeys.scopeLabel')).toBe(true)
  TestRenderer.act(() => tree.unmount())
})

it('sends every checked scope in one create request', async () => {
  mocks.create.mockResolvedValue(null)
  const tree = renderUnlockedKeys()
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  TestRenderer.act(() => checkScope(tree.root, 'profile.apiKeys.scopes.writeHabits'))
  TestRenderer.act(() => checkScope(tree.root))
  await submitNamedKey(tree)
  expect(mocks.create).toHaveBeenLastCalledWith({ name: 'Personal key', scopes: ['read_habits', 'write_habits'], isReadOnly: false, expiresAtUtc: null }, expect.any(Function))
  TestRenderer.act(() => tree.unmount())
})

it('freezes permission and both create entries while a read-only request is pending', async () => {
  let finish!: () => void
  mocks.create.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(null) }))
  const tree = renderUnlockedKeys()
  TestRenderer.act(() => permissionSwitch(tree).props.onPress())
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  await submitNamedKey(tree)
  expect(permissionSwitch(tree).props.accessibilityState.disabled).toBe(true)
  expect(buttonByLabel(tree, 'profile.apiKeys.create').props.disabled).toBe(true)
  expect(buttonByLabel(tree, 'profile.apiKeys.scopeAction').props.loading).toBe(true)
  await TestRenderer.act(async () => { finish(); await Promise.resolve() })
  expect(permissionSwitch(tree).props.disabled).toBe(false)
  TestRenderer.act(() => tree.unmount())
})

it('preserves the read-only choice when creation fails', async () => {
  mocks.create.mockResolvedValue(null)
  const tree = renderUnlockedKeys()
  TestRenderer.act(() => permissionSwitch(tree).props.onPress())
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  await submitNamedKey(tree)
  mocks.error = 'orbitMcp.createKeyError'
  TestRenderer.act(() => tree.update(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked />))
  expect(tree.root.findAllByType(Text).some((node: { props: { accessibilityRole?: string; children?: string } }) =>
    node.props.accessibilityRole === 'alert' && node.props.children === 'orbitMcp.createKeyError')).toBe(true)
  expect(permissionSwitch(tree).props.accessibilityState.checked).toBe(true)
  TestRenderer.act(() => tree.unmount())
})

it('hides permission at key capacity', () => {
  mocks.canCreate = false
  const tree = renderUnlockedKeys()
  expect(permissionSwitch(tree)).toBeUndefined()
  expect(tree.root.findAllByType(Text).some((node: { props: { children?: string } }) => node.props.children === 'orbitMcp.maxKeysReached')).toBe(true)
  TestRenderer.act(() => tree.unmount())
})

async function submitScopedKey(tree: ReturnType<typeof TestRenderer.create>) {
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  TestRenderer.act(() => checkScope(tree.root))
  await submitNamedKey(tree)
}

it.each([
  ['missing', 'simple'], ['missing', 'scoped'], ['expired', 'simple'], ['expired', 'scoped'],
] as const)('keeps read-only intent after %s-grant authentication for %s creation', async (grant, mode) => {
  retainApiKeyExpiryDraft('2099-12-31T23:59')
  markStepUpVerified('keys')
  if (grant === 'missing') clearApiKeyCreationGrant()
  mocks.grantAvailable = grant === 'expired'
  mocks.create.mockImplementationOnce(async (_request, requireGrant) => {
    clearApiKeyCreationGrant()
    await requireGrant()
    return null
  })
  const tree = renderUnlockedKeys()
  TestRenderer.act(() => permissionSwitch(tree).props.onPress())
  if (mode === 'scoped' && grant === 'expired') await submitScopedKey(tree)
  else {
    await chooseApiKeyCreation(tree, mode === 'scoped' ? 'profile.apiKeys.createScoped' : 'profile.apiKeys.create')
    if (grant === 'expired') await submitNamedKey(tree)
  }
  expect(mocks.push).toHaveBeenCalledWith('/step-up?operation=keys')
  expect(hasApiKeyCreationGrant()).toBe(false)
  TestRenderer.act(() => tree.unmount())

  let challenge!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => { challenge = TestRenderer.create(<StepUpScreen />); await Promise.resolve() })
  TestRenderer.act(() => challenge.root.findByType(OtpInput).props.onChange('123456'))
  await TestRenderer.act(async () => { await buttonByLabel(challenge, 'stepUp.confirm').props.onClick() })
  expect(mocks.apiClient).toHaveBeenCalledWith(API.apiKeys.confirmCreationChallenge, { method: 'POST', body: JSON.stringify({ code: '123456' }) }, expect.anything())
  expect(mocks.replace).toHaveBeenCalledWith('/profile/ai')
  expect(hasApiKeyCreationGrant()).toBe(true)
  TestRenderer.act(() => challenge.unmount())

  mocks.grantAvailable = true
  mocks.create.mockReset().mockResolvedValue(null)
  const returned = renderUnlockedKeys()
  if (mode === 'scoped') await submitScopedKey(returned)
  else {
    await chooseApiKeyCreation(returned, 'profile.apiKeys.create')
    await submitNamedKey(returned)
  }
  revealApiKeyExpiry(returned)
  expect(returned.root.findByProps({ label: 'orbitMcp.expiresAtLabel' }).props.value).toBe('2099-12-31T23:59')
  expect(mocks.create).toHaveBeenLastCalledWith({ name: 'Personal key', isReadOnly: true, expiresAtUtc: '2099-12-31T23:59:00.000Z', ...(mode === 'scoped' ? { scopes: ['read_habits'] } : {}) }, expect.any(Function))
  TestRenderer.act(() => returned.unmount())
  const fresh = renderUnlockedKeys()
  expect(permissionSwitch(fresh).props.accessibilityState.checked).toBe(false)
  TestRenderer.act(() => fresh.unmount())
})

const detailKey: ApiKey = {
  id: 'details-key', name: 'External tool', keyPrefix: 'orb_details', scopes: ['habits:read', 'goals:read'],
  isReadOnly: true, createdAtUtc: '2026-01-02T12:00:00Z', lastUsedAtUtc: '2026-02-03T12:00:00Z',
  expiresAtUtc: '2027-04-05T12:00:00Z', isRevoked: false,
}

function renderKeyDetails(unlocked = true) {
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked={unlocked} />) })
  return tree
}

function keyText(tree: ReturnType<typeof TestRenderer.create>) {
  return tree.root.findAllByType(Text).map((node: { props: { children: React.ReactNode } }) => node.props.children).flat().join(' ')
}

it('shows scopes, dates, permissions and expiry in the unlocked Android list', () => {
  mocks.apiKeys = [detailKey]
  const tree = renderKeyDetails()
  const text = keyText(tree)
  expect(text).toContain('habits:read, goals:read')
  expect(text).toContain('orbitMcp.permReadOnly')
  expect(text).toContain('orbitMcp.created')
  expect(text).toContain('Jan 2, 2026')
  expect(text).toContain('orbitMcp.lastUsed')
  expect(text).toContain('Feb 3, 2026')
  expect(text).toContain('orbitMcp.expiresOn:{"date":"Apr 5, 2027"}')
  const keyRow = tree.root.findAllByType(ListRow).find((row: { props: { title: string } }) => row.props.title === detailKey.name)!
  expect(keyRow.props.action.label).toContain('profile.apiKeys.revokeNamed')
  TestRenderer.act(() => tree.unmount())
})

it('preserves no scopes, unused, read/write and no expiry states on Android', () => {
  mocks.apiKeys = [{ ...detailKey, scopes: [], isReadOnly: false, lastUsedAtUtc: null, expiresAtUtc: null }]
  const tree = renderKeyDetails()
  const text = keyText(tree)
  expect(text).toContain('orbitMcp.noScopes')
  expect(text).toContain('orbitMcp.never')
  expect(text).toContain('orbitMcp.permReadWrite')
  expect(text).toContain('common.never')
  expect(text).not.toContain('orbitMcp.expiresOn')
  TestRenderer.act(() => tree.unmount())
})

it.each(['en', 'pt-BR'] as const)('reads existing Android key expiry without opening creation or reveal in %s', async (locale) => {
  mocks.localize = true
  await i18n.changeLanguage(locale)
  mocks.apiKeys = [{ ...detailKey, expiresAtUtc: null }]
  const tree = renderKeyDetails()
  expect(keyText(tree)).toContain(i18n.t('common.never'))
  expect(keyText(tree)).toContain(detailKey.name)
  expect(keyText(tree)).toContain(i18n.t('orbitMcp.permReadOnly'))
  expect(tree.root.findAllByType(Input)).toHaveLength(0)
  expect(tree.root.findAllByType(Sheet)).toHaveLength(0)
  expect(mocks.create).not.toHaveBeenCalled()

  mocks.apiKeys = [detailKey]
  TestRenderer.act(() => tree.update(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked />))
  expect(keyText(tree)).not.toContain(i18n.t('common.never'))
  expect(keyText(tree)).toContain(locale === 'en' ? 'Expires Apr 5, 2027' : 'Expira em 5 de abr. de 2027')
  TestRenderer.act(() => tree.unmount())
  await i18n.changeLanguage('en')
})

it('withholds Android key details while locked or loading', () => {
  mocks.apiKeys = [detailKey]
  const tree = renderKeyDetails(false)
  expect(keyText(tree)).not.toContain('External tool')
  mocks.loading = true
  TestRenderer.act(() => tree.update(<ProfileApiKeys profile={{ hasProAccess: true } as Profile} unlocked />))
  expect(keyText(tree)).not.toContain('common.loading')
  const skeleton = tree.root.findAll((node: { type: unknown; props: { testID?: string } }) => typeof node.type === 'string' && node.props.testID === 'skeleton-unit-settings')
  expect(skeleton).toHaveLength(1)
  expect(skeleton[0]!.props).toMatchObject({ accessibilityRole: 'progressbar', accessibilityLabel: 'common.loading', accessibilityState: { busy: true } })
  expect(tree.root.findAll((node: { type: unknown }) => node.type === 'ActivityIndicator')).toHaveLength(0)
  expect(keyText(tree)).not.toContain('habits:read, goals:read')
  TestRenderer.act(() => tree.unmount())
})

it('offers retry instead of stale Android key details on failure', () => {
  mocks.apiKeys = [detailKey]
  mocks.loadError = new Error('unavailable')
  const tree = renderKeyDetails()
  expect(keyText(tree)).toContain('orbitMcp.apiKeysError')
  expect(keyText(tree)).not.toContain('External tool')
  const retry = tree.root.findAllByType(PillButton).find((button: { props: { label?: string; children: string } }) => (button.props.label ?? button.props.children) === 'common.retry')!
  TestRenderer.act(() => retry.props.onClick())
  expect(mocks.retry).toHaveBeenCalledTimes(1)
  TestRenderer.act(() => tree.unmount())
})

it('localizes Android key details and dates in Brazilian Portuguese', async () => {
  mocks.localize = true
  await i18n.changeLanguage('pt-BR')
  mocks.apiKeys = [detailKey]
  const tree = renderKeyDetails()
  const text = keyText(tree)
  expect(text).toContain('Somente leitura')
  expect(text).toContain('2 de jan. de 2026')
  expect(text).toContain('Expira em 5 de abr. de 2027')
  TestRenderer.act(() => tree.unmount())
  await i18n.changeLanguage('en')
})

function expiryQuestion(tree: ReturnType<typeof TestRenderer.create>) {
  return tree.root.findAllByType(ListRow).find((row: { props: { title?: string } }) => row.props.title === 'profile.apiKeys.setExpiry')!
}

function expiryInputs(tree: ReturnType<typeof TestRenderer.create>) {
  return tree.root.findAllByType(Input).filter((field: { props: { label: string } }) => field.props.label === 'orbitMcp.expiresAtLabel')
}

it('asks for expiry only after the expiry question and keeps a hidden draft', async () => {
  mocks.create.mockClear()
  mocks.create.mockResolvedValue(null)
  const tree = renderUnlockedKeys()
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  expect(expiryQuestion(tree).props.expanded).toBe(false)
  expect(expiryInputs(tree)).toHaveLength(0)
  const controls = expiryQuestion(tree).props.controls
  expect(controls).toEqual(expect.any(String))
  TestRenderer.act(() => expiryQuestion(tree).props.onClick())
  expect(expiryQuestion(tree).props.expanded).toBe(true)
  const region = tree.root.findAll((node: { props: { nativeID?: string } }) => node.props.nativeID === controls)
  expect(region.length).toBeGreaterThan(0)
  expect(region[0]!.findAllByType(Input).map((field: { props: { label: string } }) => field.props.label)).toEqual(['orbitMcp.expiresAtLabel'])
  TestRenderer.act(() => expiryInputs(tree)[0]!.props.onChange('2099-12-31T23:59'))
  TestRenderer.act(() => expiryQuestion(tree).props.onClick())
  expect(expiryInputs(tree)).toHaveLength(0)
  TestRenderer.act(() => expiryQuestion(tree).props.onClick())
  expect(expiryInputs(tree)[0]!.props.value).toBe('2099-12-31T23:59')
  TestRenderer.act(() => expiryQuestion(tree).props.onClick())
  await submitNamedKey(tree)
  expect(mocks.create).toHaveBeenLastCalledWith({ name: 'Personal key', isReadOnly: false, expiresAtUtc: '2099-12-31T23:59:00.000Z' }, expect.any(Function))
})

it('reveals a hidden invalid expiry with its correction instead of creating the key', async () => {
  mocks.create.mockClear()
  const tree = renderUnlockedKeys()
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  TestRenderer.act(() => expiryQuestion(tree).props.onClick())
  TestRenderer.act(() => expiryInputs(tree)[0]!.props.onChange('tomorrow'))
  TestRenderer.act(() => expiryQuestion(tree).props.onClick())
  await submitNamedKey(tree)
  expect(expiryQuestion(tree).props.expanded).toBe(true)
  expect(expiryInputs(tree)[0]!.props.error).toBe('orbitMcp.invalidExpiry')
  expect(mocks.create).not.toHaveBeenCalled()
})

it('opens the expiry question already answered for a retained expiry draft', async () => {
  bindStepUpStateToAccount('user-1')
  retainApiKeyExpiryDraft('2099-12-31T23:59')
  const tree = renderUnlockedKeys()
  await chooseApiKeyCreation(tree, 'profile.apiKeys.create')
  expect(expiryQuestion(tree).props.expanded).toBe(true)
  expect(expiryInputs(tree)[0]!.props.value).toBe('2099-12-31T23:59')
})

const SCOPE_ROW = 'profile.apiKeys.scopes.readHabits'
function scopeRow(root: { findAll: (test: (node: { props: Record<string, unknown> }) => boolean) => { props: Record<string, any> }[] }, label = SCOPE_ROW) {
  return root.findAll((node) => node.props.label === label && typeof node.props.onChange === 'function' && 'checked' in node.props)[0]!
}
function checkScope(root: Parameters<typeof scopeRow>[0], label = SCOPE_ROW) {
  scopeRow(root, label).props.onChange(true)
}
