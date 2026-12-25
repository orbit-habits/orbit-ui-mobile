import { useTranslation } from 'react-i18next'
import { makeApprovalPlan, makeAstraPlan } from '@orbit/shared/test-support/astra-plan-fixtures'
import { conversationHistory } from '@/lib/conversation-history'
import allowanceRefusals from '@orbit/shared/test-support/astra-allowance-refusals.fixture.json'
import type { QueryKey } from '@tanstack/react-query'
import { captureException } from '@sentry/react-native'
import { makeOneSmallStepCard,questionBlockFixture,questionAnswersFixture,choiceBlockFixture,pickListBlockFixture,makeHeldHabitMessage,makeAgentOperationResult } from '@orbit/shared/test-support/chat-fixtures'
import React from 'react'
import type { ReactTestInstance } from 'react-test-renderer'
import { OrbitDoor } from '@/components/scene/orbit-door'
import { useChatComposerAttachments } from '@/hooks/use-chat-composer-attachments'
import Animated from 'react-native-reanimated'
import { afterEach,beforeEach,describe,expect,it,onTestFinished,vi } from 'vitest'
import { installFormDataPatch } from 'expo/src/winter/FormData'
import { convertFormDataAsync } from 'expo/src/winter/fetch/convertFormData'
import { API } from '@orbit/shared/api'
import { buildChatClientContext,buildComposerChips,CHAT_STREAM_IDLE_TIMEOUT_MS,createConversationHistory } from '@orbit/shared/chat'
import { createMockHabit,createMockProfile,createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import { apiKeyKeys,calendarKeys,gamificationKeys,goalKeys,habitKeys,notificationKeys,profileKeys,referralKeys,subscriptionKeys,tagKeys } from '@orbit/shared/query'
import { chatResponseSchema,type ChatMessage,type ChatResponse } from '@orbit/shared/types/chat'
import partsFixture from '@orbit/shared/test-support/chat-parts.fixture.json'
import type { Profile } from '@orbit/shared/types/profile'
import type { HabitDetail,HabitsFilter,NormalizedHabit } from '@orbit/shared/types/habit'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { i18n } from '@/lib/i18n'
import { API_BASE } from '@/lib/api-base'
import type { DocumentPickerAsset } from 'expo-document-picker'

import { Linking,type FlatList } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { CHAT_DRAFT_STORAGE_KEY } from '@orbit/shared/hooks'
import { prepareChatRequest } from '@orbit/shared/stores'
import { useChatComposer } from '@/hooks/use-chat-composer'
import { useChatComposerAvailability } from '@/hooks/use-chat-composer-state'
import { useChatSendRetry } from '@/hooks/use-chat-send-stream'
import { useChatPendingBubbles } from '@/hooks/use-chat-pending-bubbles'
import { agentExecuteOperationResponseSchema } from '@orbit/shared/types/ai'
import { getAccountGeneration,advanceAccountGeneration,advanceSessionEpoch } from '@/lib/session-epoch'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import RootLayout from '@/app/_layout'
import { AccessibilityInfo as TestAccessibilityInfo,__focusHost,__getFocusedNativeTag,__setFocusImpl,__setTouchMode,__resetTestHostConfig } from '../../test-mocks/react-native'
import { pressableStyle } from '@/__tests__/support/press-feedback'

const { Composer: ShellComposer } = await vi.importActual<typeof import('@/components/shell/composer')>('@/components/shell/composer')
const { Shell412: ConversationShell } = await vi.importActual<typeof import('@/components/shell/shell-412')>('@/components/shell/shell-412')
const { AstraConversation: Conversation } = await vi.importActual<typeof import('@/components/chat/conversation')>('@/components/chat/conversation')

const TestRenderer = require('react-test-renderer')
const mountedTrees: ReturnType<typeof TestRenderer.create>[] = []

const mocks = vi.hoisted(() => {
  const state = {
    profile: undefined as Profile | undefined,
    habitData: { topLevelHabits: [] as NormalizedHabit[], totalCount: 0 } as { topLevelHabits: NormalizedHabit[]; totalCount: number } | null,
    detail: null as HabitDetail | null,
    habitFilters: [] as HabitsFilter[],
    habitsError: false,
    speechError: null as string | null,
    recordingDuration: 0,
    isRecording: false,
    isTranscribing: false,
    speechSupported: true,
    transcript: '',
  }

  return {
    translate: undefined as ((key: string, params?: Record<string, unknown>) => string) | undefined,
    locale: 'en',
    state,
    pathname: '/support',
    composerProps: null as { onOpenConversation?: () => void; onChangeValue: (value: string) => void; onSend: () => void } | null,
    fetch: vi.fn(),
    openChatStream: vi.fn(),
    getDocumentAsync: vi.fn(),
    fileSize: 1024,
    imageWidth: 640,
    fileUris: [] as string[],
    saveImage: vi.fn(),
    releaseImage: vi.fn(),
    releaseContext: vi.fn(),
    manipulateImage: vi.fn(),
    saveJpeg: vi.fn(),
    readFileText: vi.fn(),
    requestMediaLibraryPermissionsAsync: vi.fn(),
    launchImageLibraryAsync: vi.fn(),
    routerPush: vi.fn(),
    toggleRecording: vi.fn(),
    clearSpeechError: vi.fn(),
  }
})

const { QueryClient, QueryObserver } = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
const RECONCILED_KEYS = [habitKeys.all, goalKeys.all, profileKeys.all, tagKeys.all, notificationKeys.all, calendarKeys.all, gamificationKeys.all, subscriptionKeys.all, referralKeys.all, apiKeyKeys.all]

function watchReads(...queryKeys: QueryKey[]) {
  const reads = vi.fn((_queryKey: QueryKey): Promise<void> => Promise.resolve())
  for (const queryKey of queryKeys) {
    if (queryClient.getQueryData(queryKey) === undefined) queryClient.setQueryData(queryKey, null)
    const queryFn = async () => { await reads(queryKey); return queryClient.getQueryData(queryKey) }
    onTestFinished(new QueryObserver(queryClient, { queryKey, queryFn, staleTime: Infinity }).subscribe(() => {}))
  }
  return reads
}

const isInvalidated = (queryKey: QueryKey) => queryClient.getQueryState(queryKey)?.isInvalidated
const messagesUsed = () => queryClient.getQueryData<Profile>(profileKeys.detail())?.aiMessagesUsed
const seedProfile = (overrides: Partial<Profile> = {}) => queryClient.setQueryData(profileKeys.detail(), createMockProfile(overrides))

vi.mock('@/lib/conversation-history', () => ({ conversationHistory: { latest: vi.fn(() => Promise.resolve(false)), isReady: vi.fn(() => true), prepareSend: vi.fn(() => Promise.resolve(true)) } }))
vi.mock('react-i18next', () => {
  const i18n = { get language() { return mocks.locale } }
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    useTranslation: () => ({
      t: mocks.translate ?? ((key: string, params?: Record<string, unknown>) =>
        params ? `${key}:${JSON.stringify(params)}` : key),
      i18n,
    }),
  }
})

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => queryClient,
  useQuery: () => ({ data: undefined, error: null, isLoading: false, isError: false }),
  useMutation: (options: { mutationFn?: (value: unknown) => unknown }) => ({
    mutate: (value: unknown) => options.mutationFn?.(value),
    isPending: false,
  }),
}))
vi.mock('@/lib/query-client', () => ({ clearPersistedQueryCache: vi.fn() }))
vi.mock('@/lib/offline-mutations', () => ({
  buildQueuedMutation: vi.fn(),
  createQueuedAck: vi.fn(),
  isQueuedResult: vi.fn(() => false),
  queueOrExecute: vi.fn(),
}))
vi.mock('@/lib/offline-queue', () => ({ clear: vi.fn(), enqueue: vi.fn() }))
vi.mock('@/lib/checklist-template-storage', () => ({ clearChecklistTemplates: vi.fn() }))

vi.stubGlobal('fetch', mocks.fetch)

vi.mock('expo/fetch', () => ({
  fetch: (_url: string, init: { body: FormData; signal: AbortSignal; headers: Record<string, string> }) =>
    mocks.openChatStream(init.body, init.signal, init.headers['Idempotency-Key']),
}))

vi.mock('expo-router', () => ({
  Link: ({ children }: { children?: React.ReactNode }) => children,
  DarkTheme: { colors: {} },
  DefaultTheme: { colors: {} },
  Stack: Object.assign(({ children }: { children?: React.ReactNode }) => children, {
    Protected: ({ children }: { children?: React.ReactNode }) => children,
    Screen: () => null,
  }),
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children,
  useGlobalSearchParams: () => ({}),
  usePathname: () => mocks.pathname,
  useSegments: () => ['support'],
  useRouter: () => ({ push: mocks.routerPush, replace: vi.fn() }),
}))

vi.mock('expo-linking', () => ({ useLinkingURL: () => null }))
vi.mock('expo-sharing', () => ({ isAvailableAsync: vi.fn().mockResolvedValue(true), shareAsync: vi.fn() }))
vi.mock('expo-device', () => ({ __esModule: true, default: { isDevice: true }, isDevice: true }))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(true) }))
vi.mock('react-native', async (importOriginal) => {
  const original = await importOriginal<typeof import('react-native')>()
  return {
    ...original,
    Linking: { openSettings: vi.fn().mockResolvedValue(undefined) },
    FlatList: React.forwardRef<unknown, {
      data: ChatMessage[]
      renderItem: (entry: { item: ChatMessage; index: number }) => React.ReactNode
      ListFooterComponent?: React.ReactElement | null
    }>((props, _ref) => React.createElement('FlatList', props,
      props.data.map((item, index) => <React.Fragment key={item.id}>{props.renderItem({ item, index })}</React.Fragment>),
      props.ListFooterComponent,
    )),
  }
})

vi.mock('react-native-svg', () => ({
  __esModule: true,
  default: () => null,
  Path: () => null,
  ClipPath: () => null,
  G: () => null,
  Defs: () => null,
  Stop: () => null,
  Rect: () => null,
  Circle: () => null,
}))
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
vi.mock('expo-router/react-navigation', async () => ({ NavigationContext: (await import('react')).createContext(undefined) }))
vi.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) => children }))
vi.mock('@sentry/react-native', () => ({ captureException: vi.fn(), wrap: (component: unknown) => component }))
vi.mock('@/lib/providers', () => ({ Providers: ({ children }: { children?: React.ReactNode }) => children, useCaptureReady: () => false }))
vi.mock('@/stores/auth-store', () => ({ useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) => selector({ isAuthenticated: true }), getSessionGeneration: () => ({}) }))
vi.mock('@/hooks/use-gamification', () => ({
  useGamificationProfile: () => ({ clearLevelUp: vi.fn(), crossedStreakMilestones: [], leveledUp: false, newAchievements: [], newLevel: null }),
  useReportEvent: () => ({ mutate: vi.fn() }),
  useStreakInfo: () => ({ data: { currentStreak: 0, isFrozenToday: false } }),
}))
vi.mock('@/hooks/use-timezone-auto-sync', () => ({ useTimezoneAutoSync: vi.fn() }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark', surfaces: { elevated: { backgroundColor: '#18181b' }, screen: { backgroundColor: '#111111' } } }) }))
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetTheme: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/back-navigation', () => ({ dismissOrFallback: vi.fn(), getAndroidBackFallbackRoute: () => null }))
vi.mock('@/lib/overlay-stack', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/overlay-stack')>(), dismissTopOverlay: () => false }))
vi.mock('@/lib/upgrade-route', () => ({ buildUpgradeHref: () => '/upgrade' }))
vi.mock('@/stores/referral-prompt-store', () => ({ useEngagementPromptStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ armConsentPrompt: vi.fn(), armMilestoneSharePrompt: vi.fn(), armReferralPrompt: vi.fn(), armReviewPrompt: vi.fn() }) }))
vi.mock('@/stores/review-reminder-store', () => ({ isReviewMomentEligible: () => false, useReviewReminderStore: { getState: () => ({}) } }))
vi.mock('@/components/onboarding/onboarding-actions-context', () => ({ useLiveOnboardingActions: () => ({}) }))
vi.mock('@/stores/onboarding-draft-store', () => ({ useOnboardingDraftStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ hasPendingAnswers: () => false, onboardingLocallyDone: true }) }))
vi.mock('@/hooks/use-onboarding-flush', () => ({ useOnboardingFlush: vi.fn() }))
vi.mock('@/hooks/use-retained-onboarding-guard', () => ({ useRetainedOnboardingGuard: () => false }))
vi.mock('@/components/navigation/notification-delete-notice', () => ({ NotificationDeleteNotice: () => null }))
vi.mock('@/components/navigation/destination-tab-bar', () => ({ DestinationTabBar: () => null }))
vi.mock('@/components/search/search-header-action', () => ({ SearchHeader: () => null }))
vi.mock('@/components/global-overlays', () => ({ OverlayLayer: () => null }))
vi.mock('@/components/offline-notice', () => ({ useOfflineNoticeContent: () => null }))
vi.mock('@/components/gamification/celebration-panel', () => ({ CelebrationPanel: () => null }))
vi.mock('@/components/ui/app-toast', () => ({ AppToast: () => null }))
vi.mock('@/components/ui/app-error-boundary', () => ({ AppErrorScreen: () => null }))
vi.mock('@/components/message-bubble', async importOriginal => {
  const actual = await importOriginal<typeof import('@/components/message-bubble')>()
  return { MessageBubble: (props: React.ComponentProps<typeof actual.MessageBubble>) => props.isStreaming || props.message.parts?.some(part => part?.type === 'block' && ['choice', 'oneSmallStep'].includes(part.kind))
    ? <actual.MessageBubble {...props} /> : React.createElement('Text', null, props.message.content) }
})
vi.mock('@/components/ui/markdown', () => ({ Markdown: () => null }))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: () => null }))
vi.mock('@/components/chat/conversation', () => ({ AstraConversation: ({ chat }: { chat: ReturnType<typeof useChatComposer> }) => { mocks.composerProps = chat.composerProps; return <ShellComposer {...chat.composerProps} /> } }))
vi.mock('@/components/shell/composer', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/shell/composer')>()
  return { Composer: (props: React.ComponentProps<typeof original.Composer>) => { mocks.composerProps = props; return <original.Composer {...props} /> } }
})
vi.mock('@/components/shell/shell-412', () => ({ Shell412: ({ composer, tabBar, conversationOpen, conversation }: { composer?: React.ReactNode; tabBar?: React.ReactNode; conversationOpen?: boolean; conversation?: React.ReactNode }) => conversationOpen ? conversation : <>{composer}{tabBar ? <OrbitDoor place={{ value: { left: 0, top: 0, width: 64, height: 64 } } as never} /> : null}</> }))
vi.mock('@/components/throttle-screen', () => ({ ThrottleScreen: () => null }))
vi.mock('@/components/upgrade-required-screen', () => ({ UpgradeRequiredScreen: () => null }))
vi.mock('@/lib/capture-mode', () => ({ captureBuildEnabled: false, captureRequestProbeIdFromUrl: () => null, captureRouteProbeId: () => 'capture-probe', shouldExposeOnboardingRoute: () => false }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-push-notifications', () => ({ PushNotificationsProvider: ({ children }: { children?: React.ReactNode }) => children }))

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }))

vi.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: mocks.requestMediaLibraryPermissionsAsync,
  launchImageLibraryAsync: mocks.launchImageLibraryAsync,
}))

vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: mocks.manipulateImage },
  SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
}))

vi.mock('expo', async (importOriginal) => ({
  ...await importOriginal<typeof import('expo')>(),
  requireNativeModule: () => ({ saveJpeg: mocks.saveJpeg }),
}))

vi.mock('expo-document-picker', () => ({
  getDocumentAsync: mocks.getDocumentAsync,
}))

vi.mock('expo-file-system', () => ({
  File: class MockFile {
    constructor(uri: string) {
      mocks.fileUris.push(uri)
    }

    get size(): number {
      return mocks.fileSize
    }

    bytesSync(): Uint8Array {
      return new TextEncoder().encode('x'.repeat(mocks.fileSize))
    }

    bytes(): Promise<Uint8Array> {
      return Promise.resolve(this.bytesSync())
    }

    text(): Promise<string> {
      return mocks.readFileText()
    }

    slice(start?: number, end?: number, contentType?: string): Blob {
      return new Blob([this.bytesSync().slice(start, end)] as unknown as Blob[], { type: contentType } as ConstructorParameters<typeof Blob>[1])
    }
  },
}))

class ReactNativeBlob extends Blob {
  constructor(parts: unknown[] = [], options?: ConstructorParameters<typeof Blob>[1]) {
    if (parts.some(part => part instanceof ArrayBuffer || ArrayBuffer.isView(part))) {
      throw new Error("Creating blobs from 'ArrayBuffer' and 'ArrayBufferView' are not supported")
    }
    super(parts as (string | Blob)[], options)
  }
}

class ReactNativeFormData {
  _parts: [string, unknown][] = []

  append(name: string, value: unknown): void {
    this._parts.push([name, value])
  }
}

vi.stubGlobal('Blob', ReactNativeBlob)
vi.stubGlobal('FormData', installFormDataPatch(ReactNativeFormData as unknown as typeof FormData))

async function encodeImagePart(payload: unknown): Promise<string | undefined> {
  const boundary = 'orbit-test-boundary'
  const { body } = await convertFormDataAsync(payload as FormData, boundary)
  return new TextDecoder().decode(body).split(`--${boundary}\r\n`).find(part => part.startsWith('content-disposition: form-data; name="image"'))
}

vi.mock('@/hooks/use-habit-queries', async (importOriginal) => {

return { ...await importOriginal<typeof import('@/hooks/use-habit-queries')>(),
  useHabits: (filters: HabitsFilter) => { mocks.state.habitFilters.push(filters); return { data: mocks.state.habitData, isError: mocks.state.habitsError } },
  useHabitDetail: () => ({ data: mocks.state.detail, isError: false }) }
})

vi.mock('@/hooks/use-profile', () => ({
  useHasProAccess: () => false,
  useProfile: () => ({ profile: mocks.state.profile }),
}))

vi.mock('@/hooks/use-speech-to-text', () => ({
  useSpeechToText: () => ({
    isRecording: mocks.state.isRecording,
    isTranscribing: mocks.state.isTranscribing,
    isSupported: mocks.state.speechSupported,
    transcript: mocks.state.transcript,
    error: mocks.state.speechError,
    clearError: mocks.clearSpeechError,
    startRecording: vi.fn(),
    stopRecording: vi.fn(),
    toggleRecording: mocks.toggleRecording,
    recordingDuration: mocks.state.recordingDuration,
  }),
}))

type ComposerApi = ReturnType<typeof useChatComposer>

async function renderComposer(
  options: { isOnline?: boolean; offlineTitle?: string; pathname?: string; today?: string; selectedDate?: string; includeGeneral?: boolean } = {},
): Promise<{ current: ComposerApi; rerender: () => void; unmount: () => void }> {
  const ref: { current: ComposerApi | null } = { current: null }

  function Harness() {
    ref.current = useChatComposer({
      isOnline: options.isOnline ?? true,
      offlineTitle: options.offlineTitle ?? 'offline',
      pathname: options.pathname,
      today: options.today,
      selectedDate: options.selectedDate,
      includeGeneral: options.includeGeneral,
    })
    return null
  }

  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(<Harness />)
    mountedTrees.push(tree)
    await Promise.resolve()
  })

  if (!ref.current) {
    throw new Error('useChatComposer did not render')
  }

  return {
    get current() {
      return ref.current as ComposerApi
    },
    rerender() {
      TestRenderer.act(() => tree.update(<Harness />))
    },
    unmount() {
      TestRenderer.act(() => tree.unmount())
    },
  }
}

function makeChatResponse(overrides: Partial<ChatResponse> = {}): ChatResponse {
  return {
    aiMessage: 'Hi there',
    actions: [],
    ...overrides,
  }
}


const frame = (json: string) => `data: ${json}\n\n`

function finalFrame(response: ChatResponse): string {
  return frame(JSON.stringify({ type: 'final', response }))
}

function sseStreamResponse(...frames: string[]) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const sseFrame of frames) {
        controller.enqueue(encoder.encode(sseFrame))
      }
      controller.close()
    },
  })
  return {
    ok: true,
    status: 200,
    body,
    json: () => Promise.resolve(null),
  }
}

function controlledSseStreamResponse() {
  const encoder = new TextEncoder()
  let streamController!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller
    },
  })
  return {
    response: {
      ok: true,
      status: 200,
      body,
      json: () => Promise.resolve(null),
    },
    enqueue: (sseFrame: string) => streamController.enqueue(encoder.encode(sseFrame)),
    enqueueBytes: (bytes: Uint8Array) => streamController.enqueue(bytes),
    close: () => { try { streamController.close() } catch { return } },
    fail: (error: Error) => streamController.error(error),
  }
}

function httpErrorResponse(status: number, errorBody: { error?: string; errorCode?: string }) {
  return {
    ok: false,
    status,
    body: null,
    json: () => Promise.resolve(errorBody),
  }
}

function documentPickerAsset(
  overrides: Partial<DocumentPickerAsset> = {},
): DocumentPickerAsset {
  return {
    name: 'notes.txt',
    uri: 'file:///notes.txt',
    lastModified: 0,
    ...overrides,
  }
}

function ComposerConversationHarness() {
  const chat = useChatComposer({ pathname: '/profile', isOnline: true, offlineTitle: 'Offline' })
  const open = useUIStore((state) => state.astraConversationOpen)
  return <ConversationShell
    tabBar={null}
    composer={<ShellComposer {...chat.composerProps} onOpenConversation={() => useUIStore.getState().setAstraConversationOpen(true)} />}
    conversation={<Conversation chat={chat} />}
    conversationOpen={open}
    conversationLabel="Astra"
  />
}

async function renderConversationHarness() {
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => { tree = TestRenderer.create(<ComposerConversationHarness />); mountedTrees.push(tree); await Promise.resolve() })
  return tree
}

function visibleMessageTexts(tree: ReturnType<typeof TestRenderer.create>): string[] {
  return tree.root.findAll((node: { type: unknown; props: { children?: unknown } }) => node.type === 'Text' && typeof node.props.children === 'string')
    .map((node: { props: { children: string } }) => node.props.children)
}

function visibleComposerRoot(tree: ReturnType<typeof TestRenderer.create>) {
  return tree.root.findAll((node: { type: unknown; props: { testID?: string } }) => node.type === 'View' && node.props.testID === 'shell-conversation')[0] ?? tree.root
}

function inputHosts(tree: ReturnType<typeof TestRenderer.create>) {
  return visibleComposerRoot(tree).findAll((node: { type: unknown }) => node.type === 'TextInput')
}

