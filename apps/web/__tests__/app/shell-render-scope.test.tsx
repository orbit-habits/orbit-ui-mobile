import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import AppLayout from '@/app/(app)/layout'
import { TodayPageClient } from '@/app/(app)/today-page-client'
import { useAuthStore } from '@/stores/auth-store'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
interface Fiber { elementType: { name?: string } | null; child: Fiber | null; sibling: Fiber | null; memoizedProps: unknown }
const renders = vi.hoisted(() => {
  const counts: Record<string, number> = {}
  const seen = new WeakSet<object>()
  function read(fiber: Fiber) {
    const name = fiber.elementType?.name ?? ''
    const output = ['ShellWide', 'BottomTabBar', 'TodayPageClient'].includes(name) ? fiber.child?.memoizedProps as object : undefined
    if (output && !seen.has(output)) { seen.add(output); counts[name] = (counts[name] ?? 0) + 1 }
    if (fiber.child) read(fiber.child)
    if (fiber.sibling) read(fiber.sibling)
  }
  // WHY: react-dom reads this hook when it loads and hands it each committed tree. https://github.com/aidenybai/bippy
  Reflect.set(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', { supportsFiber: true, inject: () => 1, onCommitFiberUnmount: () => {}, onCommitFiberRoot: (_id: number, root: { current: Fiber }) => read(root.current) })
  return { counts, reset: () => { for (const name in counts) delete counts[name] } }
})
const next = vi.hoisted(() => ({ pathname: '/', router: { push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }, params: {}, search: new URLSearchParams(), t: (key: string) => key }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => ({ value: makeAccessToken('account-a') }) }) }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en' }))
vi.mock('next/navigation', () => ({ useRouter: () => next.router, useParams: () => next.params, useSearchParams: () => next.search, usePathname: () => next.pathname }))
vi.mock('next-intl', () => ({ useTranslations: () => next.t, useLocale: () => 'en' }))
let reply: ReadableStreamDefaultController<Uint8Array> | undefined
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))
async function stream(text: string) {
  await act(async () => { reply!.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'delta', text })}\n\n`)) })
  await pause(20)
}

async function typeInShell(pathname: string, conversationOpen: boolean, chatStatus = 200) {
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input, 'http://localhost').pathname
    if (path === API.profile.get) return Response.json(createMockProfile({ hasImportedCalendar: true, hasSeenImportPrompt: true }))
    // WHY: a failed query tries again after 0.5 and 1.5 seconds, and its error then draws the shell. https://tanstack.com/query/latest/docs/framework/react/guides/query-retries
    if (path === API.habits.list) return Response.json({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 0 })
    if (path !== API.chat.stream) return new Response(null, { status: 404 })
    if (chatStatus !== 200) return new Response(null, { status: chatStatus })
    return new Response(new ReadableStream<Uint8Array>({ start: (controller) => { reply = controller } }))
  })
  next.pathname = pathname
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Ada', email: 'ada@example.com' })
  useUIStore.setState({ aiConversationOpen: conversationOpen })
  useChatStore.getState().resetAccountScopedChat()
  renders.reset()
  render(<AppLayout>{pathname === '/' ? <TodayPageClient initialToday="2026-09-12" initialHabits={null} /> : null}</AppLayout>)
  await waitForLazyContent()
  let field = await screen.findByRole('textbox')
  await pause(300)
  expect(Object.keys(renders.counts)).toEqual(expect.arrayContaining(pathname === '/' ? ['ShellWide', 'BottomTabBar', 'TodayPageClient'] : ['ShellWide']))
  renders.reset()
  const prefix = conversationOpen ? '' : 'O'
  if (!conversationOpen) {
    act(() => field.focus())
    expect(useUIStore.getState().aiConversationOpen).toBe(false)
    expect(renders.counts).toEqual({})
    fireEvent.change(field, { target: { value: prefix } })
    await waitForLazyContent()
    field = await screen.findByRole('textbox')
    expect(field).toHaveValue(prefix)
    expect(useUIStore.getState().aiConversationOpen).toBe(true)
    renders.reset()
  }
  const draft = conversationOpen ? 'Orbit' : 'Orbit!'
  for (let length = prefix.length + 1; length <= draft.length; length++) {
    await act(async () => { fireEvent.change(field, { target: { value: draft.slice(0, length) } }) })
  }
  expect(field).toHaveValue(draft)
  expect(renders.counts).toEqual({})
  return field
}

it('renders no shell, tab bar or Hoje for 5 typed characters and 5 streamed tokens', async () => {
  const field = await typeInShell('/', true)
  await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }) })
  await waitFor(() => expect(reply).toBeDefined())
  await stream('Reply ')
  await pause(300)
  renders.reset()
  for (const token of 'abcde') await stream(token)
  await waitFor(() => expect(useChatStore.getState().messages.at(-1)?.content).toBe('Reply abcde'))
  expect(renders.counts).toEqual({})
}, 30_000)
it('renders no shell, tab bar or Hoje when the send fails', async () => {
  const field = await typeInShell('/', true, 500)
  await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }) })
  expect(await screen.findByText('chat.sendError')).toHaveAttribute('role', 'alert')
  await pause(300)
  expect(renders.counts).toEqual({})
})

it('keeps focus in the pinned field until typing opens Orbit, then avoids shell renders for five more letters', async () => {
  await typeInShell('/habits/habit-1', false)
  expect(useUIStore.getState().aiConversationOpen).toBe(true)
})
