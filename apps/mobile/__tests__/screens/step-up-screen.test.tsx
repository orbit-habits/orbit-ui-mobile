import React from 'react'
import { AccessibilityInfo } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  STEP_UP_ATTEMPT_WINDOW_MS,
  STEP_UP_CHALLENGE_DURATION_MS,
  getStepUpStorageKey,
  type StepUpOperation,
  type StepUpTimingRecord,
} from '@orbit/shared/utils'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import StepUpScreen from '@/app/step-up'
import { advanceAccountGeneration, advanceSessionEpoch } from '@/lib/session-epoch'
import { expectPressPaint } from '@/__tests__/support/press-feedback'
import { createTokensV2 } from '@/lib/theme'
import { stubApiFetch, type ApiRequest } from '@/__tests__/support/api-fetch'
import { applyPostHogGate } from '@/lib/posthog'
import { clearAllTokens, setRefreshToken, setToken } from '@/lib/secure-store'
import { bindStepUpStateToAccount, clearStepUpState, isStepUpVerified } from '@/lib/step-up-storage'
import { useAuthStore } from '@/stores/auth-store'
import { FlowShell } from '@/components/shell/flow-shell'
import { fetchProfile } from '@/hooks/use-profile'
import { setAccountId } from '@/lib/account-scope'
import { apiClient } from '@/lib/api-client'
import { configCache } from '@/lib/config-cache'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

const TestRenderer = require('react-test-renderer')

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

type TestTree = {
  root: TestNode
  unmount: () => void
}

const mocks = vi.hoisted(() => ({
  events: [] as { name: string; properties: unknown }[],
  server: vi.fn<(request: ApiRequest) => Response | Promise<Response>>(),
  operation: 'delete',
  profile: {
    hasProAccess: false,
    planExpiresAt: null as string | null,
  },
  router: { replace: vi.fn() },
  guided: false,
}))
vi.hoisted(() => vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'posthog-test-key'))

vi.unmock('@/hooks/use-flag')
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ operation: mocks.operation }),
  useRouter: () => mocks.router,
}))
vi.mock('posthog-react-native', () => ({
  PostHog: class {
    capture = (name: string, properties: unknown) => { mocks.events.push({ name, properties }) }
    identify = () => {}
    reset = () => {}
    optIn = () => Promise.resolve()
    optOut = () => Promise.resolve()
  },
}))
const DELETION_AT = '2026-09-04T12:00:00Z'
const DELETION_DATE = 'September 4, 2026'
const DELETION_DATE_NUMERIC = '09/04/2026'
const trees: TestTree[] = []
const motionListeners = new Set<(reduced: boolean) => void>()
let queryClient: QueryClient
const storage = new Map<string, string>()
const stepUpKey = (operation: StepUpOperation, accountId = 'user-1') => getStepUpStorageKey(operation, accountId)
const storedRecord = (operation: StepUpOperation) => JSON.parse(storage.get(stepUpKey(operation))!) as StepUpTimingRecord
let requests: ApiRequest[]
const sent = () => requests.filter((request) => request.method === 'POST')

function answerRead(path: string): Response {
  if (path === API.profile.get) return Response.json(createMockProfile({ email: 'person@example.com', ...mocks.profile }))
  if (path === API.config.get) return Response.json(createMockConfigResponse({ orbit_guided_flows: { enabled: mocks.guided, planRequirement: null } }))
  throw new Error(`Unexpected read: ${path}`)
}

async function loadAccountReads() {
  await queryClient.prefetchQuery({ queryKey: profileKeys.detail(), queryFn: fetchProfile })
  await configCache.fetch(configCache.getSnapshot(), () => apiClient(API.config.get))
}

async function setReducedMotion(reduced: boolean) {
  await TestRenderer.act(() => { for (const listener of motionListeners) listener(reduced) })
}

function flattenText(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(flattenText).join('')
  if (typeof value === 'object' && 'props' in value) {
    return flattenText((value as { props: { children?: unknown } }).props.children)
  }
  return ''
}

function liveRecord(offset = 0): StepUpTimingRecord {
  return { operation: 'delete' as const, sentAt: Date.now() - offset }
}

function refusal(errorCode: string, error: string): Response {
  return Response.json({ error, errorCode }, { status: 400 })
}

