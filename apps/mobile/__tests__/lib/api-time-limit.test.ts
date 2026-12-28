import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { isNetworkUnavailableError, REQUEST_TIME_LIMIT_MS } from '@orbit/shared/utils'
import { apiClient } from '@/lib/api-client'

// WHY: the server takes each request and answers only when the test says so, and a request ends only by its signal, as fetch does: https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal
function silentServer() {
  const answers: ((response: Response) => void)[] = []
  vi.stubGlobal('fetch', (_input: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    const signal = init?.signal
    signal?.addEventListener('abort', () => reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError')), { once: true })
    answers.push(resolve)
  }))
  return { answer: (index: number, response: Response) => answers[index]!(response), count: () => answers.length }
}

async function outcomeAt<T>(request: Promise<T>, milliseconds: number) {
  const outcome = request.then((value) => ({ value }), (error: unknown) => ({ error }))
  let settled: { value: T } | { error: unknown } | 'pending' = 'pending'
  void outcome.then((result) => { settled = result })
  await vi.advanceTimersByTimeAsync(milliseconds)
  return () => settled
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the phone ends a request to the API that gets no answer', () => {
  it('ends with "Network request timed out" at 15 seconds, which the app reads as a lost connection', async () => {
    silentServer()
    const read = await outcomeAt(apiClient(API.habits.list, { anonymous: true }), REQUEST_TIME_LIMIT_MS - 1)
    expect(read()).toBe('pending')

    await vi.advanceTimersByTimeAsync(1)
    const settled = read() as { error: Error }
    expect(settled.error.message).toBe('Network request timed out')
    expect(isNetworkUnavailableError(settled.error)).toBe(true)
  })

  it('keeps an abort of the caller an abort', async () => {
    silentServer()
    const caller = new AbortController()
    const read = await outcomeAt(apiClient(API.habits.list, { anonymous: true, signal: caller.signal }), 1000)
    caller.abort()
    await vi.advanceTimersByTimeAsync(0)

    const settled = read() as { error: Error }
    expect(settled.error.name).toBe('AbortError')
    expect(isNetworkUnavailableError(settled.error)).toBe(false)
  })

  it('never cuts an answer that started in time, also when its body comes later', async () => {
    const server = silentServer()
    const read = await outcomeAt(apiClient<{ ok: boolean }>(API.habits.list, { anonymous: true }), REQUEST_TIME_LIMIT_MS - 1000)
    let finishBody!: (text: string) => void
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        finishBody = (text) => { controller.enqueue(new TextEncoder().encode(text)); controller.close() }
      },
    })
    server.answer(0, new Response(body as never, { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await vi.advanceTimersByTimeAsync(REQUEST_TIME_LIMIT_MS)
    finishBody('{"ok":true}')
    await vi.advanceTimersByTimeAsync(0)

    expect(read()).toEqual({ value: { ok: true } })
  })

  it.each([
    API.chat.stream, API.chat.transcribe, API.chat.refineHabitSuggestion, API.ai.pendingOperationConfirm('operation-1'),
    API.habits.suggestSetup, API.onboarding.suggestSetup, API.habits.readPhrase, API.habits.interpretDate,
    API.habits.summary, API.habits.retrospective, API.habits.rescheduleSuggestion('habit-1'), API.tags.suggest,
  ])('keeps the own limit of %s, which waits for the AI', async (path) => {
    silentServer()
    const read = await outcomeAt(apiClient(path, { anonymous: true, method: 'POST', body: '{}' }), REQUEST_TIME_LIMIT_MS * 4)
    expect(read()).toBe('pending')
  })

  it('keeps no limit on an upload', async () => {
    silentServer()
    const form = new FormData()
    form.append('file', 'voice')
    const read = await outcomeAt(apiClient(API.habits.list, { anonymous: true, method: 'POST', body: form }), REQUEST_TIME_LIMIT_MS * 4)
    expect(read()).toBe('pending')
  })
})

// WHY: each raw fetch of the phone app that waits for the Orbit API and has no 15 second limit names its reason here, and a new one goes through apiClient or fetchWithTimeLimit, or joins this list: https://github.com/orbit-habits/orbit-tickets/issues/3167
const OWN_LIMIT = new Map([
  ['lib/api-client.ts', 'sends the paths of `requestTimeLimitFor` that keep their own limit, and uploads, with no new limit'],
  ['stores/auth-store.ts', 'the refresh of the session has its own limit of 60 seconds'],
  ['lib/account-event-stream.ts', 'the live event stream stays open for as long as the app shows'],
  ['lib/chat-stream.ts', 'the conversation streams the answer of the AI'],
])

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    if (['node_modules', '__tests__', 'android', 'ios', '.expo', 'test-mocks', 'dist'].includes(name)) return []
    const path = join(directory, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [path] : []
  })
}

describe('each raw fetch of the phone app', () => {
  it('has a time limit or a written reason', () => {
    const root = join(__dirname, '..', '..')
    const found = new Map<string, number>()
    for (const file of sourceFiles(root)) {
      const lines = readFileSync(file, 'utf8').split('\n')
      for (const line of lines) {
        if (!/(?<![.\w])(?:fetch|expoFetch)\(/.test(line) || line.includes('fetchWithTimeLimit(')) continue
        const name = relative(root, file)
        found.set(name, (found.get(name) ?? 0) + 1)
      }
    }
    expect([...found.keys()].filter((name) => !OWN_LIMIT.has(name))).toEqual([])
    expect([...OWN_LIMIT.keys()].filter((name) => !found.has(name))).toEqual([])
  })
})
