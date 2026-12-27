import { captureException } from '@sentry/nextjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/desktop-release/route'
import { getQueryClient } from '@/lib/query-client'
import { takeDesktopChatCheckpoint, writeDesktopChatCheckpoint } from '@/lib/desktop-chat-checkpoint'
import {
  canReloadDesktopWeb, desktopShellVersion,
  reloadDesktopWeb, shellSupportsWeb, watchDesktopWebRelease,
} from '@/lib/desktop-web-release'
import { blockDesktopWebReload, desktopChatCheckpointKey, forgetDesktopChatCheckpoint, hasWebReloadBlockers } from '@/lib/web-reload-state'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import { holdAccount } from '@/__tests__/support/account-change'
import compatibility from '@/web-compatibility.json'

vi.mock('@/lib/posthog', () => ({ identifyPostHogUser: vi.fn(), resetPostHogUser: vi.fn() }))
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))
const currentCommit = 'a'.repeat(40)
const nextCommit = 'b'.repeat(40)
const reload = vi.fn()
const cleanups: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  sessionStorage.clear()
  localStorage.clear()
  getQueryClient().clear()
  holdAccount('desktop-account')
  useChatStore.setState(useChatStore.getInitialState())
  useUIStore.setState(useUIStore.getInitialState())
  document.body.innerHTML = ''
  vi.stubEnv('WEB_COMMIT_SHA', nextCommit)
  vi.stubGlobal('fetch', vi.fn(async () => GET()))
  vi.stubGlobal('location', { reload })
  reload.mockClear()
  vi.mocked(captureException).mockClear()
})
afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('publishes uncached build identity through the real route and admits legacy shells at the initial floor', async () => {
  const response = GET()
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.json()).toEqual({ commit: nextCommit, minimumShellVersion: compatibility.minimumShellVersion })
  expect(desktopShellVersion()).toBeNull()
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  expect(desktopShellVersion()).toBe('0.0.0')
  vi.stubGlobal('__ORBIT_DESKTOP_VERSION__', '0.1.2')
  expect(desktopShellVersion()).toBe('0.1.2')
  expect(shellSupportsWeb('0.1.2', '0.1.2')).toBe(true)
  expect(shellSupportsWeb('0.10.0', '0.2.9')).toBe(true)
  expect(shellSupportsWeb('0.1.2', '0.1.3')).toBe(false)
})

it('waits for streaming to settle and offers the update without reloading the conversation', async () => {
  useChatStore.getState().addMessage({ id: 'question', role: 'user', content: 'Help me plan', timestamp: new Date() })
  useChatStore.setState({ isTyping: true, streamingMessageId: 'reply', draft: 'A follow-up' })
  useUIStore.getState().setAiConversationOpen(true)
  const available = vi.fn()
  cleanups.push(watchDesktopWebRelease('0.1.2', currentCommit, available))
  await vi.advanceTimersByTimeAsync(5000)
  expect(available).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()
  useChatStore.getState().addMessage({ id: 'reply', role: 'ai', content: 'Start with water', timestamp: new Date() })
  useChatStore.setState({ isTyping: false, streamingMessageId: null })
  await vi.advanceTimersByTimeAsync(5000)
  expect(reload).not.toHaveBeenCalled()
  expect(available).toHaveBeenCalledExactlyOnceWith({ commit: nextCommit, minimumShellVersion: compatibility.minimumShellVersion })
  expect(await reloadDesktopWeb(reload)).toBe(true)
  const checkpoint = await takeDesktopChatCheckpoint('desktop-account')
  expect(checkpoint?.conversationOpen).toBe(true)
  expect(checkpoint?.chat.messages.map(message => message.content)).toEqual(['Help me plan', 'Start with water'])
  expect(checkpoint?.chat.messages[0]!.timestamp).toBeInstanceOf(Date)
  expect(checkpoint?.chat.draft).toBe('A follow-up')
  expect(await takeDesktopChatCheckpoint('desktop-account')).toBeNull()
})

it('does not reload for the same build, and retries an offline or malformed metadata read', async () => {
  vi.stubEnv('WEB_COMMIT_SHA', currentCommit)
  const available = vi.fn()
  cleanups.push(watchDesktopWebRelease('0.1.2', currentCommit, available))
  await vi.advanceTimersByTimeAsync(2000)
  expect(reload).not.toHaveBeenCalled()
  vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(reload).not.toHaveBeenCalled()
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ commit: 'malformed' }))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(reload).not.toHaveBeenCalled()
  vi.stubEnv('WEB_COMMIT_SHA', nextCommit)
  window.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(2000)
  expect(available).toHaveBeenCalledOnce()
  expect(reload).not.toHaveBeenCalled()
})

