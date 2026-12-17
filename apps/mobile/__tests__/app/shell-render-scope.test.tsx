import React, { type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
// WHY: the aliased theme double has no surfaces for the root layout. This support file, loaded first, restores the real hook https://vitest.dev/config/#alias
import '@/__tests__/support/habit-detail-api'
import TodayScreen from '@/app/(tabs)/index'
import RootLayout from '@/app/_layout'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
interface Fiber { elementType: { name?: string } | null; child: Fiber | null; sibling: Fiber | null; memoizedProps: unknown }
const { counts, TestRenderer, route } = vi.hoisted(() => {
  const counts: Record<string, number> = {}, seen = new WeakSet<object>()
  const { expo } = globalThis as unknown as { expo: { modules: Record<string, object> } }
  expo.modules = new Proxy(expo.modules, { get: (modules, name: string) => modules[name] ?? (modules[name] = {}) })
  function read(fiber: Fiber) {
    const name = fiber.elementType?.name ?? ''
    const output = ['Shell412', 'DestinationTabBar', 'TodayScreenContent'].includes(name) ? fiber.child?.memoizedProps as object : undefined
    if (output && !seen.has(output)) { seen.add(output); counts[name] = (counts[name] ?? 0) + 1 }
    for (const linked of [fiber.child, fiber.sibling]) if (linked) read(linked)
  }
  // WHY: React reads this hook only at load, and test-setup.ts loaded react-test-renderer first. https://github.com/aidenybai/bippy
  Reflect.set(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', { supportsFiber: true, inject: () => 1, onCommitFiberUnmount: () => {}, onCommitFiberRoot: (_id: number, root: { current: Fiber }) => read(root.current) })
  for (const key of Object.keys(require.cache)) if (key.includes('react-test-renderer')) delete require.cache[key]
  return { counts, TestRenderer: require('react-test-renderer') as typeof import('react-test-renderer'), route: { pathname: '/', page: null as ReactNode, router: {}, params: {} } }
})
vi.mock('expo-router', () => ({ DarkTheme: { colors: {} }, DefaultTheme: { colors: {} }, ThemeProvider: ({ children }: { children?: ReactNode }) => children, useGlobalSearchParams: () => route.params, useLocalSearchParams: () => route.params, usePathname: () => route.pathname, useSegments: () => ['(tabs)'], useRouter: () => route.router, useFocusEffect: () => {}, useIsFocused: () => true, Stack: Object.assign(() => route.page, { Protected: () => null, Screen: () => null }) }))
vi.mock('expo-router/react-navigation', () => ({}))
vi.mock('@siteed/audio-studio', () => ({ AudioStudioModule: {}, useAudioRecorder: () => ({ isRecording: false, stopRecording: vi.fn(), startRecording: vi.fn() }) }))
vi.mock('react-native-marked', () => ({ default: () => null, Renderer: class {}, MarkedTokenizer: class {} }))
vi.mock('sp-react-native-in-app-updates', () => ({ default: class { checkNeedsUpdate = () => Promise.resolve({ shouldUpdate: false }); addStatusUpdateListener() {} addIntentSelectionListener() {} removeStatusUpdateListener() {} removeIntentSelectionListener() {} }, IAUUpdateKind: {} }))
vi.mock('expo-font', () => ({ useFonts: () => [true, null], isLoaded: () => true }))
vi.mock('expo-linking', () => ({ useLinkingURL: () => null }))
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: async () => {}, hideAsync: async () => {} }))
vi.mock('@expo-google-fonts/geist', () => ({ Geist_400Regular: '', Geist_500Medium: '', Geist_600SemiBold: '' }))
vi.mock('@expo-google-fonts/geist-mono', () => ({ GeistMono_400Regular: '', GeistMono_500Medium: '' }))
vi.mock('@expo-google-fonts/space-grotesk', () => ({ SpaceGrotesk_500Medium: '', SpaceGrotesk_600SemiBold: '' }))
vi.mock('@sentry/react-native', () => ({ wrap: (component: unknown) => component, captureException: () => {} }))
vi.mock('expo/fetch', () => ({ fetch: (url: string, init: RequestInit) => fetch(url, init) }))
let reply: ReadableStreamDefaultController<Uint8Array> | undefined, tree: import('react-test-renderer').ReactTestRenderer | undefined
const reset = () => { for (const name in counts) delete counts[name] }
const pause = (ms: number) => TestRenderer.act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))
const input = () => tree!.root.findAll((node) => node.type === ('TextInput' as React.ElementType) && node.props.accessibilityLabel === 'shell.composer.inputLabel')[0]!
const submit = () => TestRenderer.act(() => { (input().props.onSubmitEditing as () => void)() })
const stream = async (text: string) => { await TestRenderer.act(() => { reply!.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'delta', text })}\n\n`)) }); await pause(20) }
async function typeInShell(pathname: string, conversationOpen: boolean, chatStatus = 200) {
  vi.stubGlobal('fetch', (url: string) => {
    const path = new URL(url).pathname
    if (path === API.profile.get) return Promise.resolve(Response.json(createMockProfile({ hasImportedCalendar: true, hasSeenImportPrompt: true, themePreference: 'dark' })))
    if (path !== API.chat.stream || chatStatus !== 200) return Promise.resolve(new Response(null, { status: path === API.chat.stream ? chatStatus : 404 }))
    return Promise.resolve(new Response(new ReadableStream<Uint8Array>({ start: (controller) => { reply = controller } }) as unknown as ConstructorParameters<typeof Response>[0]))
  })
  await SecureStore.setItemAsync('auth_token', `e30.${Buffer.from(JSON.stringify({ sub: 'account-a', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`)
  Object.assign(route, { pathname, page: <TodayScreen /> })
  useUIStore.setState({ astraConversationOpen: conversationOpen })
  await useChatStore.getState().resetAccountScopedChat()
  await TestRenderer.act(() => tree?.unmount())
  reset()
  await TestRenderer.act(() => { tree = TestRenderer.create(<RootLayout />) })
  await pause(1000)
  expect(Object.keys(counts)).toEqual(expect.arrayContaining(['Shell412', 'DestinationTabBar', 'TodayScreenContent']))
  reset()
  for (const value of ['O', 'Or', 'Orb', 'Orbi', 'Orbit']) await TestRenderer.act(() => { (input().props.onChangeText as (next: string) => void)(value) })
  expect(input().props.value).toBe('Orbit')
  expect(counts).toEqual({})
}
it('renders no shell, tab bar or Hoje for 5 typed characters and 5 streamed tokens', async () => {
  await typeInShell('/', true)
  await submit()
  await vi.waitFor(() => expect(reply).toBeDefined())
  await stream('Reply ')
  await pause(300)
  reset()
  for (const token of 'abcde') await stream(token)
  expect(useChatStore.getState().messages.at(-1)?.content).toBe('Reply abcde')
  expect(counts).toEqual({})
})
it('renders no shell, tab bar or Hoje when the send fails', async () => {
  await typeInShell('/', true, 500)
  await submit()
  await pause(300)
  expect(tree!.root.findAll((node) => node.props.accessibilityRole === 'alert').map((node) => node.props.children as string)).toContain('chat.sendError')
  expect(counts).toEqual({})
})
it('renders no shell, tab bar or Hoje for typing in the pinned composer with the conversation closed', async () => {
  await typeInShell('/habits/habit-1', false)
  expect(useUIStore.getState().astraConversationOpen).toBe(false)
})