describe('mobile useChatComposer', () => {

  it.each([
    ['draft', true, null, true], ['', true, null, false], ['draft', false, null, false],
    ['', true, { name: 'notes.txt', content: 'Read' }, true],
    ['', false, { name: 'notes.txt', content: 'Read' }, false],
  ] as const)('derives availability from the actual draft and network: %s, online=%s', (input, isOnline, selectedTextFile, canSend) => {
    let availability!: ReturnType<typeof useChatComposerAvailability>
    function Harness() {
      availability = useChatComposerAvailability(createMockProfile(), null, '2026-09-12', false, false, null, null, selectedTextFile, [], input, isOnline)
      return null
    }
    TestRenderer.act(() => { mountedTrees.push(TestRenderer.create(<Harness />)) })
    expect(availability.canSend).toBe(canSend)
  })

  it('keeps attachments while the extracted state hook enters and leaves a daily budget limit', () => {
    const inputs = { profile: createMockProfile({ aiMessagesUsed: 0, aiMessagesLimit: 5 }), today: '2026-09-12',
      replyActive: false, isTyping: false, streamingMessageId: null, input: '', messages: [],
      selectedTextFile: { name: 'notes.txt', content: 'Read' }, selectedImage: null, isOnline: true }

    let budgetDate: string | null = null
    let availability!: ReturnType<typeof useChatComposerAvailability>
    function Harness() { availability = useChatComposerAvailability(inputs.profile, budgetDate, inputs.today, inputs.replyActive, inputs.isTyping, inputs.streamingMessageId, inputs.selectedImage, inputs.selectedTextFile, inputs.messages, inputs.input, inputs.isOnline); return null }
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<Harness />); mountedTrees.push(tree) })
    expect(availability.atMessageLimit).toBe(false)
    expect(availability.attachments).toEqual([{ id: 'chat-file', kind: 'file', name: 'notes.txt' }])
    budgetDate = inputs.today
    TestRenderer.act(() => tree.update(<Harness />))
    expect(availability.atMessageLimit).toBe(true)
    expect(availability.attachments).toHaveLength(1)
    budgetDate = '2026-09-11'
    TestRenderer.act(() => tree.update(<Harness />))
    expect(availability.atMessageLimit).toBe(false)
  })

  it('preserves a newer draft in the extracted retry hook and clears the matching restored revision', async () => {
    const attempted = { intendedAccountId: null, content: 'Retry this', draftContent: 'Retry this', image: null, preview: null,
      textFile: null, restoreDraftOnFailure: false, clearDraftOnSuccess: true, restoredDraftRevision: 1 }
    const performSend = vi.fn(() => Promise.resolve(true))
    const setInput = vi.fn()
    const inputs = { isOnline: true, offlineTitle: 'offline', atMessageLimit: false, isSending: false, queuePaused: false,
      queueReady: true, queuedPrompts: [], lastFailedSend: attempted, performSend, setInput, setSendError: vi.fn(), queryClient }
    useChatStore.setState({ draft: 'Newer text', draftRevision: 2, isTyping: false, streamingMessageId: null })
    let retry!: ReturnType<typeof useChatSendRetry>
    function Harness({ draft, draftRevision }: Readonly<{ draft: string; draftRevision: number }>) { retry = useChatSendRetry(inputs.isOnline, inputs.atMessageLimit, inputs.queryClient, inputs.isSending, inputs.queuePaused, inputs.queueReady, inputs.queuedPrompts, inputs.lastFailedSend, inputs.setSendError, inputs.offlineTitle, inputs.performSend, inputs.setInput, { draft, draftRevision, attachments: [] }); return null }
    let harness!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => { harness = TestRenderer.create(<Harness draft="Retry this" draftRevision={1} />); mountedTrees.push(harness); await Promise.resolve() })
    expect(retry.canRetryLastSend).toBe(true)
    TestRenderer.act(() => harness.update(<Harness draft="Newer text" draftRevision={2} />))
    expect(retry.canRetryLastSend).toBe(false)
    await TestRenderer.act(async () => { await retry.retryLastSend() })
    expect(performSend).toHaveBeenCalledWith(attempted, true)
    expect(setInput).not.toHaveBeenCalled()
    expect(useChatStore.getState().draft).toBe('Newer text')
    useChatStore.setState({ draftRevision: 1 })
    await TestRenderer.act(async () => { await retry.retryLastSend() })
    expect(setInput).toHaveBeenCalledWith('')
  })

  it('refreshes agent queries only after a succeeded execution in the extracted pending hook', async () => {
    let pending!: ReturnType<typeof useChatPendingBubbles>
    function Harness() { pending = useChatPendingBubbles(queryClient); return null }
    await TestRenderer.act(async () => { mountedTrees.push(TestRenderer.create(<Harness />)); await Promise.resolve() })
    queryClient.setQueryData(habitKeys.all, [])
    await TestRenderer.act(async () => { await pending.handleExecutedOperation(agentExecuteOperationResponseSchema.parse({ operation: makeAgentOperationResult('Failed', 0) })) })
    expect(isInvalidated(habitKeys.all)).toBe(false)
    await TestRenderer.act(async () => { await pending.handleExecutedOperation(agentExecuteOperationResponseSchema.parse({ operation: makeAgentOperationResult('Succeeded', 0) })) })
    expect(isInvalidated(habitKeys.all)).toBe(true)
  })

  it('rejects an account switch after history preparation completes before the composer resumes', async () => {
    useChatStore.setState({ conversationLoaded: false })
    const history = createConversationHistory({
      onModuleLoadError: vi.fn(), getState: useChatStore.getState, setState: useChatStore.setState, getAccountGeneration,
      read: () => Promise.resolve(null), remove: () => Promise.resolve(),
    })
    vi.mocked(conversationHistory.isReady).mockReturnValueOnce(false)
    vi.mocked(conversationHistory.prepareSend).mockImplementationOnce(() => {
      const prepared = history.prepareSend()
      void prepared.then(() => {
        advanceAccountGeneration()
        useChatStore.setState({ messages: [], queuedPrompts: [] })
        useChatStore.getState().setDraft('Account B draft')
      })
      return prepared
    })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    TestRenderer.act(() => composer.current.setInput('Account A private request'))
    await TestRenderer.act(async () => { await composer.current.sendMessage() })
    expect(mocks.openChatStream).not.toHaveBeenCalled()
    expect(useChatStore.getState()).toMatchObject({ draft: 'Account B draft', messages: [], queuedPrompts: [] })
  })

  it.each([false, true])('keeps newer typing while preparing history with an active reply %s', async activeReply => {
    let finish!: (ready: boolean) => void
    vi.mocked(conversationHistory.isReady).mockReturnValueOnce(false)
    vi.mocked(conversationHistory.prepareSend).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    TestRenderer.act(() => composer.current.setInput('First request'))
    let sending!: Promise<void>
    TestRenderer.act(() => { sending = composer.current.sendMessage() })
    TestRenderer.act(() => {
      composer.current.setInput('A newer draft typed while restoring')
      if (activeReply) useChatStore.getState().beginReply()
    })
    await TestRenderer.act(async () => { finish(true); await sending })
    expect(composer.current.input).toBe('A newer draft typed while restoring')
    if (activeReply) {
      expect(useChatStore.getState().queuedPrompts[0]?.content).toBe('First request')
      expect(mocks.openChatStream).not.toHaveBeenCalled()
    } else {
      const payload = mocks.openChatStream.mock.calls[0]![0] as { get: (key: string) => string }
      expect(payload.get('message')).toBe('First request')
    }
  })

  it('sends one request when the person presses twice while the history prepares', async () => {
    let finish!: (ready: boolean) => void
    vi.mocked(conversationHistory.isReady).mockReturnValueOnce(false).mockReturnValueOnce(false)
    vi.mocked(conversationHistory.prepareSend).mockImplementation(() => new Promise(resolve => { finish = resolve }))
    mocks.openChatStream.mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))))
    const composer = await renderComposer()
    TestRenderer.act(() => composer.current.setInput('One request'))
    const presses: Promise<void>[] = []
    const finishes: ((ready: boolean) => void)[] = []
    TestRenderer.act(() => { presses.push(composer.current.sendMessage()); finishes.push(finish) })
    expect(composer.current.composerProps.state).toBe('sending')
    TestRenderer.act(() => { presses.push(composer.current.sendMessage()); finishes.push(finish) })
    await TestRenderer.act(async () => { finishes.forEach(end => end(true)); await Promise.all(presses) })
    vi.mocked(conversationHistory.prepareSend).mockImplementation(() => Promise.resolve(true))
    vi.mocked(conversationHistory.isReady).mockReset().mockReturnValue(true)
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
    expect(useChatStore.getState().messages.filter(message => message.role === 'user')).toHaveLength(1)
    expect(useChatStore.getState().queuedPrompts).toEqual([])
    expect(composer.current.composerProps.state).toBe('idle')
  })

  it('retains the returned conversation id on every later turn with legacy history', async () => {
    const conversationId = '00000000-0000-4000-8000-000000000010'
    mocks.openChatStream.mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse({ conversationId })))))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Review my routine') })
    expect(useChatStore.getState().serverConversationId).toBe(conversationId)
    await TestRenderer.act(async () => { await composer.current.sendMessage('Continue with the same image') })
    const payload = mocks.openChatStream.mock.calls[1]![0] as { get: (key: string) => string }
    expect(JSON.parse(String(payload.get('clientContext'))).conversationId).toBe(conversationId)
    expect(JSON.parse(String(payload.get('history'))).length).toBeGreaterThan(0)
  })

  it('loads the latest server identity before the first request is sent', async () => {
    const conversationId = '00000000-0000-4000-8000-000000000011'
    useChatStore.setState({ conversationLoaded: false })
    vi.mocked(conversationHistory.isReady).mockReturnValueOnce(false)
    vi.mocked(conversationHistory.prepareSend).mockImplementationOnce(() => {
      useChatStore.setState({ conversationLoaded: true, conversationId, serverConversationId: conversationId })
      return Promise.resolve(true)
    })
    mocks.openChatStream.mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Review my routine') })
    const payload = mocks.openChatStream.mock.calls[0]![0] as { get: (key: string) => string }
    expect(JSON.parse(String(payload.get('clientContext'))).conversationId).toBe(conversationId)
  })
  it.each([
    ['message', 'http'], ['message', 'sse'],
    ['block answer', 'http'], ['block answer', 'sse'],
  ] as const)('stops a replayed %s at the daily ceiling over %s despite failed reconciliation', async (submission, transport) => {
    const refusal = { error: 'Your daily AI safety budget has been reached. Please try again tomorrow.', errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(frame('{"type":"delta","text":"Unfinished reply"}')))
      .mockResolvedValueOnce(transport === 'http'
        ? Response.json(refusal, { status: 400 })
        : sseStreamResponse(frame('{"type":"error","status":400,"error":"Daily budget reached","code":"AI_DAILY_BUDGET_EXCEEDED"}')))
    const reads = watchReads(...RECONCILED_KEYS)
    reads.mockRejectedValue(new Error('Refetch unavailable'))
    const options = { today: '2026-09-12' }
    const composer = await renderComposer(options)
    const request = { kind: 'choice' as const, answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: ['Evening'] }
    const draft = '  Keep this draft\n  '
    TestRenderer.act(() => composer.current.setInput(draft))
    await TestRenderer.act(async () => {
      if (submission === 'message') await composer.current.sendMessage()
      else expect(await composer.current.blockAnswerInteraction.send(request)).toEqual({ ok: false, status: 400, code: 'AI_DAILY_BUDGET_EXCEEDED', dailyBudgetReached: true })
    })
    expect(composer.current.composerProps.state).toBe('atLimit')
    if (composer.current.composerProps.state === 'atLimit') expect(composer.current.composerProps.limitReason).toBe('chat.dailyBudgetReached')
    expect(composer.current.input).toBe(draft)
    expect(composer.current.sendError).toBeNull()
    expect(composer.current.messages.filter(message => message.role === 'ai')).toHaveLength(0)
    expect(composer.current.composerProps.onRetry).toBeUndefined()
    const readKey = (index: number) => mocks.openChatStream.mock.calls[index]?.[2] as string
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    expect(readKey(0)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    expect(readKey(1)).toBe(readKey(0))
    expect(mocks.openChatStream.mock.calls[1]?.[0]).toBe(mocks.openChatStream.mock.calls[0]?.[0])
    await TestRenderer.act(async () => {
      await composer.current.retryLastSend()
      await composer.current.sendMessage()
      await composer.current.sendMessage('Suggestion')
      expect(await composer.current.blockAnswerInteraction.send(request)).toEqual({ ok: false, status: null })
    })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    reads.mockResolvedValue()
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse({ aiMessage: 'New day reply' }))))
    options.today = '2026-09-13'
    composer.rerender()
    await TestRenderer.act(async () => {
      if (submission === 'message') await composer.current.sendMessage()
      else expect(await composer.current.blockAnswerInteraction.send(request)).toEqual({ ok: true })
    })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(3)
    expect(readKey(2)).toBeTruthy()
    expect(readKey(2)).not.toBe(readKey(0))
    expect(composer.current.messages.some(message => message.content === 'New day reply')).toBe(true)
    expect(composer.current.atMessageLimit).toBe(false)
  })

  it.each([['en', 'http'], ['pt-BR', 'http'], ['en', 'sse'], ['pt-BR', 'sse']] as const)('keeps a daily ceiling refusal single and nonretryable in %s over %s', async (locale, transport) => {
    mocks.locale = locale
    await i18n.changeLanguage(locale)
    mocks.translate = i18n.t.bind(i18n)
    mocks.state.profile = createMockProfile({ hasProAccess: true, aiMessagesUsed: 1, aiMessagesLimit: 50 })
    mocks.openChatStream.mockResolvedValue(transport === 'http' ? new Response(JSON.stringify({ error: 'Your daily AI safety budget has been reached. Please try again tomorrow.', errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }), { status: 400 }) : sseStreamResponse(frame('{"type":"delta","text":"Unfinished reply"}'), frame('{"type":"error","status":400,"error":"Daily budget reached","code":"AI_DAILY_BUDGET_EXCEEDED"}')))
    const tree = await renderConversationHarness()
    const draft = '  Plan my morning\n  '
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText(draft))
    await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    const notice = i18n.t('chat.dailyBudgetReached')
    const noticeCount = () => visibleComposerRoot(tree).findAllByType('Text').filter((node: { props: { children?: unknown } }) => node.props.children === notice).length
    expect(noticeCount()).toBe(1)
    expect(inputHosts(tree)).toHaveLength(0)
    expect(useChatStore.getState().draft).toBe(draft)
    expect(visibleMessageTexts(tree)).not.toContain(i18n.t('chat.sendError'))
    expect(visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && [i18n.t('shell.composer.retry'), i18n.t('shell.composer.send')].includes(node.props.accessibilityLabel ?? ''))).toHaveLength(0)
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    await TestRenderer.act(async () => { useUIStore.getState().setAstraConversationOpen(false); await Promise.resolve() })
    expect(noticeCount()).toBe(1)
    expect(useChatStore.getState().draft).toBe(draft)
  })

  it.each(['http', 'sse'] as const)('blocks choice retries after a daily ceiling over %s', async transport => {
    useChatStore.setState({ draft: 'Keep this draft', messages: [makeHeldHabitMessage({ id: 'question', content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'choice', block: choiceBlockFixture }] })] })
    mocks.openChatStream.mockResolvedValue(transport === 'http'
      ? Response.json({ error: 'Daily budget reached', errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }, { status: 400 })
      : sseStreamResponse(frame('{"type":"delta","text":"Preparing"}'), frame('{"type":"error","status":400,"error":"Daily budget reached","code":"AI_DAILY_BUDGET_EXCEEDED"}')))
    const tree = await renderConversationHarness()
    await TestRenderer.act(async () => { useUIStore.getState().setAstraConversationOpen(true); await Promise.resolve() })
    const radios = () => visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityRole?: string } }) => typeof node.type === 'string' && node.props.accessibilityRole === 'radio')
    const { PillButton: AnswerButton } = await import('@/components/ui/pill-button')
    const submit = () => tree.root.findAllByType(AnswerButton).find((node: { props: { children?: unknown } }) => node.props.children === 'chat.choice.submit')!
    await TestRenderer.act(async () => { radios()[2]!.props.onPress(); await Promise.resolve() })
    await TestRenderer.act(async () => { await submit().props.onPress() })
    expect(visibleComposerRoot(tree).findAllByType('Text').filter((node: { props: { children?: unknown } }) => node.props.children === 'chat.dailyBudgetReached')).toHaveLength(1)
    expect(radios()).toHaveLength(0)
    const optionsButton = () => tree.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && node.props.accessibilityLabel === 'common.options')[0]!
    TestRenderer.act(() => optionsButton().props.onPress())
    const history = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string } }) => node.type === 'Pressable' && node.props.accessibilityRole === 'menuitem')
      .find((node: { findAllByType: (type: string) => { props: { children: string } }[] }) => node.findAllByType('Text')[0]!.props.children === 'chat.conversation.history')!
    await TestRenderer.act(async () => { history.props.onPress(); await Promise.resolve() })
    expect(submit().props.disabled).toBe(true)
    expect(visibleMessageTexts(tree)).not.toContain('chat.choice.invalid')
    expect(visibleMessageTexts(tree)).not.toContain('chat.choice.error')
    expect(visibleMessageTexts(tree)).not.toContain('Preparing')
    expect(useChatStore.getState().draft).toBe('Keep this draft')
    await TestRenderer.act(async () => { await submit().props.onPress() })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['image-plus-text', 'http'], ['image-plus-text', 'sse'],
    ['file-only', 'http'], ['file-only', 'sse'],
  ] as const)('preserves a refused %s draft and resends its attachments next date over %s', async (draftKind, transport) => {
    const image = { uri: 'file:///pic.jpg', mimeType: 'image/jpeg', fileName: 'pic.jpg', fileSize: 2048 }
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [image] })
    mocks.getDocumentAsync.mockResolvedValue({ canceled: false, assets: [documentPickerAsset()] })
    mocks.readFileText.mockResolvedValue('Walk\nRead')
    const draft = draftKind === 'image-plus-text' ? '  Import these\n  ' : ''
    const message = `${draft.trim() ? 'Import these\n\n' : ''}chat.fileAttached:{"name":"notes.txt"}\nWalk\nRead`
    mocks.openChatStream.mockResolvedValueOnce(transport === 'http'
      ? Response.json({ error: 'Daily budget reached', errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }, { status: 400 })
      : sseStreamResponse(frame('{"type":"error","status":400,"error":"Daily budget reached","code":"AI_DAILY_BUDGET_EXCEEDED"}')))
      .mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    const options = { today: '2026-09-12' }
    const composer = await renderComposer(options)
    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledOnce())
      if (draftKind === 'image-plus-text') await composer.current.openFilePicker()
    })
    const selectedImage = composer.current.selectedImage
    TestRenderer.act(() => composer.current.setInput(draft))
    await TestRenderer.act(async () => { composer.current.composerProps.onSend(); await Promise.resolve() })
    expect(composer.current.input).toBe(draft)
    expect(composer.current.selectedTextFile).toEqual({ name: 'notes.txt', content: 'Walk\nRead' })
    expect(composer.current.selectedImage).toBe(selectedImage)
    expect(composer.current.imagePreview).toBe(selectedImage?.uri ?? null)
    expect(composer.current.composerProps.attachments).toHaveLength(draftKind === 'image-plus-text' ? 2 : 1)
    expect(composer.current.composerProps.state).toBe('atLimit')
    expect(composer.current.atMessageLimit).toBe(true)
    expect(composer.current.canRetryLastSend).toBe(false)
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
      await composer.current.retryLastSend()
    })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    options.today = '2026-09-13'
    composer.rerender()
    expect(composer.current.atMessageLimit).toBe(false)
    expect(composer.current.composerProps.state).toBe('idle')
    await TestRenderer.act(async () => { composer.current.composerProps.onSend(); await Promise.resolve() })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    for (const call of mocks.openChatStream.mock.calls) {
      const payload = call[0] as { get(name: string): string | Blob | null }
      expect(payload.get('message')).toBe(message)
      const imagePart = await encodeImagePart(payload)
      if (draftKind === 'image-plus-text') expect(imagePart).toContain('name="image"; filename="pic.jpg"')
      else expect(imagePart).toBeUndefined()
    }
    expect(composer.current.input).toBe('')
    expect(composer.current.composerProps.attachments).toHaveLength(0)
  })


  it.each(allowanceRefusals.flatMap(refusal => ['http', 'sse'].flatMap(transport => ['message', 'choice', 'question'].map(submission => ({ ...refusal, transport, submission })))))('shows the $period allowance refusal in $locale over $transport for $submission without retry', async ({ period, locale, limit, body, transport, submission }) => {
    mocks.locale = locale
    await i18n.changeLanguage(locale)
    mocks.translate = i18n.t.bind(i18n)
    mocks.state.profile = createMockProfile({ hasProAccess: period === 'week', isTrialActive: false, aiMessagesUsed: 0, aiMessagesLimit: limit, aiMessagesPeriod: period === 'week' ? 'week' : 'day' })
    mocks.openChatStream.mockResolvedValue(transport === 'http' ? Response.json(body, { status: 403 }) : sseStreamResponse(
      frame('{"type":"started"}'), frame('{"type":"delta","text":"Checking"}'),
      frame(JSON.stringify({ type: 'error', status: 403, error: body.error, code: body.errorCode })),
    ))
    const composer = await renderComposer()
    await TestRenderer.act(async () => {
      if (submission === 'message') await composer.current.sendMessage('Plan my morning')
      else await composer.current.blockAnswerInteraction.send({ kind: submission === 'choice' ? 'choice' : 'question', answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['morning'] }, labels: ['Morning'] })
    })
    expect(useChatStore.getState().messages.at(-1)).toMatchObject({ role: 'ai', content: mocks.translate(`chat.limitReachedError${period === 'week' ? 'Weekly' : ''}`) })
    expect(composer.current.sendError).toBeNull()
    expect(composer.current.canRetryLastSend).toBe(false)
    await TestRenderer.act(async () => { await composer.current.retryLastSend() })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    expect(mocks.routerPush).not.toHaveBeenCalled()
  })

  it('releases the daily ceiling on the next local date', async () => {
    mocks.openChatStream.mockResolvedValueOnce(Response.json({ error: 'Daily budget reached', errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }, { status: 400 }))
      .mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('First request') })
    expect(composer.current.atMessageLimit).toBe(true)
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000)
    composer.rerender()
    expect(composer.current.atMessageLimit).toBe(false)
    await TestRenderer.act(async () => { await composer.current.sendMessage('New day') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it.each(['suggestion', 'followUp', 'pickList'] as const)('routes a daily ceiling from a %s request without retry', async entry => {
    mocks.state.profile = createMockProfile()
    mocks.openChatStream.mockResolvedValue(Response.json({ error: 'Daily budget reached', errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }, { status: 400 }))
    const composer = await renderComposer()
    TestRenderer.act(() => composer.current.setInput('Keep this draft'))
    const request = { kind: 'pickList' as const, answer: { blockId: pickListBlockFixture.blockId, selectedIds: ['1'] }, labels: ['Walk'] }
    await TestRenderer.act(async () => {
      if (entry === 'pickList') await composer.current.blockAnswerInteraction.send(request)
      else if (entry === 'suggestion') { composer.current.composerProps.suggestions[0]!.onSelect(); await Promise.resolve() }
      else await composer.current.sendMessage('Follow up', 'followUp')
    })
    expect(composer.current.composerProps.state).toBe('atLimit')
    expect(composer.current.input).toBe('Keep this draft')
    expect(composer.current.composerProps.onRetry).toBeUndefined()
    await TestRenderer.act(async () => { await composer.current.blockAnswerInteraction.send(request); await composer.current.retryLastSend() })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
  })

  it.each(['terminal', 'partial'] as const)('handles a daily ceiling in a %s SSE error without retry', async arrival => {
    const stream = arrival === 'partial' ? [frame('{"type":"delta","text":"Unfinished reply"}')] : []
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(...stream, frame('{"type":"error","status":400,"error":"Daily budget reached","code":"AI_DAILY_BUDGET_EXCEEDED"}')))
    const composer = await renderComposer()
    TestRenderer.act(() => composer.current.setInput('Keep this draft'))
    await TestRenderer.act(async () => { await composer.current.sendMessage() })
    expect(composer.current.composerProps.state).toBe('atLimit')
    if (composer.current.composerProps.state === 'atLimit') expect(composer.current.composerProps.limitReason).toBe('chat.dailyBudgetReached')
    expect(composer.current.input).toBe('Keep this draft')
    expect(composer.current.messages.filter(message => message.role === 'ai')).toHaveLength(0)
    expect(composer.current.composerProps.onRetry).toBeUndefined()
    await TestRenderer.act(async () => { await composer.current.retryLastSend(); await composer.current.sendMessage(); await composer.current.sendMessage('Suggestion') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
  })

  it.each(['http', 'sse'] as const)('does not automatically resend provider quota exhaustion over %s', async transport => {
    mocks.openChatStream.mockResolvedValue(transport === 'http'
      ? Response.json({ error: 'Try again later', errorCode: 'AI_PROVIDER_QUOTA_EXHAUSTED' }, { status: 424 })
      : sseStreamResponse(frame('{"type":"delta","text":"Partial reply"}'), frame('{"type":"error","status":424,"error":"Try again later","code":"AI_PROVIDER_QUOTA_EXHAUSTED"}')))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Plan my morning') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    expect(composer.current.sendError).toBe('chat.sendError')
    expect(useChatStore.getState().isTyping).toBe(false)
    expect(useChatStore.getState().streamingMessageId).toBeNull()
  })

  it.each([400, 409, 429])('does not automatically resend HTTP %s', async status => {
    mocks.openChatStream.mockResolvedValue(Response.json({ code: 'CHAT_TURN_KEY_CONFLICT', error: 'The turn key belongs to another payload.' }, { status }))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Plan my morning') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
  })

  it.each(['network', 'server'] as const)('resends once after a %s failure before acceptance', async failure => {
    if (failure === 'network') mocks.openChatStream.mockRejectedValueOnce(new TypeError('Disconnected'))
    else mocks.openChatStream.mockResolvedValueOnce(Response.json({ error: 'Unavailable' }, { status: 503 }))
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Plan my morning') })
    const readKey = (index: number) => mocks.openChatStream.mock.calls[index]?.[2] as string
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    expect(readKey(0)).toBeTruthy()
    expect(readKey(1)).toBe(readKey(0))
    expect(useChatStore.getState().messages.filter(message => message.role === 'ai')).toHaveLength(1)
  })

  it('keeps the original keyed turn after two failed transport attempts and manual retry', async () => {
    mocks.openChatStream.mockRejectedValueOnce(new TypeError('Disconnected')).mockRejectedValueOnce(new TypeError('Disconnected'))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Plan my morning') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    expect(composer.current.canRetryLastSend).toBe(true)
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => { await composer.current.retryLastSend() })
    const readKey = (index: number) => mocks.openChatStream.mock.calls[index]?.[2] as string
    expect(mocks.openChatStream).toHaveBeenCalledTimes(3)
    expect(readKey(1)).toBe(readKey(0))
    expect(readKey(2)).toBe(readKey(0))
    expect(useChatStore.getState().messages.filter(message => message.role === 'user')).toHaveLength(1)
  })

  it.each(['terminal error', 'conflict', 'interrupted'] as const)('preserves manual retry identity and reconciliation for %s', async failure => {
    const order: string[] = []
    const reads = watchReads(...RECONCILED_KEYS)
    reads.mockImplementation(async () => { await Promise.resolve(); order.push('refetch') })
    if (failure === 'conflict') mocks.openChatStream.mockResolvedValueOnce(Response.json({ code: 'CHAT_TURN_KEY_CONFLICT', error: 'The turn key belongs to another payload.' }, { status: 409 }))
    else mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(frame(JSON.stringify({ type: 'error', status: 503, error: 'Reply failed', ...(failure === 'interrupted' ? { code: 'CHAT_TURN_INTERRUPTED' } : {}) }))))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Plan my morning') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    if (failure === 'interrupted') {
      expect(reads).toHaveBeenCalledWith(habitKeys.all)
      expect(reads).toHaveBeenCalledWith(goalKeys.all)
    }
    order.length = 0
    mocks.openChatStream.mockImplementationOnce(() => { order.push('send'); return Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))) })
    await TestRenderer.act(async () => { await composer.current.retryLastSend() })
    const readKey = (index: number) => mocks.openChatStream.mock.calls[index]?.[2] as string
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    expect(readKey(1)).not.toBe(readKey(0))
    expect(order).toEqual(['send'])
  })

  it.each(['message', 'block answer'] as const)('starts a new execution when retrying a stored terminal error for a %s', async submission => {
    const stored = new Map<string, string>()
    let executions = 0
    const order: string[] = []
    watchReads(...RECONCILED_KEYS).mockImplementation(() => { order.push('refetch'); return Promise.resolve() })
    mocks.openChatStream.mockImplementation((_payload, _signal, key: string) => {
      const submittedKey = key
      if (!stored.has(submittedKey)) {
        executions += 1
        stored.set(submittedKey, executions === 1
          ? frame('{"type":"error","status":503,"error":"Reply failed"}')
          : finalFrame(makeChatResponse({ aiMessage: 'Recovered reply.' })))
      }
      order.push('send')
      return Promise.resolve(sseStreamResponse(stored.get(submittedKey)!))
    })
    const composer = await renderComposer()
    const request = { kind: 'choice' as const, answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: ['Evening'] }
    await TestRenderer.act(async () => {
      if (submission === 'message') await composer.current.sendMessage('Plan my morning')
      else {
        vi.mocked(captureException).mockClear()
        expect(await composer.current.blockAnswerInteraction.send(request)).toEqual({ ok: false, status: 503, code: null })
        expect(captureException).toHaveBeenCalledExactlyOnceWith(expect.any(Error),
          expect.objectContaining({ tags: expect.objectContaining({ operation: 'chat_block_answer', status: '503' }) }))
      }
    })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    await TestRenderer.act(async () => {
      if (submission === 'message') await composer.current.retryLastSend()
      else expect(await composer.current.blockAnswerInteraction.send(request)).toEqual({ ok: true })
    })
    expect(executions).toBe(2)
    const readKey = (index: number) => mocks.openChatStream.mock.calls[index]?.[2] as string
    expect(readKey(1)).not.toBe(readKey(0))
    expect(order.slice(0, 12)).toEqual(['send', ...Array.from({ length: 10 }, () => 'refetch'), 'send'])
    expect(useChatStore.getState().messages.filter(message => message.role === 'user')).toHaveLength(1)
    expect(useChatStore.getState().messages.some(message => message.content === 'Recovered reply.')).toBe(true)
  })

  it.each([
    ['message', 'message'], ['message', 'block answer'],
    ['block answer', 'message'], ['block answer', 'block answer'],
  ] as const)('holds the account reconciliation fence from %s through a fresh %s', async (initial, next) => {
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(frame('{"type":"error","status":503,"error":"Interrupted","code":"CHAT_TURN_INTERRUPTED"}')))
    const reads = watchReads(...RECONCILED_KEYS)
    reads.mockRejectedValue(new Error('Refetch unavailable'))
    const composer = await renderComposer()
    const request = { kind: 'choice' as const, answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: ['Evening'] }
    await TestRenderer.act(async () => {
      if (initial === 'message') await composer.current.sendMessage('Plan my morning')
      else await composer.current.blockAnswerInteraction.send(request)
    })
    mocks.openChatStream.mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))))
    const submit = async () => {
      if (next === 'message') await composer.current.sendMessage('A fresh message')
      else await composer.current.blockAnswerInteraction.send({ ...request, answer: { ...request.answer, selectedIds: ['morning'] }, labels: ['Morning'] })
    }
    await TestRenderer.act(submit)
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    expect(reads).toHaveBeenCalledTimes(20)
    reads.mockResolvedValue()
    await TestRenderer.act(submit)
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    expect(reads).toHaveBeenCalledTimes(next === 'message' ? 30 : 31)
    await TestRenderer.act(async () => { await composer.current.sendMessage('After reconciliation') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(3)
    expect(reads).toHaveBeenCalledTimes(next === 'message' ? 30 : 31)
  })


  it('clears pending reconciliation when the account is replaced', async () => {
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(frame('{"type":"error","status":503,"error":"Interrupted","code":"CHAT_TURN_INTERRUPTED"}')))
    const reads = watchReads(...RECONCILED_KEYS)
    reads.mockRejectedValue(new Error('Refetch unavailable'))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Original account') })
    await TestRenderer.act(() => { advanceAccountGeneration() })
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => { await composer.current.sendMessage('Replacement account') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    expect(reads).toHaveBeenCalledTimes(10)
  })

  it('resends a dropped turn with the same key and payload and replaces one reply', async () => {
    const replay = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(frame('{"type":"started","turnId":"fe4a8c19-9c97-481a-882d-ed7dea936ec0","state":"running","replayed":false}'), frame('{"type":"delta","text":"Partial"}')))
      .mockResolvedValueOnce(replay.response)
    const composer = await renderComposer()
    let sending!: Promise<void>
    await TestRenderer.act(() => { sending = composer.current.sendMessage('Plan my morning') })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledTimes(2))
    const draft = useChatStore.getState().messages.find(message => message.role === 'ai')
    expect(draft?.content).toBe('Partial')
    await TestRenderer.act(async () => {
      replay.enqueue(frame('{"type":"started","turnId":"fe4a8c19-9c97-481a-882d-ed7dea936ec0","state":"completed","replayed":true}'))
      replay.enqueue(finalFrame(makeChatResponse({ aiMessage: 'Recovered' })))
      replay.close()
      await sending
    })
    expect(useChatStore.getState().messages.find(message => message.role === 'ai')?.id).toBe(draft?.id)
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    const first = mocks.openChatStream.mock.calls[0]
    const second = mocks.openChatStream.mock.calls[1]
    expect(first?.[2]).toBeTruthy()
    expect(second?.[2]).toBe(first?.[2])
    expect(second?.[0]).toBe(first?.[0])
    expect(useChatStore.getState().messages.filter(message => message.role === 'ai')).toEqual([
      expect.objectContaining({ content: 'Recovered' }),
    ])
  })

  it.each(['en', 'pt-BR'] as const)('shows one daily boundary with its renewal in %s', async (locale) => {
    mocks.locale = locale
    await i18n.changeLanguage(locale)
    mocks.translate = i18n.t.bind(i18n)
    mocks.state.profile = createMockProfile({ aiMessagesUsed: 5, aiMessagesLimit: 5 })
    const composer = await renderComposer()
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = TestRenderer.create(<ShellComposer {...composer.current.composerProps} />); mountedTrees.push(tree) })
    const texts = visibleMessageTexts(tree)
    const notice = i18n.t('shell.composer.limit.reason', { allowance: 5 })
    expect(texts.filter(text => text === notice)).toHaveLength(1)
    expect(notice).not.toContain(locale === 'en' ? 'midnight' : 'meia-noite')
    expect(texts.filter(text => text === i18n.t('shell.composer.limit.renewal'))).toHaveLength(1)
    expect(texts).not.toContain(i18n.t('shell.composer.usage', { used: 5, limit: 5 }))
    expect(texts).not.toContain(i18n.t('shell.composer.limit.exhausted'))
  })

  it.each([[0, 5, false], [2, 5, false], [3, 5, true], [4, 5, true], [5, 5, false], [47, 50, false], [48, 50, true], [49, 50, true], [50, 50, false]] as const)('shows the daily counter at %i of %i only near capacity', async (used, limit, visible) => {
    mocks.state.profile = createMockProfile({ aiMessagesUsed: used, aiMessagesLimit: limit })
    const composer = await renderComposer()
    expect(Boolean(composer.current.composerProps.usageMessage)).toBe(visible)
    if (visible) expect(composer.current.composerProps.usageMessage).toContain('shell.composer.usage')
    expect(Boolean(composer.current.composerProps.renewalHint)).toBe(visible || used === limit)
    if (used === limit) {
      expect(composer.current.composerProps.state).toBe('atLimit')
      expect(composer.current.composerProps.suggestions).toHaveLength(0)
    }
  })

  it('keeps the pending reply indicator static under reduced motion', async () => {
    const listeners = new Set<(enabled: boolean) => void>()
    const subscription = vi.spyOn(TestAccessibilityInfo, 'addEventListener').mockImplementation((event, listener) => {
      if (event === 'reduceMotionChanged') listeners.add(listener)
      return { remove: () => { listeners.delete(listener) } }
    })
    onTestFinished(() => subscription.mockRestore())
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    onTestFinished(() => stream.close())
    const tree = await renderConversationHarness()
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Plan my morning'))
    await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    TestRenderer.act(() => { for (const listener of listeners) listener(true) })
    const pending = tree.root.findAll((node: { type: unknown; props: { testID?: string } }) => node.type === 'View' && node.props.testID === 'astra-pending')
    expect(pending).toHaveLength(1)
    expect(pending[0].findAll((node: { type: unknown }) => node.type === Animated.View)).toHaveLength(0)
    expect(pending[0].props.importantForAccessibility).toBe('no-hide-descendants')
  })

  it.each(['drop', 'incomplete'])('makes a %s turn retryable with its original key', async (outcome) => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const composer = await renderComposer()
    let sending!: Promise<void>
    await TestRenderer.act(async () => { sending = composer.current.sendMessage('Plan'); await Promise.resolve() })
    await TestRenderer.act(async () => { stream.enqueue(frame('{"type":"started"}')); stream.enqueue(frame('{"type":"delta","text":"Partial"}')); await Promise.resolve() })
    expect(useChatStore.getState().messages.find(message => message.role === 'ai')?.content).toBe('Partial')
    await TestRenderer.act(async () => { if (outcome === 'drop') stream.fail(new TypeError('network connection lost')); else stream.close(); await sending })
    expect(composer.current.sendError).toBe('chat.sendError')
    expect(composer.current.canRetryLastSend).toBe(true)
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => { await composer.current.retryLastSend() })
    const keys = mocks.openChatStream.mock.calls.map(([, , key]) => key)
    expect(keys).toHaveLength(3)
    expect(keys[0]).toBeTruthy()
    expect(new Set(keys).size).toBe(1)
    expect(composer.current.sendError).toBeNull()
  })

  it('keeps a multi-byte character whole across network chunks', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    const composer = await renderComposer()
    let sending!: Promise<void>
    await TestRenderer.act(async () => { sending = composer.current.sendMessage('Plan'); await Promise.resolve() })
    const text = 'ação 🪐'
    const bytes = new TextEncoder().encode(frame(JSON.stringify({ type: 'delta', text })))
    const split = bytes.indexOf(0xc3) + 1
    await TestRenderer.act(async () => { stream.enqueueBytes(bytes.slice(0, split)); await Promise.resolve() })
    await TestRenderer.act(async () => { stream.enqueueBytes(bytes.slice(split)); await Promise.resolve() })
    expect(useChatStore.getState().messages.find(message => message.role === 'ai')?.content).toBe(text)
    await TestRenderer.act(async () => { stream.enqueue(finalFrame(makeChatResponse({ aiMessage: text }))); stream.close(); await sending })
    expect(composer.current.sendError).toBeNull()
  })

  it.each(['text', 'tool', 'error', 'block', 'cancel', 'limit', 'limit-notice', 'drop', 'incomplete'])('replaces the pending reply indicator on %s', async (arrival) => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const tree = await renderConversationHarness()
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Plan my morning'))
    await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    onTestFinished(() => { if (!['cancel', 'drop', 'incomplete'].includes(arrival)) stream.close() })
    const pending = () => tree.root.findAll((node: { type: unknown; props: { testID?: string } }) => typeof node.type === 'string' && node.props.testID === 'astra-pending')
    expect(pending()).toHaveLength(1)
    expect(tree.root.findByType('FlatList').props.accessibilityState).toEqual({ busy: true })
    await TestRenderer.act(async () => {
      if (arrival === 'limit-notice') {
        mocks.state.profile = createMockProfile({ hasProAccess: false, aiMessagesUsed: 5, aiMessagesLimit: 5 })
        tree.update(<ComposerConversationHarness />)
      }
      if (arrival === 'text') stream.enqueue(frame('{"type":"delta","text":"Start with water"}'))
      if (arrival === 'tool') stream.enqueue(frame('{"type":"step","domain":"habits","access":"read"}'))
      if (arrival === 'error') stream.enqueue(frame('{"type":"error","error":"Could not reply","status":500}'))
      if (arrival === 'limit') stream.enqueue(frame('{"type":"error","error":"Limit reached","status":403}'))
      if (arrival === 'block') stream.enqueue(finalFrame(makeChatResponse({ aiMessage: '', habitList: { scope: 'today', items: [] } })))
      if (arrival === 'cancel') stream.fail(new DOMException('Cancelled', 'AbortError'))
      if (arrival === 'drop' || arrival === 'incomplete') {
        stream.enqueue(frame('{"type":"started"}'))
        stream.enqueue(frame('{"type":"delta","text":"Partial"}'))
        await Promise.resolve()
        if (arrival === 'drop') stream.fail(new TypeError('network connection lost'))
        else stream.close()
      }
      await Promise.resolve()
    })
    expect(pending()).toHaveLength(arrival === 'text' ? 1 : 0)
    if (arrival === 'text') expect(visibleMessageTexts(tree)).not.toContain('Start with water')
    if (arrival === 'tool') expect(visibleMessageTexts(tree)).toContain('chat.trace.habits.read')
    if (arrival === 'error' || arrival === 'drop' || arrival === 'incomplete') {
      expect(visibleMessageTexts(tree)).toContain('chat.sendError')
      expect(visibleMessageTexts(tree)).not.toContain('chat.aiError')
      expect(visibleMessageTexts(tree)).not.toContain('Partial')
    }
    if (arrival === 'drop' || arrival === 'incomplete') {
      mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
      const retry = tree.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && node.props.accessibilityLabel === 'shell.composer.retry')[0]
      await TestRenderer.act(async () => { retry.props.onPress(); await Promise.resolve() })
      expect(mocks.openChatStream).toHaveBeenCalledTimes(3)
      const keys = mocks.openChatStream.mock.calls.map(([, , key]) => key)
      expect(keys[0]).toBeTruthy()
      expect(new Set(keys).size).toBe(1)
    }
  })

  it('opens the conversation for a shell typed send with the message and streaming answer in its list', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const focus = vi.fn()
    __setFocusImpl(focus)
    const tree = await renderConversationHarness()
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Plan my morning'))
    await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).toContain('Plan my morning')
    expect(tree.root.findAll((node: { type: unknown; props: { testID?: string } }) => node.type === 'View' && node.props.testID === 'shell-conversation')).toHaveLength(1)
    expect(inputHosts(tree)).toHaveLength(1)
    expect(focus).toHaveBeenCalledWith(expect.objectContaining({ editable: true }))
    await TestRenderer.act(async () => { stream.enqueue(frame('{"type":"delta","text":"Start with water"}')); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).toContain('Plan my morning')
    expect(visibleMessageTexts(tree)).not.toContain('Start with water')
    const list = tree.root.findByType('FlatList')
    expect(list.props.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'user', content: 'Plan my morning' }),
      expect.objectContaining({ role: 'ai', content: 'Start with water' }),
    ]))
    await TestRenderer.act(async () => { stream.enqueue(finalFrame(makeChatResponse())); stream.close(); await Promise.resolve() })
  })

  it('does not reclaim native focus after the person leaves the composer during a streamed send', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const focus = vi.fn()
    __setFocusImpl(focus)
    const tree = await renderConversationHarness()
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Plan my morning'))
    await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    const closeButton = tree.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && node.props.accessibilityLabel === 'common.closeConversation')[0]
    TestRenderer.act(() => { __setTouchMode(false); __focusHost(closeButton.props.__nativeTag) })
    expect(__getFocusedNativeTag()).toBe(closeButton.props.__nativeTag)
    focus.mockClear()
    await TestRenderer.act(async () => { stream.enqueue(finalFrame(makeChatResponse())); stream.close(); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).toContain('Hi there')
    expect(focus).not.toHaveBeenCalled()
    expect(__getFocusedNativeTag()).toBe(closeButton.props.__nativeTag)
  })

  it.each([true, false])('keeps native input focus during streaming (touch mode: %s)', async (inTouchMode) => {
    __setTouchMode(inTouchMode)
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const focus = vi.fn()
    __setFocusImpl(focus)
    const tree = await renderConversationHarness()
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Plan my morning'))
    await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    const composer = visibleComposerRoot(tree).findAll((node: { type: unknown; props: { testID?: string } }) => node.type === 'View' && node.props.testID === 'composer-sending')[0]
    expect(composer).toBeDefined()
    expect(__getFocusedNativeTag()).toBe(inputHosts(tree)[0].props.__nativeTag)
    expect(inputHosts(tree)[0].props.editable).toBe(true)
    focus.mockClear()
    await TestRenderer.act(async () => { stream.enqueue(finalFrame(makeChatResponse())); stream.close(); await Promise.resolve() })
    expect(focus).not.toHaveBeenCalled()
    expect(__getFocusedNativeTag()).toBe(inputHosts(tree)[0].props.__nativeTag)
    expect(inputHosts(tree)).toHaveLength(1)
  })

  it.each([false, true])('retains composer focus after a native submission with queued=%s', async (queued) => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    useUIStore.getState().setAstraConversationOpen(true)
    const tree = await renderConversationHarness()
    onTestFinished(() => stream.close())
    if (queued) {
      TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Running message'))
      await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    }
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Next message'))
    const send = visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) =>
      node.type === 'Pressable' && node.props.accessibilityLabel === (queued ? 'shell.composer.queue.add' : 'shell.composer.send'))[0]
    const tag = send.props.__nativeTag
    TestRenderer.act(() => { __setTouchMode(false); __focusHost(tag) })
    expect(__getFocusedNativeTag()).toBe(tag)
    await TestRenderer.act(async () => { send.props.onPress(); await Promise.resolve() })
    expect(inputHosts(tree)[0].props.value).toBe('')
    const primary = visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) =>
      node.type === 'Pressable' && node.props.accessibilityLabel === 'shell.composer.voice.start')[0]
    expect(__getFocusedNativeTag()).toBe(inputHosts(tree)[0].props.__nativeTag)
    expect(primary.props.__nativeTag).toBe(tag)
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(queued ? ['Next message'] : [])
  })

  it.each(['', 'Existing draft'])('draws a moment page with no field and no voice control at the limit, and keeps the draft %j', async (draft) => {
    mocks.state.profile = createMockProfile({ hasProAccess: false, aiMessagesUsed: 5, aiMessagesLimit: 5 })
    useChatStore.setState({ draft, draftHydrated: true })
    useUIStore.getState().setAstraConversationOpen(true)
    const tree = await renderConversationHarness()
    const controls = (...labels: string[]) => visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) =>
      node.type === 'Pressable' && labels.includes(node.props.accessibilityLabel ?? ''))
    const links = () => visibleComposerRoot(tree).findAll((node: { props: { href?: string } }) => typeof node.props.href === 'string').map((node: { props: { href: string } }) => node.props.href)
    expect(inputHosts(tree)).toHaveLength(0)
    expect(controls('shell.composer.voice.start', 'shell.composer.voice.stop', 'shell.composer.send', 'shell.composer.actions')).toHaveLength(0)
    expect(visibleMessageTexts(tree)).toContain('chat.limit.title')
    expect(links()).toEqual(['/upgrade', '/'])
    TestRenderer.act(() => { mocks.state.isRecording = true })
    await TestRenderer.act(() => tree.update(<ComposerConversationHarness />))
    expect(controls('shell.composer.voice.stop')).toHaveLength(0)
    expect(useChatStore.getState().draft).toBe(draft)
    expect(mocks.openChatStream).not.toHaveBeenCalled()
  })

  it('does not move native focus off the voice stop control when recording starts', async () => {
    const focus = vi.fn()
    __setFocusImpl(focus)
    const tree = await renderConversationHarness()
    TestRenderer.act(() => inputHosts(tree)[0].props.onFocus())
    const voiceButton = visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && node.props.accessibilityLabel === 'shell.composer.voice.start')[0]
    const voiceTag = voiceButton.props.__nativeTag
    TestRenderer.act(() => { __setTouchMode(false); __focusHost(voiceTag) })
    expect(__getFocusedNativeTag()).toBe(voiceTag)
    focus.mockClear()
    mocks.state.isRecording = true
    await TestRenderer.act(async () => { tree.update(<ComposerConversationHarness />); await Promise.resolve() })
    const stopButtons = visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && node.props.accessibilityLabel === 'shell.composer.voice.stop')
    expect(stopButtons).toHaveLength(1)
    expect(focus).not.toHaveBeenCalled()
    expect(stopButtons[0].props.__nativeTag).toBe(voiceTag)
    expect(__getFocusedNativeTag()).toBe(stopButtons[0].props.__nativeTag)
  })

  it('opens on shell field focus and carries every draft edit into the sole conversation input', async () => {
    useChatStore.setState({ draft: 'Already typed' })
    const focus = vi.fn()
    __setFocusImpl(focus)
    const tree = await renderConversationHarness()
    TestRenderer.act(() => inputHosts(tree)[0].props.onFocus())
    expect(tree.root.findAll((node: { type: unknown; props: { testID?: string } }) => node.type === 'View' && node.props.testID === 'shell-conversation')).toHaveLength(1)
    expect(inputHosts(tree)).toHaveLength(1)
    expect(inputHosts(tree)[0].props.value).toBe('Already typed')
    expect(focus).toHaveBeenCalledWith(expect.objectContaining({ value: 'Already typed' }))
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Already typed and continued'))
    expect(useChatStore.getState().draft).toBe('Already typed and continued')
  })

  it('keeps chip sends in the conversation with focus in its only composer', async () => {
    mocks.state.profile = createMockProfile()
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const focus = vi.fn()
    __setFocusImpl(focus)
    const tree = await renderConversationHarness()
    const group = tree.root.findByProps({ accessibilityLabel: 'shell.composer.suggestionsLabel' })
    const chip = group.findAll((node: { type: unknown }) => node.type === 'Pressable')[0]
    await TestRenderer.act(async () => { chip.props.onPress(); await Promise.resolve() })
    expect(inputHosts(tree)).toHaveLength(1)
    expect(focus).toHaveBeenCalled()
    expect(visibleMessageTexts(tree)).toContain('Hi there')
    expect(tree.root.findByType('FlatList').props.data).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'ai', content: 'Hi there' })]))
  })

  it('keeps voice failures and settings recovery visible in the dock without losing the draft', async () => {
    useChatStore.setState({ draft: 'Keep my draft', draftHydrated: true })
    const openSettings = vi.spyOn(Linking, 'openSettings')
    const tree = await renderConversationHarness()
    mocks.state.speechError = 'speech.micDenied'
    await TestRenderer.act(async () => { tree.update(<ComposerConversationHarness />); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).toContain('speech.micDenied')
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(inputHosts(tree)[0].props.value).toBe('Keep my draft')
    const recovery = tree.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && node.props.accessibilityLabel === 'common.openSettings')
    expect(recovery).toHaveLength(1)
    expect(pressableStyle(recovery[0], false).minHeight).toBeGreaterThanOrEqual(48)
    TestRenderer.act(() => recovery[0].props.onPress())
    expect(openSettings).toHaveBeenCalledOnce()
    await TestRenderer.act(async () => { tree.update(<ComposerConversationHarness />); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).toContain('speech.micDenied')
    mocks.state.speechError = null
    mocks.state.isRecording = true
    await TestRenderer.act(async () => { tree.update(<ComposerConversationHarness />); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).not.toContain('speech.micDenied')
    expect(visibleMessageTexts(tree)).not.toContain('common.openSettings')
    expect(visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && node.props.accessibilityLabel === 'shell.composer.voice.stop')).toHaveLength(1)
    mocks.state.isRecording = false
    mocks.state.isTranscribing = true
    await TestRenderer.act(async () => { tree.update(<ComposerConversationHarness />); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).not.toContain('speech.micDenied')
    mocks.state.isTranscribing = false
    mocks.state.transcript = 'Voice recovered'
    await TestRenderer.act(async () => { tree.update(<ComposerConversationHarness />); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).not.toContain('speech.micDenied')
    expect(inputHosts(tree)[0].props.value).toBe('Keep my draft Voice recovered')
  })

  it.each(['speech.noSpeech', 'errors.api.transcriptionFailed', 'speech.micDenied'])('shows the failed send error with Retry after an earlier %s, and a later speech error over it', async (speechMessage) => {
    const composer = await renderComposer()
    mocks.state.speechError = speechMessage
    await TestRenderer.act(async () => { composer.rerender(); await Promise.resolve() })
    expect(composer.current.composerProps.errorMessage).toBe(speechMessage)
    TestRenderer.act(() => { composer.current.setInput('Plan my morning') })
    mocks.openChatStream.mockRejectedValueOnce(new Error('network unavailable'))
    await TestRenderer.act(async () => { await composer.current.sendMessage() })
    expect(useChatStore.getState().messages.find(message => message.role === 'user')?.content).toBe('Plan my morning')
    expect(composer.current.composerProps.errorMessage).toBe('chat.sendError')
    expect(composer.current.composerProps.errorRecovery).toBeUndefined()
    expect(composer.current.composerProps.onRetry).toBeDefined()
    mocks.state.speechError = speechMessage
    await TestRenderer.act(async () => { composer.rerender(); await Promise.resolve() })
    expect(composer.current.composerProps.errorMessage).toBe(speechMessage)
    expect(composer.current.composerProps.errorRecovery?.label).toBe(speechMessage === 'speech.micDenied' ? 'common.openSettings' : undefined)
    expect(composer.current.composerProps.onRetry).toBeDefined()
  })

  it.each(['transport', 'attachment'] as const)('preserves a %s error through speech denial and recovery', async (producer) => {
    const composer = await renderComposer()
    if (producer === 'transport') {
      mocks.openChatStream.mockRejectedValueOnce(new Error('network unavailable'))
      await TestRenderer.act(async () => { await composer.current.sendMessage('Plan my morning') })
    } else {
      mocks.getDocumentAsync.mockResolvedValue({ canceled: false, assets: [documentPickerAsset({ size: 21 * 1024 * 1024 })] })
      await TestRenderer.act(async () => { composer.current.composerProps.onAttachFile?.(); await Promise.resolve() })
    }
    const originalError = composer.current.composerProps.errorMessage
    expect(originalError).toBeTruthy()
    mocks.state.speechError = 'speech.micDenied'
    await TestRenderer.act(async () => { composer.rerender(); await Promise.resolve() })
    expect(composer.current.composerProps.errorMessage).toBe('speech.micDenied')
    mocks.state.speechError = null
    mocks.state.isRecording = true
    composer.rerender()
    expect(composer.current.composerProps.errorMessage).toBe(originalError)
    expect(composer.current.composerProps.errorRecovery).toBeUndefined()
    mocks.state.isRecording = false
    mocks.state.transcript = 'Voice recovered'
    composer.rerender()
    expect(composer.current.composerProps.errorMessage).toBe(originalError)
  })

  it('offers one retry action in the owning conversation after a transport failure', async () => {
    mocks.openChatStream.mockRejectedValueOnce(new Error('network unavailable')).mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    const tree = await renderConversationHarness()
    const draft = '  Plan my morning\n  '
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText(draft))
    await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    expect(visibleMessageTexts(tree)).toContain('chat.sendError')
    expect(inputHosts(tree)[0].props.value).toBe(draft)
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    const retryActions = () => visibleComposerRoot(tree).findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) =>
      node.type === 'Pressable' && node.props.accessibilityLabel === 'shell.composer.retry')
    const retries = retryActions()
    expect(retries).toHaveLength(1)
    expect(retries[0].findAllByType('Text')).toHaveLength(0)
    await TestRenderer.act(async () => { retries[0].props.onPress(); await Promise.resolve() })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(3)
    expect(visibleMessageTexts(tree)).toContain('Hi there')
    expect(visibleMessageTexts(tree)).not.toContain('chat.sendError')
    expect(retryActions()).toHaveLength(0)
  })

  it('opens the conversation when sending a finished voice transcript', async () => {
    mocks.state.isRecording = true
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    mocks.state.isRecording = false
    mocks.state.transcript = 'Voice request'
    composer.rerender()
    await TestRenderer.act(async () => { composer.current.composerProps.onSend(); await Promise.resolve() })
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    expect(useChatStore.getState().messages[0]?.content).toBe('Voice request')
  })

  it('retains a selected offer through a started event and a concurrency refusal', async () => {
    useChatStore.setState({ conversationId: null, dismissedOfferKeys: [] })
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    const composer = await renderComposer()
    let sending!: Promise<void>
    await TestRenderer.act(async () => { sending = composer.current.sendMessage('Suggest a reminder', { selectedOfferKey: 'read:reminder' }); await Promise.resolve() })
    const beforeStarted = [...useChatStore.getState().dismissedOfferKeys]
    await TestRenderer.act(async () => { stream.enqueue(frame('{"type":"started","turnId":"fe4a8c19-9c97-481a-882d-ed7dea936ec0","state":"running","replayed":false}')); await Promise.resolve() })
    const afterStarted = [...useChatStore.getState().dismissedOfferKeys]
    await TestRenderer.act(async () => { stream.enqueue(frame('{"type":"error","status":429,"error":"Too many requests","code":"RATE_LIMITED"}')); stream.close(); await sending })
    expect({ beforeStarted, afterStarted, afterRefusal: useChatStore.getState().dismissedOfferKeys }).toEqual({ beforeStarted: [], afterStarted: [], afterRefusal: [] })
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => { await composer.current.sendMessage('Suggest a reminder', { selectedOfferKey: 'read:reminder' }) })
    expect(useChatStore.getState().dismissedOfferKeys).toEqual(['read:reminder'])
  })

  it('negotiates offers and sends the selected key only with that request', async () => {
    useChatStore.setState({ conversationId: null, dismissedOfferKeys: ['dismissed'] })
    mocks.openChatStream.mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Suggest a reminder', { selectedOfferKey: 'read:reminder' }) })
    const form = mocks.openChatStream.mock.calls[0]![0] as { get(name: string): string | null }
    const first = JSON.parse(form.get('clientContext') as string)
    expect(first).toMatchObject({ supportsProactiveOffers: true, supportsParts: true, supportsPendingOperationChanges: true, selectedOfferKey: 'read:reminder', dismissedOfferKeys: ['dismissed'] })
    expect(first.conversationId).toBe(useChatStore.getState().conversationId)
    await TestRenderer.act(async () => { await composer.current.sendMessage('Another question') })
    const nextForm = mocks.openChatStream.mock.calls[1]![0] as { get(name: string): string | null }
    const next = JSON.parse(nextForm.get('clientContext') as string)
    expect(next.conversationId).toBe(first.conversationId)
    expect(next).not.toHaveProperty('selectedOfferKey')
  })

  it('sends the profile clock preference to Astra', async () => {
    mocks.state.profile = createMockProfile({ uses24HourClock: true })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('Hello') })
    const formData = mocks.openChatStream.mock.calls[0]?.[0] as { get(name: string): string | null }
    const context = JSON.parse(formData.get('clientContext') as string)
    expect(context.timeFormat).toBe('24h')
  })

  it.each(['en', 'pt-BR'] as const)('forwards the %s Smaller baseline only on that tap', async locale => {
    await i18n.changeLanguage(locale)
    const card = makeOneSmallStepCard(locale)
    card.actions[0]!.previousStep = card.suggestion
    useChatStore.setState({ messages: [makeHeldHabitMessage({ content: '', pendingOperations: [],
      parts: [{ type: 'block', kind: 'oneSmallStep', block: card }] })] })
    useUIStore.getState().setAstraConversationOpen(true)
    mocks.openChatStream.mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))))
    const tree = await renderConversationHarness()
    const smaller = tree.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) =>
      typeof node.type === 'string' && node.props.accessibilityLabel === card.actions[0]!.label)[0]
    await TestRenderer.act(async () => { await smaller.props.onPress() })
    const form = mocks.openChatStream.mock.calls[0]?.[0] as { get(name: string): string | null }
    expect(form.get('message')).toBe(card.actions[0]!.message)
    expect(JSON.parse(form.get('clientContext') as string)).toMatchObject({ supportsStartingStepContext: true,
      previousStartingStep: card.actions[0]!.previousStep })
    TestRenderer.act(() => inputHosts(tree)[0].props.onChangeText('Another question'))
    await TestRenderer.act(async () => { inputHosts(tree)[0].props.onSubmitEditing(); await Promise.resolve() })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    const next = mocks.openChatStream.mock.calls[1]?.[0] as { get(name: string): string | null }
    expect(next.get('message')).toBe('Another question')
    expect(JSON.parse(next.get('clientContext') as string)).not.toHaveProperty('previousStartingStep')
  })


  it.each(makeOneSmallStepCard().actions)('sends the complete $id request with current history and no confirmation token', async action => {
    const card = makeOneSmallStepCard()
    useChatStore.setState({ messages: [
      makeHeldHabitMessage({ id: 'request', role: 'user', content: 'Help me start reading', pendingOperations: [] }),
      makeHeldHabitMessage({ id: 'step', content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'oneSmallStep', block: card }] }),
    ] })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage(action.message) })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    const formData = mocks.openChatStream.mock.calls[0]?.[0] as { get(name: string): string | null }
    expect(formData.get('message')).toBe(action.message)
    expect(formData.get('confirmationToken')).toBeNull()
    expect(formData.get('blockAnswer')).toBeNull()
    const history = JSON.parse(formData.get('history') as string)
    expect(history).toContainEqual({ role: 'user', content: 'Help me start reading' })
    expect(history).toContainEqual({ role: 'assistant', content: JSON.stringify([{ kind: 'oneSmallStep', block: card }]) })
    expect(JSON.parse(formData.get('clientContext') as string).partKinds).toContain('oneSmallStep')
    expect(JSON.parse(formData.get('clientContext') as string)).not.toHaveProperty('previousStartingStep')
  })

  it('keeps tool steps and follow-ups on the final answer and marks a chip send', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(
      frame('{"type":"step","domain":"habits","access":"read"}'),
      frame('{"type":"step","domain":"goals","access":"write"}'),
      finalFrame(makeChatResponse({ followUps: ['Check goals', 'Review habits'] })),
    ))
    const composer = await renderComposer()
    mocks.getDocumentAsync.mockResolvedValue({ canceled: false, assets: [documentPickerAsset()] })
    mocks.readFileText.mockResolvedValue('Keep this file')
    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledOnce())
    })
    TestRenderer.act(() => composer.current.setInput('Keep this draft'))
    await TestRenderer.act(async () => { await composer.current.sendMessage('Check goals', 'followUp') })
    const answer = useChatStore.getState().messages.at(-1)
    expect(answer?.toolSteps).toEqual([
      { domain: 'habits', access: 'read' }, { domain: 'goals', access: 'write' },
    ])
    expect(answer?.followUps).toEqual(['Check goals', 'Review habits'])
    const formData = mocks.openChatStream.mock.calls[0]?.[0] as { get(name: string): string | null }
    expect(formData.get('message')).toBe('Check goals')
    expect(formData.get('image')).toBeNull()
    expect(composer.current.input).toBe('Keep this draft')
    expect(composer.current.selectedTextFile?.name).toBe('notes.txt')
    const context = JSON.parse(formData.get('clientContext') as string)
    expect(context).toMatchObject({ messageOrigin: 'followUp', supportsHabitListDoneStatus: true, supportsPendingOperationChanges: true, supportsToolSteps: true, supportsFollowUps: true })
  })


  it('keeps three waiting prompts in order, refuses a fourth, removes one and drains after success', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response).mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))))
    const composer = await renderComposer()
    let firstSend!: Promise<void>
    await TestRenderer.act(() => { firstSend = composer.current.sendMessage('running') })
    for (const message of ['first queued', 'second queued', 'third queued']) {
      await TestRenderer.act(() => { composer.current.setInput(message) })
      await TestRenderer.act(async () => { await composer.current.sendMessage() })
    }
    await TestRenderer.act(() => { composer.current.setInput('fourth queued') })
    await TestRenderer.act(async () => { await composer.current.sendMessage() })
    expect(composer.current.sendError).toBe('shell.composer.queue.full')
    expect(composer.current.input).toBe('fourth queued')
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(['first queued', 'second queued', 'third queued'])
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    await TestRenderer.act(() => { composer.current.composerProps.queue!.onRemove(useChatStore.getState().queuedPrompts[1]!.id) })
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(['first queued', 'third queued'])
    await TestRenderer.act(() => { useUIStore.getState().setAstraConversationOpen(false); useUIStore.getState().setAstraConversationOpen(true) })
    expect(composer.current.composerProps.queue!.items).toHaveLength(2)
    await TestRenderer.act(async () => { stream.enqueue(finalFrame(makeChatResponse({ aiMessage: 'Running reply finished' }))); stream.close(); await firstSend })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledTimes(3))
    await vi.waitFor(() => expect(composer.current.isSending).toBe(false))
    expect(useChatStore.getState().messages.filter(message => message.role === 'user').map(message => message.content)).toEqual(['running', 'first queued', 'third queued'])
    expect(composer.current.input).toBe('fourth queued')
    expect(useChatStore.getState().queuedPrompts).toEqual([])
  })

  it('pauses after failure, retains the newer draft and sends retained rows only when requested', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response).mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))))
    const composer = await renderComposer()
    let firstSend!: Promise<void>
    await TestRenderer.act(() => { composer.current.setInput('running') })
    await TestRenderer.act(() => { firstSend = composer.current.sendMessage() })
    await TestRenderer.act(async () => { await composer.current.sendMessage('waiting one'); await composer.current.sendMessage('waiting two'); composer.current.setInput('newer draft') })
    await TestRenderer.act(async () => { stream.enqueue(frame('{"type":"error","error":"Reply failed","status":500}')); stream.close(); await firstSend })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    expect(composer.current.input).toBe('newer draft')
    expect(useChatStore.getState()).toMatchObject({ queuePaused: true, queueReady: false })
    expect(composer.current.composerProps.queue!.items).toHaveLength(2)
    await TestRenderer.act(() => { composer.current.composerProps.queue!.onSend(useChatStore.getState().queuedPrompts[0]!.id) })
    await vi.waitFor(() => expect(composer.current.isSending).toBe(false))
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(['waiting two'])
    expect(useChatStore.getState().queuePaused).toBe(true)
  })

  it.each(['final', 'free final', 'error'] as const)('settles a stopped reply from its one open stream for %s', async terminal => {
    seedProfile({ aiMessagesUsed: 2, aiMessagesLimit: 5 })
    const reads = watchReads(profileKeys.detail(), habitKeys.all, goalKeys.all, habitKeys.lists(), goalKeys.lists())
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    const composer = await renderComposer()
    let firstSend!: Promise<void>
    await TestRenderer.act(() => { firstSend = composer.current.sendMessage('running') })
    await TestRenderer.act(async () => { await vi.dynamicImportSettled() })
    await TestRenderer.act(async () => { await composer.current.sendMessage('waiting') })
    await TestRenderer.act(async () => {
      composer.current.composerProps.replyControl!.onStop()
      await Promise.resolve()
    })
    expect(useChatStore.getState()).toMatchObject({ replyActive: false, queuePaused: true, isTyping: false })
    expect(composer.current.isSending).toBe(false)
    expect((mocks.openChatStream.mock.calls[0]![1] as AbortSignal).aborted).toBe(false)
    await TestRenderer.act(async () => {
      stream.enqueue(frame('{"type":"delta","text":"Hidden text"}'))
      stream.enqueue(frame('{"type":"step","domain":"habits","access":"write"}'))
      stream.enqueue(terminal === 'error'
        ? frame('{"type":"error","error":"Interrupted","status":503,"code":"CHAT_TURN_INTERRUPTED"}')
        : finalFrame(makeChatResponse({
          aiMessage: 'Hidden final text', messageAllowanceConsumed: terminal === 'final',
          actions: [{ type: 'CreateHabit', status: 'Success' }, { type: 'CreateGoal', status: 'Success' }],
          operations: [{ operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low', confirmationRequirement: 'None', status: 'Succeeded' }],
        })))
      stream.close()
      await firstSend
    })
    expect(messagesUsed()).toBe(terminal === 'final' ? 3 : 2)
    expect(reads).toHaveBeenCalledWith(terminal === 'error' ? habitKeys.all : habitKeys.lists())
    expect(reads).toHaveBeenCalledWith(terminal === 'error' ? goalKeys.all : goalKeys.lists())
    if (terminal !== 'error') expect(reads).toHaveBeenCalledWith(profileKeys.detail())
    expect(useChatStore.getState()).toMatchObject({ replyActive: false, queuePaused: true, queueReady: false, streamingMessageId: null })
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(['waiting'])
    expect(composer.current.sendError).toBeNull()
    expect(composer.current.activeSteps).toEqual([])
    expect(useChatStore.getState().messages.filter(message => message.role === 'ai').map(message => message.content)).toEqual(['shell.composer.queue.stopped'])
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
  })

  it('retains the stopped turn key for retry when its open stream disconnects after the stop', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
      .mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    seedProfile({ aiMessagesUsed: 2 })
    const composer = await renderComposer()
    let firstSend!: Promise<void>
    await TestRenderer.act(() => { firstSend = composer.current.sendMessage('running') })
    await TestRenderer.act(async () => { await vi.dynamicImportSettled() })
    await TestRenderer.act(async () => { await composer.current.sendMessage('waiting') })
    await TestRenderer.act(async () => {
      composer.current.composerProps.replyControl!.onStop()
      stream.fail(new TypeError('Disconnected after stop'))
      await firstSend
    })
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
    expect(composer.current.canRetryLastSend).toBe(true)
    expect(composer.current.sendError).toBeNull()
    expect(useChatStore.getState().queuePaused).toBe(true)
    await TestRenderer.act(async () => { await composer.current.retryLastSend() })
    expect(mocks.openChatStream.mock.calls[1]![2]).toBe(mocks.openChatStream.mock.calls[0]![2])
    expect(mocks.openChatStream.mock.calls[1]![0]).toBe(mocks.openChatStream.mock.calls[0]![0])
    expect(useChatStore.getState().messages.filter(message => message.role === 'user').map(message => message.content)).toEqual(['running'])
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(['waiting'])
    expect(messagesUsed()).toBe(3)
  })

  it('retains queued messages when the completed reply consumes the last available message', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    const composer = await renderComposer()
    let firstSend!: Promise<void>
    await  TestRenderer.act(() => { firstSend = composer.current.sendMessage('running') })
    await TestRenderer.act(async () => { await composer.current.sendMessage('waiting') })
    seedProfile({ aiMessagesUsed: 4, aiMessagesLimit: 5 })
    await TestRenderer.act(async () => { stream.enqueue(finalFrame(makeChatResponse())); stream.close(); await firstSend })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(['waiting'])
  })

  it('keeps the queue paused when Stop arrives while final blocks wait to appear', async () => {
    seedProfile({ aiMessagesUsed: 2, aiMessagesLimit: 5 })
    queryClient.setQueryData(habitKeys.lists(), [])
    vi.useFakeTimers()
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response).mockImplementation(() => Promise.resolve(sseStreamResponse(finalFrame(makeChatResponse()))))
    const composer = await renderComposer()
    let firstSend!: Promise<void>
    await TestRenderer.act(async () => { firstSend = composer.current.sendMessage('running'); await vi.advanceTimersByTimeAsync(100) })
    await TestRenderer.act(async () => { await composer.current.sendMessage('waiting') })
    await TestRenderer.act(async () => {
      stream.enqueue(frame(JSON.stringify({ type: 'delta', text: partsFixture.response.aiMessage })) + finalFrame(chatResponseSchema.parse({ ...partsFixture.response, actions: [{ type: 'CreateHabit', status: 'Success' }] })))
      stream.close()
      await vi.advanceTimersByTimeAsync(0)
    })
    await TestRenderer.act(async () => {
      composer.current.composerProps.replyControl!.onStop()
      await vi.advanceTimersByTimeAsync(100)
      await firstSend
    })
    expect(messagesUsed()).toBe(3)
    expect(isInvalidated(habitKeys.lists())).toBe(true)
    expect(useChatStore.getState().messages.some(message => message.parts?.some(part => part?.type === 'block'))).toBe(false)
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    expect(useChatStore.getState()).toMatchObject({ queuePaused: true, replyActive: false, queueReady: false })
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(['waiting'])
  })
  beforeEach(() => {
    mocks.translate = undefined
    mocks.locale = 'en'
    __resetTestHostConfig()
    mocks.composerProps = null
    mocks.state.profile = undefined
    mocks.state.habitData = { topLevelHabits: [], totalCount: 0 }
    mocks.state.detail = null
    mocks.state.habitFilters = []
    mocks.state.habitsError = false
    mocks.state.speechError = null
    mocks.state.recordingDuration = 0
    mocks.state.isRecording = false
    mocks.state.isTranscribing = false
    mocks.state.speechSupported = true
    mocks.state.transcript = ''
    mocks.fetch.mockReset()
    mocks.fetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
    mocks.openChatStream.mockReset()
    mocks.getDocumentAsync.mockReset()
    mocks.fileSize = 1024
    mocks.imageWidth = 640
    mocks.fileUris = []
    mocks.releaseImage.mockReset()
    mocks.releaseContext.mockReset()
    mocks.saveImage.mockReset()
    mocks.saveImage.mockImplementation(() => Promise.resolve({ uri: 'file:///resized.jpg', width: Math.min(mocks.imageWidth, 1024), height: Math.min(mocks.imageWidth, 1024) * 3 / 4, base64: null }))
    mocks.saveJpeg.mockReset()
    mocks.saveJpeg.mockImplementation((_image, _background: string, quality: number) => mocks.saveImage({ format: 'jpeg', compress: quality }))
    mocks.manipulateImage.mockReset()
    mocks.manipulateImage.mockImplementation(() => ({
      renderAsync: () => Promise.resolve({ saveAsync: mocks.saveImage, release: mocks.releaseImage }),
      release: mocks.releaseContext,
    }))
    mocks.readFileText.mockReset()
    mocks.readFileText.mockResolvedValue('Walk')
    mocks.requestMediaLibraryPermissionsAsync.mockReset()
    mocks.launchImageLibraryAsync.mockReset()
    mocks.routerPush.mockReset()
    mocks.toggleRecording.mockReset()
    mocks.clearSpeechError.mockReset()
    mocks.clearSpeechError.mockImplementation(() => { mocks.state.speechError = null })
    useChatStore.setState({ conversationLoaded: true, conversationBusy: false, serverConversationId: null, queuedPrompts: [], queuePaused: false, queueReady: false, replyActive: false, replyRevision: 0, messages: [], isTyping: false, streamingMessageId: null, draft: '', draftHydrated: true, contextualSuggestion: null })
    useUIStore.getState().setAstraConversationOpen(false)
    useUIStore.getState().setCalendarHasError(false)
  })

  afterEach(() => {
    for (const tree of mountedTrees.splice(0)) tree.unmount()
    queryClient.clear()
  })


  it.each(['final only', 'streamed text'].flatMap(transport => [
    { transport, scenario: 'moderated decline', consumed: false, reply: 'I cannot help with that request.' },
    { transport, scenario: 'crisis support', consumed: false, reply: 'You deserve support. Reach out to someone you trust.' },
    { transport, scenario: 'ordinary reply', consumed: true, reply: 'Start with a glass of water.' },
    { transport, scenario: 'legacy reply', consumed: undefined, reply: 'Start with a glass of water.' },
    { transport, scenario: 'nullable allowance', consumed: null, reply: 'Start with a glass of water.' },
  ]))('preserves the last message allowance for $scenario with $transport', async ({ transport, consumed, reply }) => {
    mocks.state.profile = createMockProfile({ aiMessagesUsed: 4, aiMessagesLimit: 5 })
    queryClient.setQueryData(profileKeys.detail(), mocks.state.profile)
    const response = { ...makeChatResponse({ aiMessage: reply }), ...(consumed === undefined ? {} : { messageAllowanceConsumed: consumed }) }
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(
      ...(transport === 'streamed text' ? [frame(JSON.stringify({ type: 'delta', text: reply }))] : []),
      finalFrame(response),
    ))
    const composer = await renderComposer()
    const initialUsageMessage = composer.current.composerProps.usageMessage
    await TestRenderer.act(async () => { await composer.current.sendMessage('Help me with this') })
    mocks.state.profile = queryClient.getQueryData<Profile>(profileKeys.detail())
    await TestRenderer.act(async () => { composer.rerender(); await Promise.resolve() })
    const charged = consumed !== false
    expect(composer.current.aiMessagesUsed).toBe(charged ? 5 : 4)
    expect(composer.current.atMessageLimit).toBe(charged)
    expect(composer.current.composerProps.state).toBe(charged ? 'atLimit' : 'idle')
    expect(composer.current.composerProps.usageMessage).toBe(charged ? undefined : initialUsageMessage)
    expect(useChatStore.getState().messages.filter(message => message.role === 'ai').map(message => message.content)).toEqual([reply])
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => { await composer.current.sendMessage('Help me plan a walk') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(charged ? 1 : 2)
    expect(messagesUsed()).toBe(5)
  })


  it.each(['en', 'pt-BR'].flatMap(locale => ['stop', 'interrupted', 'error'].map(terminal => ({ locale, terminal }))))('settles the streamed plan after $terminal in $locale', async ({ locale, terminal }) => {
    mocks.locale = locale
    const plan = makeAstraPlan(locale)
    plan.steps = [
      ...['done', 'running', 'pending', 'failed', 'skipped'].map((status, index) => ({ ...plan.steps[0]!, id: `execution-${index}`, status })),
      makeApprovalPlan().steps[1]!,
    ]
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    const composer = await renderComposer()
    let pending!: Promise<void>
    await TestRenderer.act(async () => { pending = composer.current.sendMessage('Check my routine'); await Promise.resolve() })
    await TestRenderer.act(async () => { stream.enqueue(frame(JSON.stringify({ type: 'plan', plan }))); await Promise.resolve() })
    const original = useChatStore.getState().messages.find(message => message.plan)!
    expect(original.plan).toEqual(plan)
    const displayed = () => useChatStore.getState().messages.find(message => message.id === original.id)!
    const expected = ['done', 'skipped', 'skipped', 'failed', 'skipped', 'pending']
    if (terminal === 'stop') {
      await TestRenderer.act(() => { composer.current.composerProps.replyControl!.onStop() })
      expect(displayed().plan?.steps.map(step => step.status)).toEqual(expected)
      await TestRenderer.act(async () => {
        stream.enqueue(frame(JSON.stringify({ type: 'plan_step', planId: plan.id, planStep: { ...plan.steps[1], status: 'running' } })))
        stream.enqueue(finalFrame(makeChatResponse({ plan: { ...plan, steps: plan.steps.map(step => ({ ...step, status: 'done' })) } })))
        stream.close()
        await pending
      })
      expect(displayed().content).toBe('shell.composer.queue.stopped')
    } else {
      await TestRenderer.act(async () => {
        stream.enqueue(frame(JSON.stringify({ type: 'error', status: 503, error: 'Reply failed', ...(terminal === 'interrupted' ? { code: 'CHAT_TURN_INTERRUPTED' } : {}) })))
        stream.close()
        await pending
      })
      expect(displayed().content).toBe('')
    }
    expect(displayed().plan?.steps.map(step => step.status)).toEqual(expected)
    expect(displayed().plan?.steps.at(-1)).toEqual(plan.steps.at(-1))
    expect(useChatStore.getState()).toMatchObject({ streamingMessageId: null, replyActive: false, isTyping: false })
    expect(useChatStore.getState().messages.filter(message => message.plan)).toHaveLength(1)
  })

  it.each(['en', 'pt-BR'])('streams a plan into the original reply before completion in %s', async locale => {
    mocks.locale = locale
    const plan = makeAstraPlan(locale)
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    const composer = await renderComposer()
    let pending!: Promise<void>
    await TestRenderer.act(async () => { pending = composer.current.sendMessage('Check my routine'); await Promise.resolve() })
    await TestRenderer.act(async () => { stream.enqueue(frame(JSON.stringify({ type: 'plan', plan }))); await Promise.resolve() })
    const original = useChatStore.getState().messages.find(message => message.plan)
    expect(original?.plan).toEqual(plan)
    expect(useChatStore.getState().streamingMessageId).toBe(original?.id)
    await TestRenderer.act(async () => { stream.enqueue(frame(JSON.stringify({ type: 'plan_step', planId: plan.id, planStep: { ...plan.steps[1], status: 'done', toolCallId: 'call-2' } }))); await Promise.resolve() })
    expect(useChatStore.getState().messages.find(message => message.id === original?.id)?.plan?.steps.map(step => step.status)).toEqual(['pending', 'done'])
    const completed = { ...plan, steps: plan.steps.map(step => ({ ...step, status: 'done' })) }
    await TestRenderer.act(async () => { stream.enqueue(finalFrame(makeChatResponse({ plan: completed }))); stream.close(); await pending })
    expect(useChatStore.getState().messages.filter(message => message.plan)).toHaveLength(1)
    expect(useChatStore.getState().messages.find(message => message.id === original?.id)?.plan).toEqual(completed)
    expect(useChatStore.getState().streamingMessageId).toBeNull()
  })

  it('sends typed question answers through native multipart and persists the terminal summary', async () => {
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    onTestFinished(() => appendFormPart.mockRestore())
    useChatStore.setState({ messages: [makeHeldHabitMessage({ id: 'questions', content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'question', block: questionBlockFixture }] })] })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    const answer = { blockId: questionBlockFixture.blockId, selectedIds: [], answers: questionAnswersFixture }
    await TestRenderer.act(async () => { expect(await composer.current.blockAnswerInteraction.send({ kind: 'question', answer, labels: ['Energy: 3', 'Reminder: No'] })).toEqual({ ok: true }) })
    expect(appendFormPart).toHaveBeenCalledWith('blockAnswer', JSON.stringify(answer))
    const contextCall = appendFormPart.mock.calls.find(([key]) => key === 'clientContext')!
    expect(JSON.parse(contextCall[1] as string).partKinds).toContain('question')
    expect(useChatStore.getState().messages[0]?.blockAnswers?.[answer.blockId]).toMatchObject({ answered: true })
    expect(useChatStore.getState().messages.filter(message => message.role === 'user')).toHaveLength(1)
  })
  it('sends a localized block answer once at quota and keeps the existing preview path', async () => {
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    onTestFinished(() => appendFormPart.mockRestore())
    mocks.locale = 'pt-BR'
    mocks.state.profile = createMockProfile({ aiMessagesUsed: 5, aiMessagesLimit: 5 })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(`data: ${JSON.stringify({ type: 'final', response: { aiMessage: 'Nothing has been saved.', actions: [], pendingOperations: makeHeldHabitMessage().pendingOperations } })}\n\n`))
    const composer = await renderComposer()
    const request = { kind: 'pickList' as const, answer: { blockId: pickListBlockFixture.blockId, selectedIds: ['1', '3'] }, labels: ['Caminhar', 'Ler'] }
    await TestRenderer.act(async () => {
      const answers = await Promise.all([composer.current.blockAnswerInteraction.send(request), composer.current.blockAnswerInteraction.send(request)])
      expect(answers).toEqual([{ ok: true }, { ok: false, status: null }])
    })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    expect(appendFormPart).toHaveBeenCalledWith('blockAnswer', JSON.stringify(request.answer))
    expect(appendFormPart).toHaveBeenCalledWith('message', 'Caminhar e Ler')
    const contextCall = appendFormPart.mock.calls.find(([key]) => key === 'clientContext')!
    expect(JSON.parse(contextCall[1] as string).partKinds).toEqual(expect.arrayContaining(['choice', 'pickList']))
    expect(useChatStore.getState().messages.filter(message => message.role === 'user').map(message => message.content)).toEqual(['Caminhar e Ler'])
    expect(useChatStore.getState().messages.at(-1)?.pendingOperations).toEqual(makeHeldHabitMessage().pendingOperations)
  })

  it.each(['reply failure', 'lost final response', 'conflicting retry'] as const)('retries the same block answer after %s and keeps one selected-label summary', async scenario => {
    useChatStore.setState({ messages: [makeHeldHabitMessage({ id: 'question', content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'choice', block: choiceBlockFixture }] })] })
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    if (scenario === 'lost final response') mocks.openChatStream.mockRejectedValueOnce(new Error('Replay disconnected'))
    await queryClient.prefetchQuery({ queryKey: profileKeys.detail(), queryFn: () => Promise.resolve(createMockProfile({ aiMessagesUsed: 2 })) })
    function Harness() { const chat = useChatComposer({ isOnline: true, offlineTitle: 'Offline' }); return <Conversation chat={chat} /> }
    let thread!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { thread = TestRenderer.create(<Harness />); mountedTrees.push(thread) })
    const radios = () => thread.root.findAll((node: { type: unknown; props: { accessibilityRole?: string } }) => typeof node.type === 'string' && node.props.accessibilityRole === 'radio')
    const { PillButton: AnswerButton } = await import('@/components/ui/pill-button')
    const submit = () => thread.root.findAllByType(AnswerButton).find((node: { props: { children?: unknown } }) => node.props.children === 'chat.choice.submit')!.props.onPress()
    await TestRenderer.act(() => {
      radios()[2]!.props.onPress()
      thread.root.findAllByType(AnswerButton).find((node: { props: { children?: unknown } }) => node.props.children === 'chat.choice.freeText')!.props.onPress()
    })
    await TestRenderer.act(() => {
      thread.root.findAllByType('TextInput').find((node: { props: { maxLength?: number } }) => node.props.maxLength === 500)!.props.onChangeText('After work')
    })
    await TestRenderer.act(async () => { submit(); await Promise.resolve() })
    await vi.waitFor(() => expect(useChatStore.getState().messages.some(message => message.role === 'user')).toBe(true))
    await TestRenderer.act(() => {
      stream.enqueue(frame('{"type":"delta","text":"Preparing"}'))
      if (scenario !== 'lost final response') stream.enqueue(frame('{"type":"error","error":"Reply failed","status":500}'))
      stream.close()
    })
    expect(visibleMessageTexts(thread)).toContain('chat.choice.error')
    expect(radios()[2]!.props.accessibilityState.checked).toBe(true)
    expect(visibleMessageTexts(thread)).not.toContain('chat.choice.closed')
    const replyText = scenario === 'lost final response' ? 'Stored reply.' : 'Retried reply.'
    const reply = makeChatResponse({ aiMessage: replyText })
    const completedKey = mocks.openChatStream.mock.calls[0]?.[2]
    mocks.openChatStream.mockImplementationOnce((_payload, _signal, key: string) => {
      if (scenario !== 'lost final response' && key === completedKey) return Promise.resolve(sseStreamResponse(frame('{"type":"error","error":"Reply failed","status":500}')))
      return Promise.resolve(scenario === 'conflicting retry'
        ? Response.json({ error: 'Already answered', errorCode: 'AstraBlockAnswered' }, { status: 409 })
        : sseStreamResponse(finalFrame(reply)))
    })
    await TestRenderer.act(async () => { submit(); submit(); await Promise.resolve() })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(scenario === 'lost final response' ? 3 : 2)
    const userMessages = useChatStore.getState().messages.filter(message => message.role === 'user')
    expect(userMessages.map(message => message.content)).toEqual([new Intl.ListFormat('en', { type: 'conjunction' }).format([choiceBlockFixture.options[2]!.label, 'After work'])])
    expect(userMessages[0]?.answerToBlockId).toBe(choiceBlockFixture.blockId)
    const answers = mocks.openChatStream.mock.calls.map(([formData]) => JSON.parse((formData as { get(name: string): string }).get('blockAnswer')))
    expect(answers).toEqual(Array.from({ length: scenario === 'lost final response' ? 3 : 2 }, () => ({ blockId: choiceBlockFixture.blockId, selectedIds: ['evening'], freeText: 'After work' })))
    const texts = visibleMessageTexts(thread)
    if (scenario === 'conflicting retry') {
      expect(texts).toContain('chat.choice.alreadyAnswered')
      expect(texts.some(text => text.startsWith('chat.choice.answered'))).toBe(false)
      expect(texts).not.toContain('Stored reply.')
    } else {
      expect(texts.some(text => text.startsWith('chat.choice.answered'))).toBe(true)
      expect(texts).toContain(replyText)
    }
    expect(messagesUsed()).toBe(2)
    if (scenario !== 'conflicting retry') expect(isInvalidated(profileKeys.detail())).toBe(true)
  })

  it.each([
    { scenario: 'lost final at the limit', initial: 4, refreshed: 5, authoritative: 5 },
    { scenario: 'stored replay after a profile refresh', initial: 3, refreshed: 4, authoritative: 4 },
    { scenario: 'refunded failure with a new reservation', initial: 3, refreshed: 3, authoritative: 4 },
  ])('reconciles recovery usage for $scenario', async ({ scenario, initial, refreshed, authoritative }) => {
    let serverUsage = initial
    const profileQuery = { queryKey: profileKeys.detail(), queryFn: vi.fn(() => Promise.resolve(createMockProfile({ aiMessagesUsed: serverUsage, aiMessagesLimit: 5 }))) }
    const observer = new QueryObserver(queryClient, profileQuery)
    const unsubscribe = observer.subscribe(() => {})
    onTestFinished(unsubscribe)
    mocks.state.profile = await queryClient.fetchQuery(profileQuery)
    mocks.openChatStream.mockResolvedValueOnce(scenario === 'refunded failure with a new reservation'
      ? Response.json({ error: 'Reply failed' }, { status: 500 })
      : sseStreamResponse(frame('{"type":"started"}')))
    mocks.openChatStream.mockRejectedValueOnce(new Error('Replay disconnected'))
    const composer = await renderComposer()
    const request = { kind: 'choice' as const, answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'], freeText: 'After work' }, labels: ['Evening'] }
    await TestRenderer.act(async () => { expect(await composer.current.blockAnswerInteraction.send(request)).toMatchObject({ ok: false }) })
    serverUsage = refreshed
    mocks.state.profile = await queryClient.fetchQuery(profileQuery)
    await TestRenderer.act(async () => { composer.rerender(); await Promise.resolve() })
    expect(composer.current.atMessageLimit).toBe(refreshed === 5)
    serverUsage = authoritative
    profileQuery.queryFn.mockClear()
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse({ aiMessage: 'Recovered reply.' }))))
    await TestRenderer.act(async () => { expect(await composer.current.blockAnswerInteraction.send(request)).toEqual({ ok: true }) })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(3)
    expect(messagesUsed()).toBe(authoritative)
    expect(profileQuery.queryFn).toHaveBeenCalled()
    expect(useChatStore.getState().messages.filter(message => message.role === 'user')).toHaveLength(1)
  })

  it('blocks a changed recovery answer at the limit', async () => {
    mocks.state.profile = createMockProfile({ aiMessagesUsed: 4, aiMessagesLimit: 5 })
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(frame('{"type":"started"}')))
    const composer = await renderComposer()
    const request = { kind: 'choice' as const, answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: ['Evening'] }
    await TestRenderer.act(async () => { await composer.current.blockAnswerInteraction.send(request) })
    mocks.state.profile = createMockProfile({ aiMessagesUsed: 5, aiMessagesLimit: 5 })
    await TestRenderer.act(async () => { composer.rerender(); await Promise.resolve() })
    await TestRenderer.act(async () => { expect(await composer.current.blockAnswerInteraction.send({ ...request, answer: { ...request.answer, selectedIds: ['morning'] } })).toEqual({ ok: false, status: null }) })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
  })

  it('keeps the answered summary after the thread remounts', async () => {
    useChatStore.setState({ messages: [makeHeldHabitMessage({ content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'choice', block: choiceBlockFixture }] })] })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(`data: ${JSON.stringify({ type: 'final', response: { aiMessage: 'Continue.', actions: [] } })}\n\n`))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.blockAnswerInteraction.send({ kind: 'choice', answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: ['Evening'] }) })
    const { ChoiceBlock: Answer } = await vi.importActual<typeof import('@/components/chat/choice-block')>('@/components/chat/choice-block')
    const savedAnswer = useChatStore.getState().messages[0]!.blockAnswers?.[choiceBlockFixture.blockId]
    let thread!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { thread = TestRenderer.create(<Answer block={choiceBlockFixture} interaction={composer.current.blockAnswerInteraction} expired savedAnswer={savedAnswer} />); mountedTrees.push(thread) })
    expect(visibleMessageTexts(thread)).toContain('chat.choice.answered:{"options":"Evening"}')
    await TestRenderer.act(() => thread.unmount())
    await TestRenderer.act(() => { thread = TestRenderer.create(<Answer block={choiceBlockFixture} interaction={composer.current.blockAnswerInteraction} expired savedAnswer={savedAnswer} />); mountedTrees.push(thread) })
    expect(visibleMessageTexts(thread)).toContain('chat.choice.answered:{"options":"Evening"}')
  })

  it.each([400, 404, 409, 410])('returns block status %s without a later turn or a global retry', async status => {
    mocks.openChatStream.mockResolvedValue(Response.json({ error: 'Invalid answer' }, { status }))
    const composer = await renderComposer()
    await TestRenderer.act(async () => {
      expect(await composer.current.blockAnswerInteraction.send({ kind: 'choice', answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: ['Evening'] })).toEqual({ ok: false, status, code: null })
    })
    expect(useChatStore.getState().messages).toEqual([])
    expect(composer.current.canRetryLastSend).toBe(false)
    expect(composer.current.sendError).toBeNull()
  })

  it('blocks a choice answer at quota and all answers while offline', async () => {
    mocks.state.profile = createMockProfile({ aiMessagesUsed: 5, aiMessagesLimit: 5 })
    const composer = await renderComposer()
    const request = { kind: 'choice' as const, answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: ['Evening'] }
    await TestRenderer.act(async () => { expect(await composer.current.blockAnswerInteraction.send(request)).toEqual({ ok: false, status: null }) })
    const offline = await renderComposer({ isOnline: false })
    await TestRenderer.act(async () => { expect(await offline.current.blockAnswerInteraction.send({ ...request, kind: 'pickList' })).toEqual({ ok: false, status: null }) })
    expect(mocks.openChatStream).not.toHaveBeenCalled()
  })

  it('closes an open block through apiClient and maps each failure', async () => {
    useChatStore.setState({ messages: [makeHeldHabitMessage({ content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'question', block: questionBlockFixture }] })] })
    const composer = await renderComposer()
    const id = questionBlockFixture.blockId
    const close = async () => { let out; await TestRenderer.act(async () => { out = await composer.current.blockAnswerInteraction.close(id) }); return out }
    mocks.fetch.mockRejectedValueOnce(new Error('Offline'))
    expect(await close()).toEqual({ ok: false, status: null })
    mocks.fetch.mockResolvedValueOnce(Response.json({ error: 'Failed' }, { status: 500 }))
    expect(await close()).toEqual({ ok: false, status: 500 })
    expect(useChatStore.getState().messages[0]!.blockAnswers).toBeUndefined()
    expect(await close()).toEqual({ ok: true })
    expect(mocks.fetch).toHaveBeenLastCalledWith(`${API_BASE}${API.chat.closeBlock(id)}`, expect.objectContaining({ method: 'POST', silent: true }))
    expect(useChatStore.getState().messages[0]!.blockAnswers?.[id]).toEqual({ text: 'chat.choice.closed', answered: false })
  })
  it('drops a block close that an account change overtakes', async () => {
    useChatStore.setState({ messages: [makeHeldHabitMessage({ content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'question', block: questionBlockFixture }] })] })
    const composer = await renderComposer()
    let out
    await TestRenderer.act(async () => { const pending = composer.current.blockAnswerInteraction.close(questionBlockFixture.blockId); advanceAccountGeneration(); out = await pending })
    expect(out).toEqual({ ok: false, status: null })
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it.each([true, false])('scrolls sent messages with reduced motion %s', async (reducedMotion) => {
    vi.useFakeTimers()
    const listeners = new Set<(enabled: boolean) => void>()
    const subscription = vi.spyOn(TestAccessibilityInfo, 'addEventListener').mockImplementation((event, listener) => {
      if (event === 'reduceMotionChanged') listeners.add(listener)
      return { remove: () => { listeners.delete(listener) } }
    })
    onTestFinished(() => {
      subscription.mockRestore()
      vi.useRealTimers()
    })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    const scrollToEnd = vi.fn()
    composer.current.flatListRef.current = { scrollToEnd } as unknown as FlatList<ChatMessage>
    TestRenderer.act(() => { for (const listener of listeners) listener(reducedMotion) })

    await TestRenderer.act(async () => { await composer.current.sendMessage('hello') })
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })

    expect(scrollToEnd).toHaveBeenCalledWith({ animated: !reducedMotion })
    expect(scrollToEnd).not.toHaveBeenCalledWith({ animated: reducedMotion })
    scrollToEnd.mockClear()
    TestRenderer.act(() => { for (const listener of listeners) listener(!reducedMotion) })
    await TestRenderer.act(async () => { await composer.current.sendMessage('hello again') })
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })

    expect(scrollToEnd).toHaveBeenCalledWith({ animated: reducedMotion })
    expect(scrollToEnd).not.toHaveBeenCalledWith({ animated: !reducedMotion })
  })

  it('uses the latest motion setting for queued scrolls and active streaming deltas', async () => {
    vi.useFakeTimers()
    const listeners = new Set<(enabled: boolean) => void>()
    const subscription = vi.spyOn(TestAccessibilityInfo, 'addEventListener').mockImplementation((event, listener) => {
      if (event === 'reduceMotionChanged') listeners.add(listener)
      return { remove: () => { listeners.delete(listener) } }
    })
    onTestFinished(() => {
      subscription.mockRestore()
      vi.useRealTimers()
    })
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const composer = await renderComposer()
    const scrollToEnd = vi.fn()
    composer.current.flatListRef.current = { scrollToEnd } as unknown as FlatList<ChatMessage>
    TestRenderer.act(() => { for (const listener of listeners) listener(false) })

    let send!: Promise<void>
    TestRenderer.act(() => { send = composer.current.sendMessage('hello') })
    await vi.dynamicImportSettled()
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
    TestRenderer.act(() => { for (const listener of listeners) listener(true) })
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })

    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false })
    expect(scrollToEnd).not.toHaveBeenCalledWith({ animated: true })
    scrollToEnd.mockClear()
    TestRenderer.act(() => { for (const listener of listeners) listener(false) })
    TestRenderer.act(() => stream.enqueue(frame('{"type":"delta","text":"First"}')))
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: true })
    expect(scrollToEnd).not.toHaveBeenCalledWith({ animated: false })

    scrollToEnd.mockClear()
    TestRenderer.act(() => { for (const listener of listeners) listener(true) })
    TestRenderer.act(() => stream.enqueue(frame('{"type":"delta","text":" second"}')))
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false })
    expect(scrollToEnd).not.toHaveBeenCalledWith({ animated: true })

    await TestRenderer.act(async () => {
      stream.enqueue(finalFrame(makeChatResponse()))
      stream.close()
      await send
      await vi.advanceTimersByTimeAsync(100)
    })
  })

  it('reveals streaming text before coalesced final blocks can move the reply below the viewport', async () => {
    vi.useFakeTimers()
    onTestFinished(() => { vi.useRealTimers() })
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    const composer = await renderComposer()
    const revealedMessages: ChatMessage[] = []
    const scrollToEnd = vi.fn(() => {
      const message = useChatStore.getState().messages.at(-1)
      if (message) revealedMessages.push(message)
    })
    composer.current.flatListRef.current = { scrollToEnd } as unknown as FlatList<ChatMessage>
    composer.current.threadScroll.recordScroll(900, 900)
    let send!: Promise<void>
    TestRenderer.act(() => { send = composer.current.sendMessage('hello') })
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })
    scrollToEnd.mockClear()
    revealedMessages.length = 0
    await TestRenderer.act(async () => {
      stream.enqueue(frame(JSON.stringify({ type: 'delta', text: partsFixture.response.aiMessage })) + finalFrame(chatResponseSchema.parse(partsFixture.response)))
      stream.close()
      await vi.advanceTimersByTimeAsync(100)
      await send
    })
    expect(scrollToEnd).toHaveBeenCalled()
    expect(revealedMessages.every(message => message.content === partsFixture.response.aiMessage && !message.parts?.some(part => part?.type === 'block'))).toBe(true)
    expect(composer.current.messages.at(-1)?.parts?.filter(part => part?.type === 'block')).toHaveLength(2)
    expect(composer.current.threadScroll.isFollowing()).toBe(false)
    scrollToEnd.mockClear()
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(scrollToEnd).not.toHaveBeenCalled()
  })

  it('holds the reading position when ordered final parts replace streaming text', async () => {
    vi.useFakeTimers()
    onTestFinished(() => { vi.useRealTimers() })
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response)
    const composer = await renderComposer()
    let conversation!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { conversation = TestRenderer.create(<Conversation chat={composer.current} />); mountedTrees.push(conversation) })
    const scrollToEnd = vi.fn()
    composer.current.flatListRef.current = { scrollToEnd } as unknown as FlatList<ChatMessage>
    composer.current.threadScroll.recordScroll(900, 900)
    let send!: Promise<void>
    TestRenderer.act(() => { send = composer.current.sendMessage('hello') })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    TestRenderer.act(() => stream.enqueue(frame(JSON.stringify({ type: 'delta', text: partsFixture.response.aiMessage }))))
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(scrollToEnd).toHaveBeenCalled()
    scrollToEnd.mockClear()
    await TestRenderer.act(async () => {
      stream.enqueue(finalFrame(chatResponseSchema.parse(partsFixture.response)))
      stream.close()
      await send
      await vi.advanceTimersByTimeAsync(100)
    })
    await TestRenderer.act(() => {
      conversation.update(<Conversation chat={composer.current} />)
    })
    const list = conversation.root.findAll((node: { props: { onContentSizeChange?: () => void } }) => typeof node.props.onContentSizeChange === 'function')[0]!
    await TestRenderer.act(async () => { list.props.onContentSizeChange(); await vi.advanceTimersByTimeAsync(100) })
    expect(scrollToEnd).not.toHaveBeenCalled()
    expect(composer.current.threadScroll.isFollowing()).toBe(false)
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage('another question')
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(scrollToEnd).toHaveBeenCalled()
  })

  it('preserves earlier reading through queued send and stream scrolls until the next send', async () => {
    vi.useFakeTimers()
    onTestFinished(() => { vi.useRealTimers() })
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const composer = await renderComposer()
    const scrollToEnd = vi.fn()
    composer.current.flatListRef.current = { scrollToEnd } as unknown as FlatList<ChatMessage>
    composer.current.threadScroll.recordScroll(900, 900)

    let send!: Promise<void>
    TestRenderer.act(() => { send = composer.current.sendMessage('hello') })
    await vi.dynamicImportSettled()
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
    composer.current.threadScroll.recordScroll(100, 900)
    TestRenderer.act(() => stream.enqueue(frame('{"type":"delta","text":"First"}')))
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(100) })
    await TestRenderer.act(async () => {
      stream.enqueue(finalFrame(makeChatResponse()))
      stream.close()
      await send
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(scrollToEnd).not.toHaveBeenCalled()

    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage('hello again')
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(scrollToEnd).toHaveBeenCalled()
  })

  it.each(['new', 'reopened'])('serializes the full %s proactive item in the next typed follow-up over ten prior messages', async (entry) => {
    const item = createMockProactiveItem({ text: 'Try a short walk after lunch. Keep it comfortable and stop if you need a break.' })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    TestRenderer.act(() => {
      if (entry === 'reopened') useChatStore.getState().openProactiveItem(item)
      for (let index = 0; index < 10; index += 1) {
        useChatStore.getState().addMessage({ id: `previous-${index}`, role: index % 2 === 0 ? 'user' : 'ai', content: `Earlier turn ${index}`, timestamp: new Date() })
      }
      composer.current.setInput('Why do you suggest that?')
      useChatStore.getState().openProactiveItem(item)
      useUIStore.getState().setAstraConversationOpen(true)
    })
    expect(composer.current.input).toBe('Why do you suggest that?')
    expect(useChatStore.getState().messages[0]).toMatchObject({ proactiveItem: item, content: item.text })
    expect(useChatStore.getState().messages.slice(1).map(message => message.id)).toEqual(
      Array.from({ length: 10 }, (_, index) => `previous-${index}`),
    )

    await TestRenderer.act(async () => { composer.current.composerProps.onSend(); await Promise.resolve() })
    await vi.waitFor(() => expect(useChatStore.getState().messages.at(-1)?.content).toBe('Hi there'))

    const [formData] = mocks.openChatStream.mock.calls[0] as [{ get(name: string): string | null }]
    const history = JSON.parse(formData.get('history') as string)
    expect(formData.get('message')).toBe('Why do you suggest that?')
    expect(history).toContainEqual({ role: 'assistant', content: item.text })
    expect(history.filter((message: { content: string }) => message.content === item.text)).toHaveLength(1)
    expect(history).toHaveLength(10)
    expect(history).toEqual([
      ...Array.from({ length: 9 }, (_, index) => ({
        role: index % 2 === 0 ? 'assistant' : 'user', content: `Earlier turn ${index + 1}`,
      })),
      { role: 'assistant', content: item.text },
    ])

    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => { await composer.current.sendMessage('What else can I try?') })
    const [nextFormData] = mocks.openChatStream.mock.calls[1] as [{ get(name: string): string | null }]
    const nextHistory = JSON.parse(nextFormData.get('history') as string)
    expect(nextHistory).toHaveLength(10)
    expect(nextHistory).not.toContainEqual({ role: 'assistant', content: item.text })
  })

  it('keeps an opened daily summary in the next request after ten prior messages', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    TestRenderer.act(() => {
      for (let index = 0; index < 10; index += 1) {
        useChatStore.getState().addMessage({ id: `previous-${index}`, role: index % 2 === 0 ? 'user' : 'ai', content: `Earlier turn ${index}`, timestamp: new Date() })
      }
      useChatStore.getState().openDailySummary('2026-09-12', 'Try a short walk after lunch. Keep it comfortable.')
      useUIStore.getState().setAstraConversationOpen(true)
    })

    await TestRenderer.act(async () => { await composer.current.sendMessage('How should I do that?') })

    expect(mocks.openChatStream).toHaveBeenCalledTimes(1)
    const [formData] = mocks.openChatStream.mock.calls[0] as [{ get(name: string): string | null }]
    const history = JSON.parse(formData.get('history') as string)
    expect(history).toHaveLength(10)
    expect(history.at(-1)).toEqual({ role: 'assistant', content: 'Try a short walk after lunch. Keep it comfortable.' })
    expect(formData.get('message')).toBe('How should I do that?')
  })

  it('sends Support entry intent on the first and later requests of that conversation', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    useUIStore.getState().setAstraConversationOpen(true, 'support')

    await TestRenderer.act(async () => { await composer.current.sendMessage('my streak reset') })
    await TestRenderer.act(async () => { await composer.current.sendMessage('can you help?') })

    expect(mocks.openChatStream).toHaveBeenCalledTimes(3)
    for (const [formData] of mocks.openChatStream.mock.calls) {
      const context = JSON.parse((formData as { get(name: string): string | null }).get('clientContext') as string)
      expect(context.entryPointIntent).toBe('support')
    }
  })

  it.each([
    ['/', undefined],
  ])('captures route intent through the layout %s floating entry before the first request', async (pathname, expectedIntent) => {
    mocks.pathname = pathname
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    await TestRenderer.act(async () => {
      const tree = TestRenderer.create(<RootLayout />)
      mountedTrees.push(tree)
      await Promise.resolve()
    })
    await TestRenderer.act(() => {
      const entry = mountedTrees.at(-1)!.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && node.props.testID === 'astra-button')[0]!
      ;(entry.props.onPress as () => void)()
    })
    const composer = mocks.composerProps
    if (!composer) throw new Error('Conversation composer did not render')
    await TestRenderer.act(() => { composer.onChangeValue('my streak reset') })
    await TestRenderer.act(async () => {
      mocks.composerProps?.onSend()
      await Promise.resolve()
    })

    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledTimes(1))
    const [formData] = mocks.openChatStream.mock.calls[0]!
    const context = JSON.parse((formData as { get(name: string): string | null }).get('clientContext') as string)
    expect(context.entryPointIntent).toBe(expectedIntent)
  })

  it('omits Support entry intent from a normal conversation', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    useUIStore.getState().setAstraConversationOpen(true)

    await TestRenderer.act(async () => { await composer.current.sendMessage('log water') })

    const [formData] = mocks.openChatStream.mock.calls[0]!
    const context = JSON.parse((formData as { get(name: string): string | null }).get('clientContext') as string)
    expect(context).not.toHaveProperty('entryPointIntent')
    expect(context.supportsMetricsCard).toBe(true)
    expect(context.supportsPeriodInsightCard).toBe(true)
  })

  it('streams deltas into a single ai bubble and the final response wins', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(
      frame('{"type":"started"}'),
      frame('{"type":"delta","text":"Logged"}'),
      frame('{"type":"delta","text":" it"}'),
      finalFrame(makeChatResponse({ aiMessage: 'Logged it', correlationId: 'trace-1', metricsCard: {
        period: 'week', completionRate: 50, totalCompletions: 1, totalScheduled: 2,
        activeDays: 1, currentStreak: 1, bestStreak: 1, hasData: true, surfaceId: 'progress',
      } })),
    ))
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('log water')
    })

    const messages = useChatStore.getState().messages
    expect(messages).toHaveLength(2)
    expect(messages[0]).toMatchObject({ role: 'user', content: 'log water' })
    expect(messages[1]).toMatchObject({
      role: 'ai',
      content: 'Logged it',
      correlationId: 'trace-1',
      metricsCard: { completionRate: 50 },
    })
    expect(useChatStore.getState().isTyping).toBe(false)
    expect(composer.current.canRetryLastSend).toBe(false)
  })

  it('queues an overlapping send and dispatches it after the running reply', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValueOnce(stream.response).mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()

    let firstSend!: Promise<void>
    await TestRenderer.act(() => {
      firstSend = composer.current.sendMessage('first')
      stream.enqueue(frame('{"type":"delta","text":"Working"}'))
    })
    await vi.waitFor(() => expect(useChatStore.getState().streamingMessageId).not.toBeNull())

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('second')
      stream.enqueue(finalFrame(makeChatResponse()))
      stream.close()
      await firstSend
    })

    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledTimes(2))
    expect(useChatStore.getState().messages.filter((message) => message.role === 'user').map(message => message.content)).toEqual(['first', 'second'])
  })

  it.each(['pending', 'step', 'delta'] as const)('keeps a newer stream active when the finalized request finishes invalidating (%s)', async phase => {
    let resolveInvalidations!: () => void
    const invalidations = new Promise<void>((resolve) => {
      resolveInvalidations = resolve
    })
    const stub = vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(filters => filters?.refetchType === 'all' ? Promise.resolve() : invalidations)
    onTestFinished(() => stub.mockRestore())
    const firstStream = controlledSseStreamResponse()
    const secondStream = controlledSseStreamResponse()
    mocks.openChatStream
      .mockResolvedValueOnce(firstStream.response)
      .mockResolvedValueOnce(secondStream.response)
    const composer = await renderComposer()

    let sendPromise!: Promise<void>
    await TestRenderer.act(() => {
      sendPromise = composer.current.sendMessage('finish this')
      firstStream.enqueue(frame('{"type":"delta","text":"Working [[or"}'))
      firstStream.enqueue(finalFrame(makeChatResponse({
        aiMessage: 'Final list: [',
        operations: [{
          operationId: 'operation-1',
          sourceName: 'CreateHabit',
          riskClass: 'Low',
          confirmationRequirement: 'None',
          status: 'Succeeded',
        }],
      })))
      firstStream.close()
    })

    await vi.waitFor(() => expect(useChatStore.getState().messages.at(-1)?.content).toBe('Final list: ['))
    expect(useChatStore.getState().streamingMessageId).toBeNull()
    expect(composer.current.isSending).toBe(false)

    let secondSendPromise!: Promise<void>
    await TestRenderer.act(() => {
      secondSendPromise = composer.current.sendMessage('start another')
      if (phase === 'delta') secondStream.enqueue(frame('{"type":"delta","text":"Still [[or"}'))
      if (phase === 'step') secondStream.enqueue(frame('{"type":"step","domain":"habits","access":"read"}'))
    })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledTimes(2))
    if (phase === 'delta') await vi.waitFor(() => expect(useChatStore.getState().streamingMessageId).not.toBeNull())
    if (phase === 'step') await vi.waitFor(() => expect(composer.current.activeSteps).toEqual([{ domain: 'habits', access: 'read' }]))
    expect(composer.current.isSending).toBe(true)
    const secondDraftId = useChatStore.getState().streamingMessageId

    await TestRenderer.act(async () => {
      resolveInvalidations()
      await sendPromise
    })
    expect(useChatStore.getState().streamingMessageId).toBe(secondDraftId)
    expect(composer.current.isSending).toBe(true)
    expect(composer.current.isTyping).toBe(phase !== 'delta')
    if (phase === 'step') expect(composer.current.activeSteps).toEqual([{ domain: 'habits', access: 'read' }])
    await TestRenderer.act(async () => { await composer.current.sendMessage('overlapping third request') })
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    await TestRenderer.act(() => useChatStore.getState().removeQueuedPrompt(useChatStore.getState().queuedPrompts[0]!.id))

    await TestRenderer.act(async () => {
      secondStream.enqueue(finalFrame(makeChatResponse({ aiMessage: 'Second final' })))
      secondStream.close()
      await secondSendPromise
    })
    expect(useChatStore.getState().streamingMessageId).toBeNull()
    const messageIds = useChatStore.getState().messages.map((message) => message.id)
    expect(new Set(messageIds).size).toBe(messageIds.length)
  })

  it('clears the streamed draft on reset so the final answer is not duplicated', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(
      frame('{"type":"delta","text":"Checking"}'),
      frame('{"type":"reset"}'),
      frame('{"type":"round","iteration":1}'),
      frame('{"type":"delta","text":"Done"}'),
      finalFrame(makeChatResponse({ aiMessage: 'Done' })),
    ))
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('check my goals')
    })

    const aiMessages = useChatStore.getState().messages.filter((message) => message.role === 'ai')
    expect(aiMessages).toHaveLength(1)
    expect(aiMessages[0]?.content).toBe('Done')
  })

  it('bumps the local AI usage count for non-pro users', async () => {
    mocks.state.profile = { aiMessagesUsed: 3 } as Profile
    queryClient.setQueryData(profileKeys.detail(), mocks.state.profile)
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('hello')
    })

    expect(messagesUsed()).toBe(4)
  })

  it('bumps daily usage for pro users', async () => {
    mocks.state.profile = { hasProAccess: true, aiMessagesUsed: 0 } as Profile
    queryClient.setQueryData(profileKeys.detail(), mocks.state.profile)
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('hello')
    })

    expect(messagesUsed()).toBe(1)
  })

  it('keeps a premium denial inline without upgrade routing', async () => {
    mocks.openChatStream.mockResolvedValue(
      httpErrorResponse(403, { error: 'Premium plan required to use AI chat' }),
    )
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('hello')
    })

    expect(mocks.routerPush).not.toHaveBeenCalled()
    expect(composer.current.sendError).toBe('chat.sendError')
  })

  it('replaces a streamed draft with the daily allowance without routing or arming retry', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(
      frame('{"type":"started"}'),
      frame('{"type":"delta","text":"Checking"}'),
      frame('{"type":"error","status":403,"error":"Daily message limit reached"}'),
    ))
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('hello')
    })

    expect(mocks.routerPush).not.toHaveBeenCalled()
    expect(composer.current.sendError).toBeNull()
    expect(useChatStore.getState().messages.at(-1)).toMatchObject({
      role: 'ai',
      content: 'chat.limitReachedError',
    })
    expect(composer.current.canRetryLastSend).toBe(false)
  })

  it('blocks sending and surfaces the offline title when offline', async () => {
    const composer = await renderComposer({ isOnline: false, offlineTitle: 'You are offline' })

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('hello')
    })

    expect(mocks.openChatStream).not.toHaveBeenCalled()
    expect(composer.current.sendError).toBe('shell.composer.offline.reason')
    expect(composer.current.composerProps.state).toBe('offline')
    expect(composer.current.composerProps.words.placeholder).toBe('shell.composer.offline.placeholder')
    expect(composer.current.composerProps.words.inputLabel).toBe('shell.composer.inputLabel')
  })

  it('aborts an idle stream at the watchdog and arms retry with the timeout copy', async () => {
    vi.useFakeTimers()
    try {
      mocks.openChatStream.mockImplementation(
        (_formData: FormData, signal: AbortSignal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
            })
          }),
      )
      const composer = await renderComposer()

      await TestRenderer.act(async () => {
        const sendPromise = composer.current.sendMessage('hello')
        await vi.advanceTimersByTimeAsync(CHAT_STREAM_IDLE_TIMEOUT_MS * 2)
        await sendPromise
      })

      expect(composer.current.sendError).toBe('chat.timeoutError')
      expect(composer.current.canRetryLastSend).toBe(true)
      expect(useChatStore.getState().isTyping).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('retries the failed send without duplicating the user message', async () => {
    mocks.openChatStream
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"started"}'),
        frame('{"type":"step","domain":"habits","access":"read"}'),
        frame('{"type":"error","status":500,"error":"boom"}'),
      ))
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"delta","text":"Recovered"}'),
        finalFrame(makeChatResponse({ aiMessage: 'Recovered' })),
      ))
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('log water')
    })
    expect(composer.current.canRetryLastSend).toBe(true)
    expect(composer.current.activeSteps).toEqual([])
    expect(useChatStore.getState().messages.every((message) => !message.toolSteps?.length)).toBe(true)

    await TestRenderer.act(async () => {
      await composer.current.retryLastSend()
    })

    const messages = useChatStore.getState().messages
    expect(messages.filter((message) => message.role === 'user')).toHaveLength(1)
    expect(messages.at(-1)).toMatchObject({ role: 'ai', content: 'Recovered' })
    expect(composer.current.canRetryLastSend).toBe(false)
    expect(composer.current.sendError).toBeNull()
  })

  it('clears an untouched restored draft after a successful retry', async () => {
    mocks.openChatStream
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"error","status":500,"error":"boom"}'),
      ))
      .mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()

    TestRenderer.act(() => composer.current.setInput('log water'))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })
    expect(composer.current.composerProps.value).toBe('log water')

    await TestRenderer.act(async () => {
      await composer.current.retryLastSend()
    })

    expect(composer.current.composerProps.value).toBe('')
  })

  it('keeps the authoritative allowance when a reply refreshes completed writes', async () => {
    mocks.state.profile = createMockProfile({ aiMessagesUsed: 4 })
    queryClient.setQueryData(profileKeys.detail(), mocks.state.profile)
    onTestFinished(new QueryObserver(queryClient, { queryKey: profileKeys.detail(), queryFn: () => Promise.resolve(createMockProfile({ aiMessagesUsed: 5 })), staleTime: Infinity }).subscribe(() => {}))
    const reply = makeChatResponse({ operations: [{
      operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low', confirmationRequirement: 'None', status: 'Succeeded',
    }] })
    mocks.openChatStream.mockResolvedValueOnce(sseStreamResponse(finalFrame(reply)))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.sendMessage('log water') })
    expect(messagesUsed()).toBe(5)
  })

  it('keeps a same-valued newer edit while a successful retry finishes invalidating', async () => {
    let resolveInvalidations!: () => void
    const invalidations = new Promise<void>((resolve) => {
      resolveInvalidations = resolve
    })
    const stub = vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(filters => filters?.refetchType === 'all' ? Promise.resolve() : invalidations)
    onTestFinished(() => stub.mockRestore())
    mocks.openChatStream
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"error","status":500,"error":"boom"}'),
      ))
      .mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse({
        operations: [{
          operationId: 'operation-1',
          sourceName: 'CreateHabit',
          riskClass: 'Low',
          confirmationRequirement: 'None',
          status: 'Succeeded',
        }],
      }))))
    const composer = await renderComposer()

    TestRenderer.act(() => composer.current.setInput('log water'))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })

    let retryPromise!: Promise<void>
    TestRenderer.act(() => {
      retryPromise = composer.current.retryLastSend()
    })
    await vi.waitFor(() => expect(composer.current.isSending).toBe(false))
    TestRenderer.act(() => composer.current.setInput('log water'))

    await TestRenderer.act(async () => {
      resolveInvalidations()
      await retryPromise
    })

    expect(composer.current.composerProps.value).toBe('log water')
  })

  it('keeps a same-valued draft restored by a fast repeat send failure', async () => {
    let resolveInvalidations!: () => void
    const invalidations = new Promise<void>((resolve) => {
      resolveInvalidations = resolve
    })
    const stub = vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(filters => filters?.refetchType === 'all' ? Promise.resolve() : invalidations)
    onTestFinished(() => stub.mockRestore())
    mocks.openChatStream
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"error","status":500,"error":"boom"}'),
      ))
      .mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse({
        operations: [{
          operationId: 'operation-1',
          sourceName: 'CreateHabit',
          riskClass: 'Low',
          confirmationRequirement: 'None',
          status: 'Succeeded',
        }],
      }))))
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"error","status":500,"error":"boom again"}'),
      ))
    const composer = await renderComposer()

    TestRenderer.act(() => composer.current.setInput('log water'))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })

    let retryPromise!: Promise<void>
    TestRenderer.act(() => {
      retryPromise = composer.current.retryLastSend()
    })
    await vi.waitFor(() => expect(composer.current.isSending).toBe(false))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })
    expect(composer.current.composerProps.value).toBe('log water')

    await TestRenderer.act(async () => {
      resolveInvalidations()
      await retryPromise
    })

    expect(composer.current.composerProps.value).toBe('log water')
  })

  it('keeps a newer draft edit when an in-flight retry fails', async () => {
    const retryStream = controlledSseStreamResponse()
    mocks.openChatStream
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"error","status":500,"error":"boom"}'),
      ))
      .mockResolvedValueOnce(retryStream.response)
    const composer = await renderComposer()

    TestRenderer.act(() => composer.current.setInput('log water'))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })

    let retryPromise!: Promise<void>
    TestRenderer.act(() => {
      retryPromise = composer.current.retryLastSend()
    })
    TestRenderer.act(() => composer.current.setInput('log water and vitamins'))

    await TestRenderer.act(async () => {
      retryStream.enqueue(frame('{"type":"error","status":500,"error":"boom again"}'))
      retryStream.close()
      await retryPromise
    })

    expect(composer.current.composerProps.value).toBe('log water and vitamins')
  })

  it('keeps an intentionally cleared draft when its retry fails', async () => {
    mocks.openChatStream
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"error","status":500,"error":"boom"}'),
      ))
      .mockResolvedValueOnce(sseStreamResponse(
        frame('{"type":"error","status":500,"error":"boom again"}'),
      ))
    const composer = await renderComposer()

    TestRenderer.act(() => composer.current.setInput('log water'))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })
    expect(composer.current.composerProps.value).toBe('log water')

    TestRenderer.act(() => composer.current.setInput(''))
    await TestRenderer.act(async () => {
      await composer.current.retryLastSend()
    })

    expect(composer.current.composerProps.value).toBe('')
  })

  it('confirms then executes a pending operation through the API', async () => {
    mocks.fetch
      .mockResolvedValueOnce(Response.json({ confirmationToken: 'token-1' }))
      .mockResolvedValueOnce(Response.json({
        operation: {
          operationId: 'op-1',
          sourceName: 'CreateHabit',
          riskClass: 'Low',
          confirmationRequirement: 'None',
          status: 'Succeeded',
          summary: 'Created',
        },
      }))
    const composer = await renderComposer()

    let result: Awaited<ReturnType<ComposerApi['confirmAndExecutePendingOperation']>> | null = null
    await TestRenderer.act(async () => {
      result = await composer.current.confirmAndExecutePendingOperation('pending-1')
    })

    const clientContext = buildChatClientContext({ platform: 'mobile', locale: 'en' })
    const query = new URLSearchParams({ clientContext: JSON.stringify(clientContext) }).toString()
    expect(mocks.fetch).toHaveBeenNthCalledWith(
      1,
      `${API_BASE}${API.ai.pendingOperationConfirm('pending-1')}?${query}`,
      expect.objectContaining({ method: 'POST' }),
    )
    expect(mocks.fetch).toHaveBeenNthCalledWith(
      2,
      `${API_BASE}${API.ai.pendingOperationExecute('pending-1')}`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ confirmationToken: 'token-1', clientContext }),
      }),
    )
    expect(result).toMatchObject({ ok: true })
    expect(useChatStore.getState().messages).toHaveLength(0)
  })

  it.each([4000, 640])('bounds a %s pixel photo before preview and upload', async width => {
    mocks.imageWidth = width
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [
      { uri: 'file:///original.png', width, height: width * 3 / 4, mimeType: 'image/png', fileName: 'original.png', fileSize: 2048 },
    ] })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.openFilePicker() })
    expect(mocks.manipulateImage).toHaveBeenCalledWith('file:///original.png', { maxWidth: 1024 })
    expect(mocks.saveImage).toHaveBeenCalledWith({ format: 'jpeg', compress: 0.7 })
    expect(mocks.saveJpeg).toHaveBeenCalledWith(expect.objectContaining({ release: mocks.releaseImage }), '#FFFFFF', 0.7)
    expect(composer.current.selectedImage).toMatchObject({ uri: 'file:///resized.jpg', width: Math.min(width, 1024), height: Math.min(width, 1024) * 3 / 4, mimeType: 'image/jpeg', fileSize: mocks.fileSize })
    expect(composer.current.imagePreview).toBe('file:///resized.jpg')
    TestRenderer.act(() => composer.current.setInput('Describe my photo'))
    await TestRenderer.act(async () => { await composer.current.sendMessage() })
    expect(mocks.fileUris).toContain('file:///resized.jpg')
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
    expect(mocks.releaseImage).toHaveBeenCalledOnce()
    expect(mocks.releaseContext).toHaveBeenCalledOnce()
  })

  it.each(['encoding', 'size'] as const)('rejects an image after a resized output %s failure', async failure => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [
      { uri: 'file:///original.png', width: 4000, height: 3000, mimeType: 'image/png', fileName: 'original.png', fileSize: 2048 },
    ] })
    if (failure === 'encoding') mocks.saveImage.mockRejectedValueOnce(new Error('Encoding failed'))
    else mocks.fileSize = 21 * 1024 * 1024
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.openFilePicker() })
    expect(composer.current.selectedImage).toBeNull()
    expect(composer.current.sendError).toBe(failure === 'encoding' ? 'chat.imageError' : 'chat.imageSizeError')
    expect(mocks.releaseImage).toHaveBeenCalledOnce()
    expect(mocks.releaseContext).toHaveBeenCalledOnce()
  })

  it('discards an encoded image after account replacement', async () => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [
      { uri: 'file:///original.png', width: 4000, height: 3000, mimeType: 'image/png', fileName: 'original.png', fileSize: 2048 },
    ] })
    let finish!: (output: { uri: string; width: number; height: number; base64: null }) => void
    mocks.saveImage.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const composer = await renderComposer()
    let picking!: Promise<void>
    await TestRenderer.act(async () => {
      picking = composer.current.openFilePicker()
      await vi.waitFor(() => expect(mocks.saveImage).toHaveBeenCalledOnce())
    })
    await TestRenderer.act(async () => {
      advanceAccountGeneration()
      finish({ uri: 'file:///resized.jpg', width: 1024, height: 768, base64: null })
      await picking
    })
    expect(composer.current.selectedImage).toBeNull()
    expect(composer.current.imagePreview).toBeNull()
  })

  it.each(['remove', 'send', 'queue'] as const)('discards an encoding result after %s consumes the selection', async action => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [
      { uri: 'file:///original.png', width: 640, height: 480, mimeType: 'image/png', fileName: 'original.png', fileSize: 2048 },
    ] })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()
    await TestRenderer.act(async () => { await composer.current.openFilePicker() })
    let finish!: (output: { uri: string; width: number; height: number; base64: null }) => void
    mocks.saveImage.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    let picking!: Promise<void>
    await TestRenderer.act(async () => {
      picking = composer.current.openFilePicker()
      await vi.waitFor(() => expect(mocks.saveImage).toHaveBeenCalledTimes(2))
    })
    if (action === 'remove') TestRenderer.act(() => composer.current.composerProps.onAttachRemove?.('chat-image'))
    else {
      TestRenderer.act(() => {
        composer.current.setInput('Describe the selected photo')
        if (action === 'queue') useChatStore.setState({ replyActive: true })
      })
      await TestRenderer.act(async () => { await composer.current.sendMessage() })
      if (action === 'queue') expect(useChatStore.getState().queuedPrompts).toHaveLength(1)
      else expect(mocks.openChatStream).toHaveBeenCalledOnce()
    }
    await TestRenderer.act(async () => {
      finish({ uri: 'file:///late.jpg', width: 640, height: 480, base64: null })
      await picking
    })
    expect(composer.current.selectedImage).toBeNull()
    expect(composer.current.imagePreview).toBeNull()
    expect(mocks.releaseImage).toHaveBeenCalledTimes(2)
    expect(mocks.releaseContext).toHaveBeenCalledTimes(2)
  })

  it.each(['success', 'error'] as const)('ignores an older encoding %s after a replacement selection', async outcome => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [
      { uri: 'file:///original.png', width: 640, height: 480, mimeType: 'image/png', fileName: 'original.png', fileSize: 2048 },
    ] })
    let finish!: (output: { uri: string; width: number; height: number; base64: null }) => void
    let fail!: (error: Error) => void
    mocks.saveImage.mockReturnValueOnce(new Promise((resolve, reject) => { finish = resolve; fail = reject }))
    const composer = await renderComposer()
    let firstPick!: Promise<void>
    await TestRenderer.act(async () => {
      firstPick = composer.current.openFilePicker()
      await vi.waitFor(() => expect(mocks.saveImage).toHaveBeenCalledOnce())
    })
    await TestRenderer.act(async () => { await composer.current.openFilePicker() })
    expect(composer.current.selectedImage?.uri).toBe('file:///resized.jpg')
    await TestRenderer.act(async () => {
      if (outcome === 'success') finish({ uri: 'file:///late.jpg', width: 640, height: 480, base64: null })
      else fail(new Error('Stale encoding failed'))
      await firstPick
    })
    expect(composer.current.selectedImage?.uri).toBe('file:///resized.jpg')
    expect(composer.current.imagePreview).toBe('file:///resized.jpg')
    expect(composer.current.sendError).toBeNull()
  })

  it('ignores an encoding failure after removing the attachment', async () => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [
      { uri: 'file:///original.png', width: 640, height: 480, mimeType: 'image/png', fileName: 'original.png', fileSize: 2048 },
    ] })
    let fail!: (error: Error) => void
    mocks.saveImage.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject }))
    const composer = await renderComposer()
    let picking!: Promise<void>
    await TestRenderer.act(async () => {
      picking = composer.current.openFilePicker()
      await vi.waitFor(() => expect(mocks.saveImage).toHaveBeenCalledOnce())
    })
    TestRenderer.act(() => composer.current.composerProps.onAttachRemove?.('chat-image'))
    await TestRenderer.act(async () => { fail(new Error('Stale encoding failed')); await picking })
    expect(composer.current.sendError).toBeNull()
  })

  it('selects a valid image from the library and lets it be removed', async () => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///pic.jpg', mimeType: 'image/jpeg', fileName: 'pic.jpg', fileSize: 2048 },
      ],
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })

    expect(composer.current.selectedImage?.uri).toBe('file:///resized.jpg')
    expect(composer.current.imagePreview).toBe('file:///resized.jpg')
    expect(composer.current.sendError).toBeNull()

    await TestRenderer.act(() => {
      composer.current.removeImage()
    })
    expect(composer.current.selectedImage).toBeNull()
    expect(composer.current.imagePreview).toBeNull()
  })

  it.each([false, true])('submits a selected image with fixed bytes and MIME type (resend: %s)', async resend => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///pic.jpg', mimeType: 'image/jpeg', fileName: 'pic.jpg', fileSize: 2048 },
      ],
    })
    if (resend) mocks.openChatStream.mockRejectedValueOnce(new TypeError('Disconnected'))
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })
    TestRenderer.act(() => composer.current.setInput('log my walk'))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })

    expect(mocks.openChatStream).toHaveBeenCalledTimes(resend ? 2 : 1)
    expect(appendFormPart).toHaveBeenCalledWith('message', 'log my walk')
    expect(composer.current.sendError).toBeNull()
    const payload = mocks.openChatStream.mock.calls[0]?.[0]
    expect(await encodeImagePart(payload)).toBe(`content-disposition: form-data; name="image"; filename="pic.jpg"\r\ncontent-type: image/jpeg\r\n\r\n${'x'.repeat(mocks.fileSize)}\r\n`)
    if (resend) expect(mocks.openChatStream.mock.calls[1]?.[0]).toBe(payload)
    appendFormPart.mockRestore()
  })

  it('reads a valid text file, folds it into the sent message, and clears it', async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [documentPickerAsset()],
    })
    mocks.readFileText.mockResolvedValue('Walk\nRead')
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledOnce())
    })
    expect(composer.current.selectedTextFile).toEqual({
      name: 'notes.txt',
      content: 'Walk\nRead',
    })

    TestRenderer.act(() => composer.current.setInput('Import these'))
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })

    expect(appendFormPart).toHaveBeenCalledWith(
      'message',
      'Import these\n\nchat.fileAttached:{"name":"notes.txt"}\nWalk\nRead',
    )
    expect(composer.current.selectedTextFile).toBeNull()
    appendFormPart.mockRestore()
  })

  it('rejects unsupported files in the extracted attachments hook without selecting them', async () => {
    mocks.getDocumentAsync.mockResolvedValue({ canceled: false, assets: [documentPickerAsset({ name: 'notes.pdf', uri: 'file:///notes.pdf' })] })
    const setSendError = vi.fn()
    let attachments!: ReturnType<typeof useChatComposerAttachments>
    function Harness() {
      const { t } = useTranslation()
      attachments = useChatComposerAttachments({ t, setSendError })
      return null
    }
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => { tree = TestRenderer.create(<Harness />); mountedTrees.push(tree); await Promise.resolve() })
    await TestRenderer.act(async () => { await attachments.openTextFilePicker() })
    expect(setSendError).toHaveBeenCalledWith('chat.fileError')
    expect(attachments.selectedTextFile).toBeNull()
    expect(attachments.selectedImage).toBeNull()
    expect(mocks.readFileText).not.toHaveBeenCalled()
  })

  it('rejects an unsupported text-file extension', async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [documentPickerAsset({ name: 'notes.pdf', uri: 'file:///notes.pdf' })],
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.getDocumentAsync).toHaveBeenCalledOnce())
    })

    expect(composer.current.sendError).toBe('chat.fileError')
    expect(composer.current.selectedTextFile).toBeNull()
    expect(mocks.readFileText).not.toHaveBeenCalled()
  })

  it('rejects a text file over 1 MiB', async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [documentPickerAsset({ size: 1024 * 1024 + 1 })],
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.getDocumentAsync).toHaveBeenCalledOnce())
    })

    expect(composer.current.sendError).toBe('chat.fileSizeError')
    expect(composer.current.selectedTextFile).toBeNull()
    expect(mocks.readFileText).not.toHaveBeenCalled()
  })

  it('rejects a text file over 1 MiB when the picker omits its size', async () => {
    mocks.fileSize = 1024 * 1024 + 1
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [documentPickerAsset()],
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.getDocumentAsync).toHaveBeenCalledOnce())
    })

    expect(composer.current.sendError).toBe('chat.fileSizeError')
    expect(composer.current.selectedTextFile).toBeNull()
    expect(mocks.readFileText).not.toHaveBeenCalled()
  })

  it('reads a small text file when the picker omits its size', async () => {
    mocks.fileSize = 2048
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [documentPickerAsset()],
    })
    mocks.readFileText.mockResolvedValue('Walk\nRead')
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledOnce())
    })

    expect(composer.current.sendError).toBeNull()
    expect(composer.current.selectedTextFile).toEqual({
      name: 'notes.txt',
      content: 'Walk\nRead',
    })
  })

  it('surfaces a text-file read failure', async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [documentPickerAsset({ name: 'notes.md', uri: 'file:///notes.md' })],
    })
    mocks.readFileText.mockRejectedValue(new Error('read failed'))
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledOnce())
    })

    expect(composer.current.sendError).toBe('chat.fileReadError')
    expect(composer.current.selectedTextFile).toBeNull()
  })

  it('does nothing when the document picker is canceled', async () => {
    mocks.getDocumentAsync.mockResolvedValue({ canceled: true, assets: null })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.getDocumentAsync).toHaveBeenCalledOnce())
    })

    expect(composer.current.sendError).toBeNull()
    expect(composer.current.selectedTextFile).toBeNull()
    expect(mocks.readFileText).not.toHaveBeenCalled()
  })

  it('removes text-file and image attachments independently by id', async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [documentPickerAsset()],
    })
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///pic.jpg', mimeType: 'image/jpeg', fileName: 'pic.jpg', fileSize: 2048 },
      ],
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledOnce())
      await composer.current.openFilePicker()
    })
    expect(composer.current.composerProps.attachments).toHaveLength(2)

    TestRenderer.act(() => composer.current.composerProps.onAttachRemove?.('chat-file'))
    expect(composer.current.selectedTextFile).toBeNull()
    expect(composer.current.selectedImage?.fileName).toBe('pic.jpg')

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledTimes(2))
    })
    TestRenderer.act(() => composer.current.composerProps.onAttachRemove?.('chat-image'))
    expect(composer.current.selectedTextFile?.name).toBe('notes.txt')
    expect(composer.current.selectedImage).toBeNull()
  })

  it('allows a file-only send and blocks an image-only send', async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [documentPickerAsset()],
    })
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///pic.jpg', mimeType: 'image/jpeg', fileName: 'pic.jpg', fileSize: 2048 },
      ],
    })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      composer.current.composerProps.onAttachFile?.()
      await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledOnce())
    })
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })
    expect(mocks.openChatStream).toHaveBeenCalledOnce()

    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })
    await TestRenderer.act(async () => {
      await composer.current.sendMessage()
    })
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
  })

  it('blocks image selection when the media-library permission is denied', async () => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: false })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })

    expect(mocks.launchImageLibraryAsync).not.toHaveBeenCalled()
    expect(composer.current.sendError).toBe('chat.imagePermissionError')
    expect(composer.current.selectedImage).toBeNull()
  })

  it('rejects an unsupported image type with the type error copy', async () => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///doc.pdf', mimeType: 'application/pdf', fileName: 'doc.pdf', fileSize: 2048 },
      ],
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })

    expect(composer.current.sendError).toBe('chat.imageError')
    expect(composer.current.selectedImage).toBeNull()
  })

  it('does nothing when the image picker is canceled', async () => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({ canceled: true, assets: [] })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })

    expect(composer.current.selectedImage).toBeNull()
    expect(composer.current.sendError).toBeNull()
  })

  it('keeps the speech error visible after its former timeout', async () => {
    vi.useFakeTimers()
    mocks.state.speechError = 'mic failed'
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await Promise.resolve()
    })

    expect(composer.current.composerProps.errorMessage).toBe('mic failed')
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(composer.current.composerProps.errorMessage).toBe('mic failed')
  })

  it('formats the recording duration as m:ss', async () => {
    mocks.state.recordingDuration = 65
    const composer = await renderComposer()

    expect(composer.current.recordingTime).toBe('1:05')
  })

  it('flags the AI message limit for a capped non-pro user', async () => {
    mocks.state.profile = createMockProfile({
      hasProAccess: false,
      aiMessagesUsed: 20,
      aiMessagesLimit: 20,
    })
    const composer = await renderComposer()

    expect(composer.current.atMessageLimit).toBe(true)
    expect(composer.current.showSuggestions).toBe(false)
  })

  it.each([4, 5, 6])('shows the empty invitation only below the daily limit with %s messages used', async (aiMessagesUsed) => {
    mocks.state.profile = createMockProfile({ hasProAccess: false, aiMessagesUsed, aiMessagesLimit: 5 })
    function Harness() {
      const chat = useChatComposer({ isOnline: true, offlineTitle: 'Offline' })
      return <Conversation chat={chat} />
    }
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Harness />)
      mountedTrees.push(tree)
      await Promise.resolve()
    })
    const texts = visibleMessageTexts(tree)
    const suggestionGroups = tree.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) =>
      typeof node.type === 'string' && node.props.accessibilityLabel === 'shell.composer.suggestionsLabel')
    const links = tree.root.findAll((node: { props: { href?: string } }) => typeof node.props.href === 'string').map((node: { props: { href: string } }) => node.props.href)

    expect(useChatStore.getState().messages).toEqual([])
    if (aiMessagesUsed < 5) {
      expect(texts).toContain('shell.composer.placeholder')
      expect(texts).toContain('aiDisclosure.notMedicalAdvice')
      expect(suggestionGroups).toHaveLength(1)
      expect(inputHosts(tree)).toHaveLength(1)
      expect(links).toEqual([])
    } else {
      expect(texts).toContain('chat.limit.title')
      expect(texts.filter(text => text === 'chat.limitReachedError')).toHaveLength(1)
      expect(texts).not.toContain('shell.composer.placeholder')
      expect(suggestionGroups).toHaveLength(0)
      expect(inputHosts(tree)).toHaveLength(0)
      expect(links).toEqual(['/upgrade', '/'])
    }
  })

  it('states only the allowance at the message limit', async () => {
    mocks.state.profile = createMockProfile({
      hasProAccess: false,
      aiMessagesUsed: 20,
      aiMessagesLimit: 20,
      timeZone: 'America/New_York',
    })

    const composer = await renderComposer()
    expect(composer.current.composerProps.limitReason).toBe(
      'shell.composer.limit.reason:{"allowance":20}',
    )
    expect(composer.current.composerProps.limitReason).not.toContain('resetsAt')
    expect(composer.current.composerProps.limitReason).not.toContain('midnight')
  })

  it('shares a selected Today draft with a newly mounted conversation composer', async () => {
    const todayComposer = await renderComposer()

    await TestRenderer.act(() => {
      todayComposer.current.setInput('Help me create a morning walk habit')
    })
    const conversationComposer = await renderComposer()

    expect(conversationComposer.current.composerProps.value).toBe(
      'Help me create a morning walk habit',
    )
  })

  it('ignores an empty send with nothing typed or attached', async () => {
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('   ')
    })

    expect(mocks.openChatStream).not.toHaveBeenCalled()
    expect(useChatStore.getState().messages).toHaveLength(0)
  })

  it('queues a concurrent send while leaving the running reply alone', async () => {
    useChatStore.setState({ isTyping: true })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('hello')
    })

    expect(mocks.openChatStream).not.toHaveBeenCalled()
    expect(useChatStore.getState().queuedPrompts.map(prompt => prompt.content)).toEqual(['hello'])
    expect(composer.current.sendError).toBeNull()
  })

  it.each([
    [false, 5],
    [true, 50],
  ])('enforces the daily allowance for free and Pro, pro=%s', async (hasProAccess, allowance) => {
    mocks.state.profile = createMockProfile({
      hasProAccess,
      aiMessagesUsed: allowance,
      aiMessagesLimit: allowance,
    })
    const composer = await renderComposer()

    expect(composer.current.atMessageLimit).toBe(true)
    expect(composer.current.composerProps.limitReason).toBe(
      `shell.composer.limit.reason:{"allowance":${allowance}}`,
    )
  })

  it('shows the daily allowance instead of sending when the account is already at its limit', async () => {
    mocks.state.profile = createMockProfile({
      hasProAccess: false,
      aiMessagesUsed: 5,
      aiMessagesLimit: 5,
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('plan my morning')
    })

    expect(mocks.openChatStream).not.toHaveBeenCalled()
    expect(useChatStore.getState().messages.at(-1)).toMatchObject({
      role: 'ai',
      content: 'chat.limitReachedError',
    })
    expect(composer.current.sendError).toBeNull()
  })

  it('commits a finished voice transcript after the current draft', async () => {
    mocks.state.isRecording = true
    mocks.state.transcript = 'walked outside'
    const composer = await renderComposer()

    TestRenderer.act(() => composer.current.setInput('I'))
    mocks.state.isRecording = false
    composer.rerender()

    expect(composer.current.composerProps.value).toBe('I walked outside')
  })

  it('omits the voice control when speech is unavailable at the account limit', async () => {
    mocks.state.speechSupported = false
    mocks.state.profile = createMockProfile({
      hasProAccess: false,
      aiMessagesUsed: 20,
      aiMessagesLimit: 20,
    })

    const composer = await renderComposer()

    expect(composer.current.composerProps.state).toBe('atLimit')
    expect(composer.current.composerProps.words.placeholder).toBe('shell.composer.limit.placeholder')
    expect(composer.current.composerProps.onVoice).toBeUndefined()
  })

  it('explains the connection first when offline at the account limit', async () => {
    mocks.state.profile = createMockProfile({ hasProAccess: false, aiMessagesUsed: 20, aiMessagesLimit: 20 })
    const composer = await renderComposer({ isOnline: false })
    expect(composer.current.composerProps.state).toBe('offline')
    expect(composer.current.composerProps.limitReason).toBe('shell.composer.offline.reason')
  })

  it('keeps an active recording stoppable and explains a lost connection', async () => {
    mocks.state.isRecording = true
    const composer = await renderComposer({ isOnline: false })
    expect(composer.current.composerProps.state).toBe('recording')
    expect(composer.current.composerProps.words.offlineReason).toBe('shell.composer.offline.reason')
    expect(composer.current.composerProps.onVoice).toBe(mocks.toggleRecording)
  })

  it('rejects an oversized image with the size error copy', async () => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///large.png',
          mimeType: 'image/png',
          fileName: 'large.png',
          fileSize: 21 * 1024 * 1024,
        },
      ],
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })

    expect(composer.current.sendError).toBe('chat.imageSizeError')
    expect(composer.current.selectedImage).toBeNull()
  })

  it('keeps a failed request queued when retry is attempted offline', async () => {
    mocks.openChatStream.mockRejectedValueOnce(new Error('network unavailable'))
    const options = { isOnline: true, offlineTitle: 'offline sentinel' }
    const composer = await renderComposer(options)

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('log water')
    })
    expect(composer.current.canRetryLastSend).toBe(true)

    options.isOnline = false
    composer.rerender()
    await TestRenderer.act(async () => {
      await composer.current.retryLastSend()
    })

    expect(composer.current.sendError).toBe('offline sentinel')
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
  })

  it('queries the selected day with the visible Today general filter', async () => {
    await renderComposer({ pathname: '/', today: '2026-09-12', selectedDate: '2026-09-11', includeGeneral: true })
    expect(mocks.state.habitFilters.at(-1)).toMatchObject({
      dateFrom: '2026-09-11', dateTo: '2026-09-11', includeOverdue: false, includeGeneral: true,
    })
  })

  it('matches the shared chip builder on primary routes', async () => {
    const habit = createMockHabit({ title: 'Read', linkedGoals: [], isCompleted: false })
    mocks.state.profile = createMockProfile({ lastCompletionDate: null, currentStreak: 0, longestStreak: 0, aiSummaryEnabled: true, hasGoogleConnection: true })
    mocks.state.habitData = { topLevelHabits: [habit], totalCount: 1 }
    for (const [pathname, surface] of [['/', 'today'], ['/calendar', 'calendar'], ['/progress', 'progress'], ['/profile', 'profile']] as const) {
      const expected = buildComposerChips({ surface, status: 'success', habits: [habit], totalHabitCount: 1, profile: mocks.state.profile }).map((chip) => chip.id)
      const composer = await renderComposer({ pathname })
      expect(composer.current.composerProps.suggestions.map((chip) => chip.id)).toEqual(expected)
      composer.unmount()
    }
  })

  it('gates Calendar chips on the Calendar error rather than the Today query', async () => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.habitData = null
    const composer = await renderComposer({ pathname: '/calendar' })
    expect(composer.current.composerProps.suggestions.map((chip) => chip.id)).toEqual([
      'today.logYesterday', 'calendar.slippedThisWeek', 'today.changeTimes',
    ])
    await TestRenderer.act(async () => {
      useUIStore.getState().setCalendarHasError(true)
      await Promise.resolve()
    })
    expect(composer.current.composerProps.suggestions).toEqual([])
  })

  it('queries every habit when choosing Progress goal chips', async () => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    await renderComposer({ pathname: '/progress' })
    expect(mocks.state.habitFilters.at(-1)).toEqual({})
  })

  it('sends a live suggestion label as the transport message', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    const composer = await renderComposer()
    const suggestion = composer.current.composerProps.suggestions.find(chip => chip.id === 'today.startOneHabit')!

    TestRenderer.act(() => suggestion.onSelect())
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())

    expect(appendFormPart).toHaveBeenCalledWith('message', suggestion.label)
    appendFormPart.mockRestore()
  })

  it.each([
    ['en', 'Build a morning routine', 'Build a morning routine'],
    ['pt-BR', 'Montar rotina matinal', 'Montar uma rotina matinal'],
  ] as const)('sends the original morning prompt once from the compact chip in %s', async (locale, label, prompt) => {
    mocks.locale = locale
    await i18n.changeLanguage(locale)
    mocks.translate = i18n.t.bind(i18n)
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.habitData = { topLevelHabits: [], totalCount: 0 }
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    onTestFinished(() => appendFormPart.mockRestore())
    const composer = await renderComposer({ pathname: '/' })
    const suggestion = composer.current.composerProps.suggestions[0]!
    expect(suggestion.id).toBe('today.buildMorningRoutine')
    expect(suggestion.label).toBe(label)
    expect(mocks.openChatStream).not.toHaveBeenCalled()

    TestRenderer.act(() => suggestion.onSelect())
    await vi.waitFor(() => expect(useChatStore.getState().messages.at(-1)?.content).toBe('Hi there'))
    expect(mocks.openChatStream).toHaveBeenCalledOnce()
    expect(appendFormPart.mock.calls.filter(([name]) => name === 'message')).toEqual([['message', prompt]])
    expect(useChatStore.getState().messages.filter(message => message.role === 'user').map(message => message.content)).toEqual([prompt])
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
  })

  it.each(['moveOverdue', 'logHabit', 'trimHabit', 'keepOnlyHabit', 'reviewHabit', 'createGoal'])('sends the complete habit title behind the short %s label', async action => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    const title = 'Read a chapter with "quotes" and accents á '.repeat(5)
    const habit = createMockHabit({ title, isOverdue: true, hasSubHabits: true, isCompleted: action === 'reviewHabit' })
    mocks.state.habitData = { topLevelHabits: [habit], totalCount: 1 }
    mocks.state.profile = createMockProfile({ lastCompletionDate: action === 'keepOnlyHabit' ? '2026-09-08' : null })
    const surface = action === 'createGoal' ? 'progress' : 'today'
    const composer = await renderComposer({ pathname: surface === 'progress' ? '/progress' : '/' })
    const suggestion = composer.current.composerProps.suggestions.find(chip => chip.id === `${surface}.${action}`)!
    expect(suggestion.label).toBe(`shell.composer.chips.${surface}.${action}`)
    TestRenderer.act(() => suggestion.onSelect())
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    expect(appendFormPart).toHaveBeenCalledWith('message', `shell.composer.prompts.${surface}.${action}:${JSON.stringify({ title })}`)
    appendFormPart.mockRestore()
  })

  it.each(['/progress', '/'])('sends the selected goal suggestion from %s without replacing the saved draft', async pathname => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    useChatStore.setState({ draft: 'Unsent note', draftHydrated: true })
    prepareChatRequest(useChatStore.getState(), {
      id: 'goal-detail:reading', label: 'Astra', prompt: 'Help me with my reading goal',
    })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    onTestFinished(() => appendFormPart.mockRestore())
    const composer = await renderComposer({ pathname })
    expect(composer.current.composerProps.suggestions[0]?.id).toBe('goal-detail:reading')
    TestRenderer.act(() => { composer.current.composerProps.suggestions[0]?.onSelect() })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    expect(appendFormPart).toHaveBeenCalledWith('message', 'Help me with my reading goal')
    expect(useChatStore.getState().draft).toBe('Unsent note')
  })

  it.each([
    ['/', 'today.buildMorningRoutine'],
    ['/calendar', 'today.logYesterday'],
    ['/progress', 'progress.stuckThisWeek'],
    ['/profile', 'profile.changeTimezone'],
    ['/habits/reading', 'habitDetail.pauseThisWeek'],
  ])('restores %s suggestions after successfully handling the selected goal request', async (pathname, expectedChip) => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.detail = makeHabitDetail()
    useChatStore.setState({ draft: 'Unsent note', draftHydrated: true })
    prepareChatRequest(useChatStore.getState(), {
      id: 'goal-detail:reading', label: 'Astra', prompt: 'Help me with my reading goal',
    })
    const request = useChatStore.getState().contextualSuggestion
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const options = { pathname: '/progress' }
    const composer = await renderComposer(options)
    TestRenderer.act(() => { composer.current.composerProps.suggestions[0]?.onSelect() })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    expect(useChatStore.getState().contextualSuggestion).toBe(request)
    await TestRenderer.act(async () => {
      stream.enqueue(finalFrame(makeChatResponse()))
      stream.close()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(useChatStore.getState().messages.at(-1)?.content).toBe('Hi there'))
    TestRenderer.act(() => { useUIStore.getState().setAstraConversationOpen(false) })
    options.pathname = pathname
    composer.rerender()
    const chips = composer.current.composerProps.suggestions.map(chip => chip.id)
    expect(chips).toContain(expectedChip)
    expect(chips).not.toContain('goal-detail:reading')
    expect(useChatStore.getState().contextualSuggestion).toBeNull()
    expect(useChatStore.getState().draft).toBe('Unsent note')
  })

  it('retains the failed selected goal request until retry succeeds', async () => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.detail = makeHabitDetail()
    useChatStore.setState({ draft: 'Unsent note', draftHydrated: true })
    prepareChatRequest(useChatStore.getState(), {
      id: 'goal-detail:reading', label: 'Astra', prompt: 'Help me with my reading goal',
    })
    const request = useChatStore.getState().contextualSuggestion
    mocks.openChatStream
      .mockResolvedValueOnce(sseStreamResponse(frame('{"type":"error","status":500,"error":"Unavailable"}')))
      .mockResolvedValueOnce(sseStreamResponse(finalFrame(makeChatResponse())))
    const options = { pathname: '/progress' }
    const composer = await renderComposer(options)
    await TestRenderer.act(async () => { composer.current.composerProps.suggestions[0]?.onSelect(); await Promise.resolve() })
    await vi.waitFor(() => expect(composer.current.canRetryLastSend).toBe(true))
    expect(useChatStore.getState().contextualSuggestion).toBe(request)
    expect(useChatStore.getState().draft).toBe('Unsent note')
    expect(composer.current.composerProps.suggestions[0]?.id).toBe('goal-detail:reading')
    await TestRenderer.act(async () => { await composer.current.retryLastSend() })
    expect(useChatStore.getState().contextualSuggestion).toBeNull()
    expect(useChatStore.getState().draft).toBe('Unsent note')
    expect(mocks.openChatStream).toHaveBeenCalledTimes(2)
    expect(useChatStore.getState().messages.filter(message => message.role === 'user')).toHaveLength(1)
  })

  it.each(['goal-detail:running', 'goal-detail:reading'])('preserves the newer %s request when an earlier selected goal send settles', async id => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.detail = makeHabitDetail()
    useChatStore.setState({ draft: 'Unsent note', draftHydrated: true })
    prepareChatRequest(useChatStore.getState(), {
      id: 'goal-detail:reading', label: 'Astra', prompt: 'Help me with my reading goal',
    })
    const request = useChatStore.getState().contextualSuggestion
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    const options = { pathname: '/progress' }
    const composer = await renderComposer(options)
    TestRenderer.act(() => { composer.current.composerProps.suggestions[0]?.onSelect() })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    TestRenderer.act(() => prepareChatRequest(useChatStore.getState(), {
      id, label: 'Astra', prompt: 'Help me with the newly selected goal',
    }))
    const newerRequest = useChatStore.getState().contextualSuggestion
    expect(newerRequest).not.toBe(request)
    await TestRenderer.act(async () => {
      stream.enqueue(finalFrame(makeChatResponse()))
      stream.close()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(useChatStore.getState().messages.at(-1)?.content).toBe('Hi there'))
    expect(useChatStore.getState().contextualSuggestion).toBe(newerRequest)
    expect(composer.current.composerProps.suggestions[0]?.id).toBe(id)
    expect(useChatStore.getState().draft).toBe('Unsent note')
  })

  it('keeps the selected goal request pending when another suggestion succeeds', async () => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.detail = makeHabitDetail()
    useChatStore.setState({ draft: 'Unsent note', draftHydrated: true })
    prepareChatRequest(useChatStore.getState(), {
      id: 'goal-detail:reading', label: 'Astra', prompt: 'Help me with my reading goal',
    })
    const request = useChatStore.getState().contextualSuggestion
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const options = { pathname: '/progress' }
    const composer = await renderComposer(options)
    await TestRenderer.act(async () => { composer.current.composerProps.suggestions[1]?.onSelect(); await Promise.resolve() })
    await vi.waitFor(() => expect(useChatStore.getState().messages.at(-1)?.content).toBe('Hi there'))
    expect(useChatStore.getState().contextualSuggestion).toBe(request)
    expect(composer.current.composerProps.suggestions[0]?.id).toBe('goal-detail:reading')
    expect(useChatStore.getState().draft).toBe('Unsent note')
  })

  it('keeps a Progress goal request available beside an existing draft', async () => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    useChatStore.setState({ draft: 'Unsent note', contextualSuggestion: {
      id: 'progress-create-goal', label: 'Create a goal', prompt: 'Help me make a goal',
    } })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    const composer = await renderComposer({ pathname: '/progress' })
    expect(composer.current.composerProps.suggestions[0]?.id).toBe('progress-create-goal')
    TestRenderer.act(() => composer.current.composerProps.suggestions[0]?.onSelect())
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    expect(appendFormPart).toHaveBeenCalledWith('message', 'Help me make a goal')
    expect(useChatStore.getState().draft).toBe('Unsent note')
    appendFormPart.mockRestore()
  })

  it.each(['loading', 'error'] as const)('selects the requested Progress goal beside an existing draft while habits are %s', async status => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.habitData = null
    mocks.state.habitsError = status === 'error'
    useChatStore.getState().setDraft('Unsent note')
    prepareChatRequest(useChatStore.getState(), {
      id: 'progress-create-goal', label: 'Create a goal', prompt: 'Help me make a goal',
    })
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    onTestFinished(() => appendFormPart.mockRestore())
    function GoalRequestComposer() {
      const chat = useChatComposer({ pathname: '/progress', isOnline: true, offlineTitle: 'offline' })
      return <ShellComposer {...chat.composerProps} />
    }
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<GoalRequestComposer />)
      mountedTrees.push(tree)
      await Promise.resolve()
    })
    expect(tree.root.findByType('TextInput').props.value).toBe('Unsent note')
    const group = tree.root.findByProps({ accessibilityLabel: 'shell.composer.suggestionsLabel' })
    const chips = group.findAllByType('Pressable')
    expect(chips.length).toBeGreaterThanOrEqual(3)
    expect(chips[0].props.accessibilityLabel).toBe('Create a goal')
    TestRenderer.act(() => chips[0].props.onPress())
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    expect(appendFormPart).toHaveBeenCalledWith('message', 'Help me make a goal')
    expect(tree.root.findByType('TextInput').props.value).toBe('Unsent note')
    expect(useChatStore.getState().draft).toBe('Unsent note')
  })

  it('uses loaded habit detail while the separate day query is unavailable', async () => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.habitData = null
    mocks.state.detail = makeHabitDetail()
    const composer = await renderComposer({ pathname: '/habits/habit-1' })
    expect(composer.current.composerProps.suggestions.map((chip) => chip.id)).toEqual([
      'habitDetail.pauseThisWeek', 'habitDetail.rename',
    ])
  })

  it.each([
    ['en', 'rename', 'Rename', 'Rename the habit "Ler"'],
    ['en', 'pauseThisWeek', 'Pause this week', 'Pause the habit "Ler" this week'],
    ['pt-BR', 'rename', 'Renomear', 'Renomear o hábito "Ler"'],
    ['pt-BR', 'pauseThisWeek', 'Pausar a semana', 'Pausar o hábito "Ler" esta semana'],
  ] as const)('sends the named habit detail request in %s for %s', async (locale, action, label, prompt) => {
    mocks.locale = locale
    await i18n.changeLanguage(locale)
    mocks.translate = i18n.t.bind(i18n)
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.detail = { ...makeHabitDetail(), title: 'Ler' }
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    onTestFinished(() => appendFormPart.mockRestore())
    const composer = await renderComposer({ pathname: '/habits/habit-1' })
    const suggestion = composer.current.composerProps.suggestions.find(chip => chip.id === `habitDetail.${action}`)!
    expect(suggestion.label).toBe(label)
    TestRenderer.act(() => suggestion.onSelect())
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    expect(appendFormPart).toHaveBeenCalledWith('message', expect.stringContaining('Ler'))
    expect(appendFormPart).toHaveBeenCalledWith('message', prompt)
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
  })

  it('sends the first habit detail chip as a pause request', async () => {
    mocks.state.profile = createMockProfile({ lastCompletionDate: null })
    mocks.state.detail = makeHabitDetail()
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse())))
    const appendFormPart = vi.spyOn(FormData.prototype, 'append')
    const composer = await renderComposer({ pathname: '/habits/habit-1' })
    const suggestion = composer.current.composerProps.suggestions[0]!
    expect(suggestion.id).toBe('habitDetail.pauseThisWeek')
    TestRenderer.act(() => suggestion.onSelect())
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    expect(appendFormPart).toHaveBeenCalledWith('message', 'shell.composer.prompts.habitDetail.pauseThisWeek:{"title":"Read"}')
    appendFormPart.mockRestore()
  })

  it('refreshes the habit list after a confirmed breakdown', async () => {
    const composer = await renderComposer()

    queryClient.setQueryData(habitKeys.lists(), [])
    queryClient.setQueryData(habitKeys.searches(), [])

    composer.current.handleBreakdownConfirmed()

    expect(isInvalidated(habitKeys.searches())).toBe(true)
    expect(isInvalidated(habitKeys.lists())).toBe(true)
  })

  it('refreshes the returning profile after a successful live log action', async () => {
    mocks.openChatStream.mockResolvedValue(sseStreamResponse(finalFrame(makeChatResponse({
      actions: [{ type: 'LogHabit', status: 'Success' }],
    }))))
    seedProfile()
    const composer = await renderComposer()

    await TestRenderer.act(async () => { await composer.current.sendMessage('log water') })

    expect(isInvalidated(profileKeys.detail())).toBe(true)
  })

  it('disarms the previous account retry and attachments when the account changes', async () => {
    mocks.openChatStream.mockRejectedValueOnce(new Error('network unavailable'))
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///pic.jpg', mimeType: 'image/jpeg', fileName: 'pic.jpg', fileSize: 2048 },
      ],
    })
    const composer = await renderComposer()
    useUIStore.getState().setAstraConversationOpen(true, 'support')

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('cancel my 9pm meds reminder')
    })
    expect(composer.current.canRetryLastSend).toBe(true)

    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })
    expect(composer.current.selectedImage).not.toBeNull()

    TestRenderer.act(() => advanceAccountGeneration())

    expect(composer.current.canRetryLastSend).toBe(false)
    expect(composer.current.selectedImage).toBeNull()
    expect(composer.current.imagePreview).toBeNull()
    expect(useUIStore.getState().astraEntryPointIntent).toBeUndefined()
  })

  it.each([
    ['final', finalFrame(makeChatResponse({ aiMessage: 'Account A answer' }))],
    ['failure', frame('{"type":"error","error":"Account A failed","status":500}')],
  ])('discards a late %s stream after account replacement', async (_, outcome) => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    seedProfile({ aiMessagesUsed: 2 })
    const reads = watchReads(...RECONCILED_KEYS, habitKeys.lists(), goalKeys.lists())
    const composer = await renderComposer()

    let send!: Promise<void>
    TestRenderer.act(() => { send = composer.current.sendMessage('Account A prompt') })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    TestRenderer.act(() => stream.enqueue(frame('{"type":"step","domain":"habits","access":"read"}')))
    await vi.waitFor(() => expect(composer.current.activeSteps).toHaveLength(1))

    await TestRenderer.act(async () => {
      await useChatStore.getState().resetAccountScopedChat()
      advanceAccountGeneration()
      useChatStore.getState().setDraft('Account B draft')
    })
    await TestRenderer.act(async () => {
      stream.enqueue(frame('{"type":"delta","text":"Account A partial"}'))
      stream.enqueue(outcome)
      stream.close()
      await send
    })

    expect(useChatStore.getState().messages).toEqual([])
    expect(useChatStore.getState().draft).toBe('Account B draft')
    expect(useChatStore.getState().isTyping).toBe(false)
    expect(messagesUsed()).toBe(2)
    expect(reads).not.toHaveBeenCalled()
    expect(composer.current.canRetryLastSend).toBe(false)
    expect(composer.current.sendError).toBeNull()
    expect(composer.current.activeSteps).toEqual([])
  })

  it('finishes a live stream when only the session epoch changes', async () => {
    const stream = controlledSseStreamResponse()
    mocks.openChatStream.mockResolvedValue(stream.response)
    seedProfile({ aiMessagesUsed: 2 })
    const composer = await renderComposer()

    let send!: Promise<void>
    TestRenderer.act(() => { send = composer.current.sendMessage('Keep this send') })
    await vi.waitFor(() => expect(mocks.openChatStream).toHaveBeenCalledOnce())
    TestRenderer.act(() => advanceSessionEpoch())
    await TestRenderer.act(async () => {
      stream.enqueue(finalFrame(makeChatResponse({ aiMessage: 'Still yours' })))
      stream.close()
      await send
    })

    expect(useChatStore.getState().messages.at(-1)?.content).toBe('Still yours')
    expect(messagesUsed()).toBe(3)
  })

  it('discards a text file read after account replacement', async () => {
    mocks.getDocumentAsync.mockResolvedValue({ canceled: false, assets: [documentPickerAsset()] })
    let finishRead!: (content: string) => void
    mocks.readFileText.mockReturnValueOnce(new Promise<string>((resolve) => { finishRead = resolve }))
    const composer = await renderComposer()

    TestRenderer.act(() => composer.current.composerProps.onAttachFile?.())
    await vi.waitFor(() => expect(mocks.readFileText).toHaveBeenCalledOnce())
    TestRenderer.act(() => advanceAccountGeneration())
    await TestRenderer.act(async () => {
      finishRead('Account A secret')
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(composer.current.selectedTextFile).toBeNull()
    expect(composer.current.sendError).toBeNull()
  })

  it('discards an image picker result after account replacement', async () => {
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    let finishPicker!: (result: unknown) => void
    mocks.launchImageLibraryAsync.mockReturnValueOnce(new Promise((resolve) => {
      finishPicker = resolve
    }))
    const composer = await renderComposer()

    let pick!: Promise<void>
    TestRenderer.act(() => { pick = composer.current.openFilePicker() })
    await vi.waitFor(() => expect(mocks.launchImageLibraryAsync).toHaveBeenCalledOnce())
    TestRenderer.act(() => advanceAccountGeneration())
    await TestRenderer.act(async () => {
      finishPicker({
        canceled: false,
        assets: [{ uri: 'file:///account-a.jpg', mimeType: 'image/jpeg', fileName: 'account-a.jpg', fileSize: 2048 }],
      })
      await pick
    })

    expect(composer.current.selectedImage).toBeNull()
    expect(composer.current.imagePreview).toBeNull()
    expect(composer.current.sendError).toBeNull()
  })

  it('keeps the retry and the attachment when only the session epoch moves', async () => {
    mocks.openChatStream.mockRejectedValueOnce(new Error('network unavailable'))
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///pic.jpg', mimeType: 'image/jpeg', fileName: 'pic.jpg', fileSize: 2048 },
      ],
    })
    const composer = await renderComposer()

    await TestRenderer.act(async () => {
      await composer.current.sendMessage('cancel my 9pm meds reminder')
    })
    await TestRenderer.act(async () => {
      await composer.current.openFilePicker()
    })
    expect(composer.current.canRetryLastSend).toBe(true)
    expect(composer.current.selectedImage).not.toBeNull()

    TestRenderer.act(() => advanceSessionEpoch())

    expect(composer.current.canRetryLastSend).toBe(true)
    expect(composer.current.selectedImage).not.toBeNull()
  })

  it('reads the draft back and keeps saving it after an account reset', async () => {
    const getItem = vi.spyOn(AsyncStorage, 'getItem').mockResolvedValue(null)
    const setItem = vi.spyOn(AsyncStorage, 'setItem').mockResolvedValue(undefined)
    const removeItem = vi.spyOn(AsyncStorage, 'removeItem').mockResolvedValue(undefined)
    onTestFinished(() => {
      getItem.mockRestore()
      setItem.mockRestore()
      removeItem.mockRestore()
    })
    useChatStore.setState({ draftHydrated: false })
    const composer = await renderComposer()

    await vi.waitFor(() => expect(getItem).toHaveBeenCalledTimes(1))

    await TestRenderer.act(async () => {
      await useChatStore.getState().resetAccountScopedChat()
    })
    await vi.waitFor(() => expect(getItem).toHaveBeenCalledTimes(2))

    TestRenderer.act(() => composer.current.setInput('log water'))

    expect(setItem).toHaveBeenCalledWith(CHAT_DRAFT_STORAGE_KEY, 'log water')
  })
  it('keeps the actions of a waiting change while the words of an answer come', async () => {
    const translate = mocks.translate
    onTestFinished(() => { mocks.translate = translate })
    mocks.translate = (key: string) => key
    const composer = await renderComposer()
    const actions = () => (['revisePendingOperationForBubble', 'refreshPendingOperationForBubble', 'confirmAndExecutePendingOperation', 'prepareStepUpForBubble', 'verifyStepUpForBubble'] as const).map(name => composer.current[name])
    TestRenderer.act(() => { useChatStore.getState().addMessage({ id: 'live', role: 'ai', content: 'One', timestamp: new Date(0) }) })
    const before = actions()
    TestRenderer.act(() => { useChatStore.getState().appendToMessageContent('live', ' two') })
    expect(composer.current.messages.at(-1)?.content).toBe('One two')
    actions().forEach((action, index) => expect(action).toBe(before[index]))
  })
  it('uses the weekly allowance and the server reset in the account timezone', async () => {
    mocks.state.profile = createMockProfile({ hasProAccess: true, aiMessagesUsed: 100, aiMessagesLimit: 100,
      aiMessagesPeriod: 'week', aiMessagesResetsAt: '2026-11-09T02:00:00Z', timeZone: 'America/Sao_Paulo' })
    const composer = await renderComposer()
    expect(composer.current.composerProps.limitReason).toBe('shell.composer.limit.reasonWeekly:{"allowance":100}')
    expect(composer.current.composerProps.renewalHint).toBe('shell.composer.limit.renewalWeekly:{"day":"Sunday"}')
  })

})

beforeEach(() => { useChatStore.setState({ conversationId: null, dismissedOfferKeys: [] }) })