function timeOutNextPoll(rejection: () => Error) {
  const timeout = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(timeout.signal)
  vi.mocked(fetch).mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
    init!.signal!.addEventListener('abort', () => reject(rejection()))
  }))
  return () => timeout.abort(new DOMException('The operation timed out.', 'TimeoutError'))
}
const webKitAbort = () => new DOMException('Fetch is aborted', 'AbortError')

it.each([
  ['WebKit', webKitAbort],
  ['Chromium', () => new DOMException('signal timed out', 'TimeoutError')],
])('does not report a %s timeout of the release poll', async (_engine, rejection) => {
  const timeOut = timeOutNextPoll(rejection)
  cleanups.push(watchDesktopWebRelease('0.1.2', currentCommit, vi.fn()))
  await vi.advanceTimersByTimeAsync(0)
  timeOut()
  await vi.advanceTimersByTimeAsync(2000)
  expect(fetch).toHaveBeenCalledOnce()
  expect(captureException).not.toHaveBeenCalled()
})

it('does not report a failed fetch of the release poll', async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  cleanups.push(watchDesktopWebRelease('0.1.2', currentCommit, vi.fn()))
  await vi.advanceTimersByTimeAsync(2000)
  expect(fetch).toHaveBeenCalledOnce()
  expect(captureException).not.toHaveBeenCalled()
})

it.each([
  ['a server error response', () => new Response(null, { status: 503 }), 'Cannot check desktop web release: 503'],
  ['a malformed release body', () => Response.json({ commit: 'malformed' }), undefined],
])('reports %s of the release poll once', async (_name, createResponse, message) => {
  vi.mocked(fetch).mockResolvedValueOnce(createResponse())
  cleanups.push(watchDesktopWebRelease('0.1.2', currentCommit, vi.fn()))
  await vi.advanceTimersByTimeAsync(2000)
  expect(captureException).toHaveBeenCalledOnce()
  if (message) expect(vi.mocked(captureException).mock.calls[0]![0]).toEqual(new Error(message))
})

it('offers a new release on the poll after a timeout', async () => {
  const timeOut = timeOutNextPoll(webKitAbort)
  const available = vi.fn()
  cleanups.push(watchDesktopWebRelease('0.1.2', currentCommit, available))
  await vi.advanceTimersByTimeAsync(0)
  timeOut()
  await vi.advanceTimersByTimeAsync(2000)
  expect(available).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(available).toHaveBeenCalledExactlyOnceWith({ commit: nextCommit, minimumShellVersion: compatibility.minimumShellVersion })
  expect(captureException).not.toHaveBeenCalled()
})

it('preserves the current window if storage is unavailable, then retries the reload', async () => {
  const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
  cleanups.push(watchDesktopWebRelease('0.1.2', currentCommit, vi.fn()))
  await vi.advanceTimersByTimeAsync(2000)
  await expect(reloadDesktopWeb(reload)).rejects.toThrow('full')
  expect(reload).not.toHaveBeenCalled()
  storage.mockRestore()
  expect(await reloadDesktopWeb(reload)).toBe(true)
  expect(reload).toHaveBeenCalledOnce()
})

it('guards edits, selections, overlays and attachment or voice blockers', () => {
  expect(canReloadDesktopWeb()).toBe(true)
  const unblock = blockDesktopWebReload()
  expect(canReloadDesktopWeb()).toBe(false)
  unblock()
  document.body.innerHTML = '<input aria-label="Draft" />'
  document.querySelector('input')!.focus()
  expect(canReloadDesktopWeb()).toBe(false)
  document.body.innerHTML = '<form><input /></form>'
  expect(canReloadDesktopWeb()).toBe(false)
  document.body.innerHTML = ''
  useUIStore.setState({ selectedHabitIds: new Set(['habit']) })
  expect(canReloadDesktopWeb()).toBe(false)
  useUIStore.setState({ selectedHabitIds: new Set(), openOverlayIds: ['modal:edit'] })
  expect(canReloadDesktopWeb()).toBe(false)
  useUIStore.setState({ openOverlayIds: [], showCreateModal: true })
  expect(canReloadDesktopWeb()).toBe(false)
  useUIStore.setState({ showCreateModal: false })
  expect(canReloadDesktopWeb()).toBe(true)
})

it('waits for an actual query mutation to finish', async () => {
  const client = getQueryClient()
  let finish!: () => void
  const mutation = client.getMutationCache().build(client, { mutationFn: () => new Promise<void>(resolve => { finish = resolve }) })
  const pending = mutation.execute(undefined)
  await Promise.resolve()
  expect(canReloadDesktopWeb()).toBe(false)
  await vi.advanceTimersByTimeAsync(0)
  finish()
  await pending
  expect(canReloadDesktopWeb()).toBe(true)
})