function deferred<Value>() {
  let resolve!: (value: Value) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

async function signIn() {
  await setToken('access-token')
  await setRefreshToken('refresh-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'session@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
  bindStepUpStateToAccount('user-1')
  setAccountId('user-1')
}

async function settle() {
  await TestRenderer.act(async () => {
    await vi.dynamicImportSettled()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function replaceAccount() {
  await TestRenderer.act(async () => {
    useAuthStore.setState({ user: { ...useAuthStore.getState().user!, userId: 'user-2' } })
    advanceAccountGeneration()
    await Promise.resolve()
  })
}

async function renderScreen(record: StepUpTimingRecord = liveRecord()) {
  for (const accountId of ['user-1', 'user-2']) storage.set(stepUpKey(record.operation, accountId), JSON.stringify(record))
  await loadAccountReads()
  let tree: TestTree | undefined
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(<QueryClientProvider client={queryClient}><StepUpScreen /></QueryClientProvider>)
    await Promise.resolve()
  })
  await settle()
  trees.push(tree!)
  return tree!
}

function findInput(root: TestNode) {
  const input = root.findAll(
    (node) =>
      node.props.accessibilityLabel === 'stepUp.codeLabel' &&
      typeof node.props.onChangeText === 'function',
  ).at(0)
  if (!input) throw new Error('Expected the step up code input')
  return input
}

function queryButton(root: TestNode, label: string) {
  return root.findAll(
    (node) =>
      typeof node.props.onPress === 'function' && flattenText(node.props.children) === label,
  ).at(0)
}

function findButton(root: TestNode, label: string) {
  const button = queryButton(root, label)
  if (!button) throw new Error(`Expected button ${label}`)
  return button
}

function findText(root: TestNode, fragment: string) {
  return root.findAll((node) => flattenText(node.props.children).includes(fragment))
}

async function enterCode(tree: TestTree, code = '123456') {
  await TestRenderer.act(async () => {
    ;(findInput(tree.root).props.onChangeText as (value: string) => void)(code)
    await Promise.resolve()
  })
}

async function confirm(tree: TestTree) {
  await TestRenderer.act(async () => {
    ;(findButton(tree.root, 'stepUp.confirm').props.onPress as () => void)()
    await Promise.resolve()
  })
  await settle()
}

async function answerAndExpectRead(pending: { resolve: (value: Response) => void }, response: Response) {
  pending.resolve(response)
  await settle()
  expect(response.bodyUsed).toBe(true)
}

async function resend(tree: TestTree) {
  await TestRenderer.act(() => { (findButton(tree.root, 'stepUp.resend').props.onPress as () => void)() })
  await settle()
}

async function expectSignOut(button: TestNode) {
  await TestRenderer.act(() => { (button.props.onPress as () => void)() })
  await vi.waitFor(() => expect(mocks.router.replace).toHaveBeenLastCalledWith('/login'))
  expect(sent().at(-1)).toEqual({ method: 'POST', path: API.auth.logout, body: { refreshToken: 'refresh-token' } })
  expect(useAuthStore.getState().sessionPhase).toBe('signed-out')
}

describe('mobile step up screen', () => {
  it.each([false, true])('paints the cancellation link while pressed (reduced motion: %s)', async (reducedMotion) => {
    const tree = await renderScreen()
    await setReducedMotion(reducedMotion)
    const cancel = tree.root.findAll((node) => node.props.accessibilityRole === 'link' && node.props.accessibilityLabel === 'stepUp.cancel')[0]!
    expectPressPaint(cancel, { fill: createTokensV2('purple', 'dark').bgHover, borderRadius: 999, scale: reducedMotion ? 1 : 0.96 })
    await setReducedMotion(false)
  })
  beforeEach(async () => {
    vi.clearAllMocks()
    mocks.events.length = 0
    mocks.operation = 'delete'
    mocks.guided = false
    mocks.profile.hasProAccess = false
    mocks.profile.planExpiresAt = null
    storage.clear()
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    vi.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((event: string, listener: (reduced: boolean) => void) => {
      if (event === 'reduceMotionChanged') motionListeners.add(listener)
      return { remove: () => { motionListeners.delete(listener) } }
    }) as unknown as typeof AccessibilityInfo.addEventListener)
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation((key) => Promise.resolve(storage.get(key) ?? null))
    vi.spyOn(AsyncStorage, 'setItem').mockImplementation((key, value) => { storage.set(key, value); return Promise.resolve() })
    vi.spyOn(AsyncStorage, 'removeItem').mockImplementation((key) => { storage.delete(key); return Promise.resolve() })
    mocks.server.mockReset().mockImplementation((request) => Response.json(request.path === API.auth.confirmDeletion
      ? { message: 'Account deactivated', scheduledDeletionAt: DELETION_AT }
      : { message: 'Challenge accepted' }))
    requests = stubApiFetch((request) => request.method === 'GET' ? answerRead(request.path) : mocks.server(request))
    clearStepUpState()
    await signIn()
    await applyPostHogGate(true)
  })

  afterEach(async () => {
    await TestRenderer.act(async () => {
      trees.splice(0).forEach((tree) => tree.unmount())
      await Promise.resolve()
    })
    clearStepUpState()
    setAccountId(null)
    queryClient.clear()
    await clearAllTokens()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const headings = (tree: TestTree) => tree.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'header').map((node) => flattenText(node.props.children))
  const flowShells = (tree: TestTree) => tree.root.findAll((node) => node.type === FlowShell)
  const hostsWithTestId = (tree: TestTree, testID: string) => tree.root.findAll((node) => node.props.testID === testID && typeof node.type === 'string')
  const progressName = (tree: TestTree) => tree.root.findAll((node) => node.props.accessibilityRole === 'list' && typeof node.type === 'string')[0]?.props.accessibilityLabel
  const backArrow = (tree: TestTree, label: string) => tree.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function' && typeof node.type === 'string')[0]

  it('asks the code in the guided centred question layout with the flag on: the back arrow, the progress of the delete flow, one question and no eyebrow', async () => {
    mocks.guided = true
    const tree = await renderScreen()
    expect(hostsWithTestId(tree, 'guided-step-up')).toHaveLength(1)
    expect(hostsWithTestId(tree, 'question-flow-step-code')).toHaveLength(1)
    expect(headings(tree)).toEqual(['stepUp.codeLabel'])
    expect(findText(tree.root, 'stepUp.eyebrow')).toHaveLength(0)
    expect(progressName(tree)).toBe('habits.flow.progress:{"position":3,"total":3}')
    expect(findText(tree.root, 'stepUp.body:{"email":"person@example.com"}').length).toBeGreaterThan(0)
    expect(findText(tree.root, 'stepUp.neverShare').length).toBeGreaterThan(0)
    expect(flowShells(tree)).toHaveLength(0)
    await TestRenderer.act(async () => { (backArrow(tree, 'common.back')!.props.onPress as () => void)(); await Promise.resolve() })
    expect(mocks.router.replace).toHaveBeenCalledWith('/profile/account')
  })

  it('keeps the current layout with the flag off: the eyebrow, the title and the cancel link, with no flow frame', async () => {
    const tree = await renderScreen()
    expect(hostsWithTestId(tree, 'question-flow')).toHaveLength(0)
    expect(flowShells(tree)).toHaveLength(1)
    expect(findText(tree.root, 'stepUp.eyebrow').length).toBeGreaterThan(0)
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'link' && node.props.accessibilityLabel === 'stepUp.cancel').length).toBeGreaterThan(0)
  })

  it('counts the code of an API key as its own one-step progress with the flag on', async () => {
    mocks.guided = true
    mocks.operation = 'keys'
    const tree = await renderScreen({ operation: 'keys', sentAt: Date.now() })
    expect(progressName(tree)).toBe('habits.flow.progress:{"position":1,"total":1}')
    expect(hostsWithTestId(tree, 'question-flow-step-code')).toHaveLength(1)
  })

  it('shows the expired and exhausted states in the same guided frame with the flag on', async () => {
    mocks.guided = true
    const expired = await renderScreen(liveRecord(STEP_UP_CHALLENGE_DURATION_MS + 1000))
    expect(hostsWithTestId(expired, 'question-flow-step-expired')).toHaveLength(1)
    expect(headings(expired)).toEqual(['stepUp.expiredTitle'])
    expect(queryButton(expired.root, 'stepUp.resend')).toBeDefined()
    expect(queryButton(expired.root, 'stepUp.confirm')).toBeUndefined()
    const exhausted = await renderScreen({ ...liveRecord(), exhaustedAt: Date.now() })
    expect(hostsWithTestId(exhausted, 'question-flow-step-exhausted')).toHaveLength(1)
    expect(headings(exhausted)).toEqual(['stepUp.exhaustedTitle'])
    expect(hostsWithTestId(exhausted, 'button-primary-sm')).toHaveLength(0)
    const back = exhausted.root.findAll((node) => typeof node.props.accessibilityLabel === 'string' && /back/i.test(node.props.accessibilityLabel) && typeof node.props.onPress === 'function' && typeof node.type === 'string')[0]!
    await TestRenderer.act(async () => { (back.props.onPress as () => void)(); await Promise.resolve() })
    expect(mocks.router.replace).toHaveBeenCalledWith('/profile/account')
  })

  it('asks the code question as the title with the flag on, and keeps the current title with the flag off', async () => {
    mocks.guided = true
    const guided = await renderScreen()
    expect(headings(guided)).toEqual(['stepUp.codeLabel'])
    expect(findInput(guided.root).props.accessibilityLabel).toBe('stepUp.codeLabel')
    expect(guided.root.findAll((node) => node.props.accessibilityLabel === 'common.back').length).toBeGreaterThan(0)
    expect(guided.root.findAll((node) => node.props.testID === 'orbit-mascot')).toHaveLength(0)
    mocks.guided = false
    const current = await renderScreen()
    expect(headings(current)).toEqual(['stepUp.title'])
  })

  it('holds no mascot on the exhausted step with the flag on', async () => {
    mocks.guided = true
    const tree = await renderScreen({ ...liveRecord(), exhaustedAt: Date.now() })
    expect(findText(tree.root, 'stepUp.exhaustedTitle').length).toBeGreaterThan(0)
    expect(tree.root.findAll((node) => node.props.testID === 'orbit-mascot')).toHaveLength(0)
  })

  it.each([false, true])('closes the delete flow with the result dialog: Orbit in Parado, the date the server set, and sign out (Pro %s)', async (pro) => {
    mocks.guided = true
    mocks.profile.hasProAccess = pro
    const tree = await renderScreen()
    await enterCode(tree)
    await confirm(tree)
    const dialog = tree.root.findAll((node) => node.props.testID === 'result-dialog' && typeof node.type === 'string')[0]!
    expect(dialog.props.accessibilityLabel).toBe('result.title')
    expect(mocks.events.filter((event) => event.name === 'guided_flow_completed')).toEqual([{ name: 'guided_flow_completed', properties: { flow: 'delete_account', step_count: 3, used_ai_read: false } }])
    expect(dialog.props.accessibilityHint).toBe(`result.account.${pro ? 'deletionScheduledPro' : 'deletionScheduled'}:{"date":"${DELETION_DATE}"}`)
    expect(dialog.findAll((node) => node.props.testID === 'orbit-mascot' && typeof node.type === 'string')[0]!.props['data-orbit-state' as never]).toBe('parado')
    await expectSignOut(findButton(dialog, 'stepUp.signOut'))

    await TestRenderer.act(() => { tree.unmount() })
    await signIn()
    const second = await renderScreen()
    await enterCode(second)
    await confirm(second)
    const modal = second.root.findAll((node) => typeof node.props.onRequestClose === 'function')[0]!
    await TestRenderer.act(async () => { (modal.props.onRequestClose as () => void)(); await Promise.resolve() })
    expect(second.root.findAll((node) => node.props.testID === 'result-dialog')).toHaveLength(0)
    expect(second.root.findAll((node) => node.props.testID === 'question-flow-step-done' && typeof node.type === 'string')).toHaveLength(1)
    expect(headings(second)).toEqual([`stepUp.successTitle:{"date":"${DELETION_DATE_NUMERIC}"}`])
    if (pro) expect(findText(second.root, `stepUp.successPro:{"date":"${DELETION_DATE}"}`).length).toBeGreaterThan(0)
    await expectSignOut(findButton(second.root, 'stepUp.signOut'))
  })

  it('opens no result dialog with the flag off', async () => {
    const tree = await renderScreen()
    await enterCode(tree)
    await confirm(tree)
    expect(findText(tree.root, 'stepUp.successTitle').length).toBeGreaterThan(0)
    expect(tree.root.findAll((node) => node.props.testID === 'result-dialog')).toHaveLength(0)
  })

  it('enables confirm only when all six digits are present', async () => {
    const tree = await renderScreen()
    expect(findButton(tree.root, 'stepUp.confirm').props.disabled).toBe(true)
    await enterCode(tree, '12345')
    expect(findButton(tree.root, 'stepUp.confirm').props.disabled).toBe(true)
    await enterCode(tree)
    expect(findButton(tree.root, 'stepUp.confirm').props.disabled).toBe(false)
  })

  it('keeps confirm enabled with the flag on, and answers a short code with the hint beside the field and a focus request', async () => {
    mocks.guided = true
    const tree = await renderScreen()
    const focusRequests = () => tree.root.findAll((node) => node.props.label === 'stepUp.codeLabel' && 'error' in node.props).map((node) => node.props.focusRequest)
    expect(findButton(tree.root, 'stepUp.confirm').props.disabled).toBeFalsy()
    await enterCode(tree, '12345')
    expect(findButton(tree.root, 'stepUp.confirm').props.disabled).toBeFalsy()
    await confirm(tree)
    expect(findText(tree.root, 'auth.errors.codeFormat').length).toBeGreaterThan(0)
    expect(focusRequests()).toContain(1)
    await confirm(tree)
    expect(focusRequests()).toContain(2)
    await enterCode(tree)
    expect(findText(tree.root, 'auth.errors.codeFormat')).toHaveLength(0)
  })

  it('drops a typed code and disables confirm after the account changes', async () => {
    const tree = await renderScreen()
    await enterCode(tree)
    expect(findButton(tree.root, 'stepUp.confirm').props.disabled).toBe(false)

    await replaceAccount()

    expect(findInput(tree.root).props.value).toBe('')
    expect(findButton(tree.root, 'stepUp.confirm').props.disabled).toBe(true)
  })

  it('drops the previous account deletion date after the account changes', async () => {
    const tree = await renderScreen()
    await enterCode(tree)
    await confirm(tree)
    expect(findText(tree.root, DELETION_DATE).length).toBeGreaterThan(0)

    await replaceAccount()

    expect(findText(tree.root, DELETION_DATE)).toHaveLength(0)
    expect(findButton(tree.root, 'stepUp.confirm').props.disabled).toBe(true)
  })

  it('keeps typed code when the session changes without an account change', async () => {
    const tree = await renderScreen()
    await enterCode(tree)

    await TestRenderer.act(async () => {
      advanceSessionEpoch()
      await Promise.resolve()
    })

    expect(findInput(tree.root).props.value).toBe('123456')
  })

  it('discards a pending key confirmation after the account changes', async () => {
    mocks.operation = 'keys'
    const response = deferred<Response>()
    mocks.server.mockReturnValue(response.promise)
    const tree = await renderScreen({ operation: 'keys', sentAt: Date.now() })
    await enterCode(tree)
    await confirm(tree)

    await replaceAccount()
    await answerAndExpectRead(response, Response.json({ message: 'confirmed' }))

    expect(isStepUpVerified('keys')).toBe(false)
    expect(mocks.router.replace).not.toHaveBeenCalled()
    expect(findInput(tree.root).props.value).toBe('')
  })

  it('discards a pending key confirmation when login starts before identity changes', async () => {
    mocks.operation = 'keys'
    const response = deferred<Response>()
    mocks.server.mockReturnValue(response.promise)
    const tree = await renderScreen({ operation: 'keys', sentAt: Date.now() })
    await enterCode(tree)
    await confirm(tree)

    await TestRenderer.act(() => { useAuthStore.setState({ sessionPhase: 'establishing' }) })
    await answerAndExpectRead(response, Response.json({ message: 'confirmed' }))

    expect(isStepUpVerified('keys')).toBe(false)
    expect(mocks.router.replace).not.toHaveBeenCalled()
  })

  it.each(['delete', 'keys'] as const)(
    'stops a pending %s confirmation before clearing old account timing',
    async (operation) => {
      mocks.operation = operation
      const response = deferred<Response>()
      mocks.server.mockReturnValue(response.promise)
      const tree = await renderScreen({ operation, sentAt: Date.now() })
      await enterCode(tree)
      await confirm(tree)

      await replaceAccount()
      await answerAndExpectRead(response, Response.json({ message: 'confirmed', scheduledDeletionAt: DELETION_AT }))

      expect(storage.has(stepUpKey(operation))).toBe(true)
      expect(isStepUpVerified(operation)).toBe(false)
      expect(mocks.router.replace).not.toHaveBeenCalled()
      expect(findText(tree.root, DELETION_DATE)).toHaveLength(0)
    },
  )

  it.each(['delete', 'keys'] as const)(
    'stops a pending %s confirmation after clearing old account timing',
    async (operation) => {
      mocks.operation = operation
      const clearing = deferred<void>()
      vi.mocked(AsyncStorage.removeItem).mockReturnValue(clearing.promise)
      const tree = await renderScreen({ operation, sentAt: Date.now() })
      await enterCode(tree)
      await confirm(tree)
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith(stepUpKey(operation))

      await replaceAccount()
      await TestRenderer.act(async () => {
        clearing.resolve()
        await clearing.promise
      })
      await settle()

      expect(isStepUpVerified(operation)).toBe(false)
      expect(mocks.router.replace).not.toHaveBeenCalled()
      expect(findText(tree.root, DELETION_DATE)).toHaveLength(0)
    },
  )

  it.each(['delete', 'keys'] as const)(
    'ignores a failed %s confirmation after account replacement',
    async (operation) => {
      mocks.operation = operation
      const response = deferred<Response>()
      mocks.server.mockReturnValue(response.promise)
      const tree = await renderScreen({ operation, sentAt: Date.now() })
      await enterCode(tree)
      await confirm(tree)

      await replaceAccount()
      await answerAndExpectRead(response, refusal('INVALID_VERIFICATION_CODE', 'Invalid code'))

      expect(storedRecord(operation).failedAttempts).toBeUndefined()
      expect(findText(tree.root, 'stepUp.wrong')).toHaveLength(0)
      expect(findText(tree.root, 'stepUp.genericError')).toHaveLength(0)
    },
  )

  it('stops a pending resend before writing old account timing', async () => {
    const response = deferred<Response>()
    mocks.server.mockReturnValue(response.promise)
    const tree = await renderScreen(liveRecord(60_000))
    await resend(tree)

    await replaceAccount()
    await answerAndExpectRead(response, Response.json({ message: 'sent' }))

    expect(storedRecord('delete').sentAt).toBe(Date.now() - 60_000)
    expect(findInput(tree.root).props.value).toBe('')
  })

  it('stops a pending resend after writing old account timing', async () => {
    const writing = deferred<void>()
    const tree = await renderScreen(liveRecord(60_000))
    vi.mocked(AsyncStorage.setItem).mockReturnValue(writing.promise)
    await resend(tree)
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(stepUpKey('delete'), JSON.stringify(liveRecord()))

    await replaceAccount()
    await TestRenderer.act(async () => {
      writing.resolve()
      await writing.promise
    })
    await settle()

    expect(findButton(tree.root, 'stepUp.resend').props.disabled).not.toBe(true)
    expect(findText(tree.root, 'stepUp.cooldown')).toHaveLength(0)
  })

  it('ignores a failed resend after account replacement', async () => {
    const response = deferred<Response>()
    mocks.server.mockReturnValue(response.promise)
    const tree = await renderScreen(liveRecord(60_000))
    await resend(tree)
    expect(sent()).toHaveLength(1)

    await replaceAccount()
    await TestRenderer.act(() => { response.reject(new Error('Network unavailable')) })
    await settle()

    expect(findText(tree.root, 'stepUp.requestError')).toHaveLength(0)
    expect(findButton(tree.root, 'stepUp.resend').props.disabled).not.toBe(true)
  })

  it('does not start an old confirmation when login begins', async () => {
    const tree = await renderScreen()
    await enterCode(tree)
    const press = findButton(tree.root, 'stepUp.confirm').props.onPress as () => void

    await TestRenderer.act(async () => {
      useAuthStore.setState({ sessionPhase: 'establishing' })
      press()
      await Promise.resolve()
    })
    await settle()

    expect(sent()).toEqual([])
    expect(storage.has(stepUpKey('delete'))).toBe(true)
  })

  it('does not start an old resend when login begins', async () => {
    const tree = await renderScreen(liveRecord(60_000))
    const press = findButton(tree.root, 'stepUp.resend').props.onPress as () => void

    await TestRenderer.act(async () => {
      useAuthStore.setState({ sessionPhase: 'establishing' })
      press()
      await Promise.resolve()
    })
    await settle()

    expect(sent()).toEqual([])
    expect(storedRecord('delete').sentAt).toBe(Date.now() - 60_000)
  })

  it('blocks editing and exposes the confirm loading state while checking', async () => {
    mocks.server.mockReturnValue(deferred<Response>().promise)
    const tree = await renderScreen()
    await enterCode(tree)
    await confirm(tree)

    expect(findInput(tree.root).props.editable).toBe(false)
    const busyAction = tree.root.findAll(
      (node) => node.props.testID === 'button-primary-sm',
    ).at(0)
    if (!busyAction) throw new Error('Expected the busy shell action')
    expect(busyAction.props.accessibilityState).toEqual({
      disabled: true,
      busy: true,
    })
  })

  it('keeps a wrong code editable, rings every cell, and uses the server count', async () => {
    mocks.server.mockReturnValueOnce(
      refusal('INVALID_VERIFICATION_CODE', 'Invalid code. Remaining attempts: 2'),
    )
    const tree = await renderScreen()
    await enterCode(tree)
    await confirm(tree)

    expect(findInput(tree.root).props.editable).toBe(true)
    expect(findInput(tree.root).props.value).toBe('123456')
    expect(findText(tree.root, 'stepUp.attemptsMany:{"count":2}').length).toBeGreaterThan(0)
    for (let index = 0; index < 6; index += 1) {
      const cell = tree.root.findAll((node) => node.props.testID === `otp-cell-${index}`)[0]
      if (!cell) throw new Error(`Expected OTP cell ${index}`)
      const errorStyle = (cell.props.style as Record<string, unknown>[]).at(1)
      expect(errorStyle?.borderWidth).toBe(2)
    }
  })

  it('moves the third wrong code to exhausted and removes forward controls', async () => {
    mocks.server.mockImplementation(() => refusal('INVALID_VERIFICATION_CODE', 'Invalid code'))
    const tree = await renderScreen()
    await enterCode(tree)

    await confirm(tree)
    expect(storedRecord('delete').failedAttempts).toBe(1)
    await confirm(tree)
    expect(storedRecord('delete').failedAttempts).toBe(2)
    await confirm(tree)

    expect(findText(tree.root, 'stepUp.exhaustedNotice').length).toBeGreaterThan(0)
    const back = findButton(tree.root, 'common.backToDestination:{"destination":"profile.submenus.account"}')
    await TestRenderer.act(() => { (back.props.onPress as () => void)() })
    expect(mocks.router.replace).toHaveBeenCalledWith('/profile/account')
    expect(queryButton(tree.root, 'stepUp.confirm')).toBeUndefined()
    expect(queryButton(tree.root, 'stepUp.resend')).toBeUndefined()
    expect(queryButton(tree.root, 'stepUp.cancel')).toBeUndefined()
  })

  it.each(['delete', 'keys'] as const)('mounts an active %s lock without requesting another code', async (operation) => {
    mocks.operation = operation
    const now = Date.now()
    const tree = await renderScreen({
      operation,
      sentAt: now,
      exhaustedAt: now - STEP_UP_ATTEMPT_WINDOW_MS + 10_000,
    })
    expect(findText(tree.root, 'stepUp.exhaustedNotice').length).toBeGreaterThan(0)
    expect(queryButton(tree.root, 'stepUp.resend')).toBeUndefined()
    expect(sent()).toEqual([])
    const back = findButton(tree.root, operation === 'keys' ? 'common.backToOrbit' : 'common.backToDestination:{"destination":"profile.submenus.account"}')
    await TestRenderer.act(() => { (back.props.onPress as () => void)() })
    expect(mocks.router.replace).toHaveBeenCalledWith(operation === 'keys' ? '/profile/ai' : '/profile/account')
  })

  it.each([
    ['live', () => liveRecord()],
    ['exhausted', () => ({ operation: 'delete' as const, sentAt: Date.now(), exhaustedAt: Date.now() - STEP_UP_ATTEMPT_WINDOW_MS + 10_000 })],
  ] as const)('draws no Orbit in the %s step-up, because Orbit never sits inside a step-up', async (_state, record) => {
    const tree = await renderScreen(record())
    expect(tree.root.findAll((node) => node.props.testID === 'orbit-mascot')).toHaveLength(0)
  })

  it('shows the arrival cooldown with no resend control', async () => {
    const tree = await renderScreen()
    expect(findText(tree.root, 'stepUp.cooldown').length).toBeGreaterThan(0)
    expect(queryButton(tree.root, 'stepUp.resend')).toBeUndefined()
  })

  it('shows the ghost resend at zero and restarts the cooldown after sending', async () => {
    const tree = await renderScreen(liveRecord(60_000))
    expect(findButton(tree.root, 'stepUp.resend').props.testID).toBe('button-ghost-sm')

    await resend(tree)

    expect(sent()).toEqual([{ method: 'POST', path: API.auth.requestDeletion, body: null }])
    expect(storedRecord('delete').sentAt).toBe(Date.now())
    expect(findText(tree.root, 'stepUp.cooldown').length).toBeGreaterThan(0)
    expect(queryButton(tree.root, 'stepUp.resend')).toBeUndefined()
  })

  it('disables an expired code and uses one filled action for a new code', async () => {
    const tree = await renderScreen(liveRecord(STEP_UP_CHALLENGE_DURATION_MS))
    expect(findInput(tree.root).props.editable).toBe(false)
    expect(findButton(tree.root, 'stepUp.resend').props.testID).toBe('button-primary-sm')
    expect(queryButton(tree.root, 'stepUp.confirm')).toBeUndefined()
  })

  it('renders the endpoint date in device format and signs out', async () => {
    const tree = await renderScreen()
    await enterCode(tree)
    await confirm(tree)
    expect(findText(tree.root, DELETION_DATE).length).toBeGreaterThan(0)

    await expectSignOut(findButton(tree.root, 'stepUp.signOut'))
  })

  it('renders the API scheduled deletion date in the Pro success line', async () => {
    mocks.profile.hasProAccess = true
    mocks.profile.planExpiresAt = '2026-08-30T03:00:00Z'
    const tree = await renderScreen()
    await enterCode(tree)
    await confirm(tree)
    expect(findText(tree.root, DELETION_DATE).length).toBeGreaterThan(0)
  })

  it('routes cancel to Profile', async () => {
    const tree = await renderScreen()
    await TestRenderer.act(async () => {
      ;(findButton(tree.root, 'stepUp.cancel').props.onPress as () => void)()
      await Promise.resolve()
    })
    expect(mocks.router.replace).toHaveBeenCalledWith('/profile/account')
  })

  it('confirms API key creation in the guided frame and returns to its creation handoff, and never reports the verified code as a left flow', async () => {
    mocks.guided = true
    mocks.operation = 'keys'
    const tree = await renderScreen({ operation: 'keys', sentAt: Date.now() })
    expect(tree.root.findAll((node) => node.props.testID === 'guided-step-up' && typeof node.type === 'string')).toHaveLength(1)
    await enterCode(tree)
    await confirm(tree)
    expect(sent()).toEqual([{ method: 'POST', path: API.apiKeys.confirmCreationChallenge, body: { code: '123456' } }])
    expect(storage.has(stepUpKey('keys'))).toBe(false)
    expect(isStepUpVerified('keys')).toBe(true)
    expect(mocks.router.replace).toHaveBeenCalledWith('/profile/ai')
    await TestRenderer.act(async () => {
      trees.splice(trees.indexOf(tree), 1)
      tree.unmount()
      await Promise.resolve()
    })
    const { events } = mocks
    expect(events).toContainEqual({ name: 'guided_flow_step_viewed', properties: { flow: 'api_key_create', step: 'code', step_count: 1 } })
    expect(events.filter((event) => event.name === 'guided_flow_abandoned')).toEqual([])
  })
})