it('drops an expired or foreign checkpoint and clears it on account reset', async () => {
  await writeDesktopChatCheckpoint('desktop-account', useChatStore.getState(), true)
  expect(await takeDesktopChatCheckpoint('other-account')).toBeNull()
  await writeDesktopChatCheckpoint('desktop-account', useChatStore.getState(), true)
  vi.advanceTimersByTime(5 * 60_000)
  expect(await takeDesktopChatCheckpoint('desktop-account')).toBeNull()
  await writeDesktopChatCheckpoint('desktop-account', useChatStore.getState(), true)
  const removeItem = Storage.prototype.removeItem
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key: string) {
    if (this === localStorage) throw new DOMException('denied', 'SecurityError')
    removeItem.call(this, key)
  })
  holdAccount('replacement-account')
  expect(sessionStorage.length).toBe(0)
  expect(await takeDesktopChatCheckpoint('desktop-account')).toBeNull()
})

it('does not reload or retain a checkpoint when the account changes during image persistence', async () => {
  let complete!: (response: Response) => void
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
  useChatStore.getState().addMessage({ id: 'image', role: 'user', content: 'Look', imageUrl: 'blob:preview', timestamp: new Date() })
  const pending = reloadDesktopWeb(reload)
  await vi.dynamicImportSettled()
  holdAccount('replacement-account')
  complete(new Response('image', { headers: { 'Content-Type': 'image/png' } }))
  await vi.dynamicImportSettled()
  expect(await pending).toBe(false)
  expect(reload).not.toHaveBeenCalled()
  expect(await takeDesktopChatCheckpoint('desktop-account')).toBeNull()
})

it('retains image bytes and MIME type across a successful reload checkpoint', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response('image', { headers: { 'Content-Type': 'image/png' } }))
  useChatStore.getState().addMessage({ id: 'image', role: 'user', content: 'Look', imageUrl: 'blob:preview', timestamp: new Date() })
  const pending = reloadDesktopWeb(reload)
  await vi.dynamicImportSettled()
  expect(await pending).toBe(true)
  expect(reload).toHaveBeenCalledOnce()
  expect((await takeDesktopChatCheckpoint('desktop-account'))?.chat.messages[0]?.imageUrl).toBe('data:image/png;base64,aW1hZ2U=')
})

it('stops checks and reloads after unmount', async () => {
  const stop = watchDesktopWebRelease('0.1.2', currentCommit, vi.fn())
  stop()
  const count = vi.mocked(fetch).mock.calls.length
  await vi.advanceTimersByTimeAsync(120_000)
  window.dispatchEvent(new Event('focus'))
  expect(fetch).toHaveBeenCalledTimes(count)
  expect(reload).not.toHaveBeenCalled()
})

it('retains independent reload blockers until each owner releases its work', () => {
  const finishAttachment = blockDesktopWebReload()
  const finishVoice = blockDesktopWebReload()
  expect(hasWebReloadBlockers()).toBe(true)
  finishAttachment()
  finishAttachment()
  expect(hasWebReloadBlockers()).toBe(true)
  expect(canReloadDesktopWeb()).toBe(false)
  finishVoice()
  expect(hasWebReloadBlockers()).toBe(false)
  expect(canReloadDesktopWeb()).toBe(true)
})

it.each(['not json', '{}', '{"accountId":"desktop-account","expiresAt":"later"}'])(
  'consumes malformed checkpoints from both storage scopes: %s', async stored => {
    sessionStorage.setItem(desktopChatCheckpointKey, stored)
    localStorage.setItem(desktopChatCheckpointKey, stored)
    expect(await takeDesktopChatCheckpoint('desktop-account')).toBeNull()
    expect(sessionStorage.getItem(desktopChatCheckpointKey)).toBeNull()
    expect(localStorage.getItem(desktopChatCheckpointKey)).toBeNull()
  },
)

it('clears the persistent checkpoint even when session storage cleanup fails', () => {
  localStorage.setItem(desktopChatCheckpointKey, 'retained conversation')
  const removeItem = Storage.prototype.removeItem
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key: string) {
    if (this === sessionStorage) throw new DOMException('denied', 'SecurityError')
    removeItem.call(this, key)
  })
  expect(() => forgetDesktopChatCheckpoint()).toThrow('denied')
  expect(localStorage.getItem(desktopChatCheckpointKey)).toBeNull()
})

it('does not reload or persist an incomplete conversation when image retention fails', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 404 }))
  useChatStore.getState().addMessage({ id: 'image', role: 'user', content: 'Look', imageUrl: 'blob:missing', timestamp: new Date() })
  const retained = reloadDesktopWeb(reload)
  const rejected = expect(retained).rejects.toThrow('Cannot retain conversation image across web release')
  await vi.dynamicImportSettled()
  await rejected
  expect(reload).not.toHaveBeenCalled()
  expect(await takeDesktopChatCheckpoint('desktop-account')).toBeNull()
})
