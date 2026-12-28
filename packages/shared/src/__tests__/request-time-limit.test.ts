import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import { API } from '../api/endpoints'
import { shouldRetryQuery } from '../query/retry'
import { isNetworkUnavailableError } from '../utils/network-error'
import { fetchWithTimeLimit, isRequestTimedOut, REQUEST_TIME_LIMIT_MS, requestTimeLimitFor, RequestTimedOutError } from '../utils/request-time-limit'
import { createRepeatKey } from '../utils/repeat-key'

function heldServer() {
  let answer: ((response: Response) => void) | null = null
  const fetcher = (_input: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
    answer = resolve
    init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })
  return { fetcher, answer: (response: Response) => answer?.(response) }
}

describe('fetchWithTimeLimit', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('ends a request with no answer at 15 seconds with the message of a lost connection', async () => {
    const server = heldServer()
    const request = fetchWithTimeLimit(server.fetcher, '/api/habits')
    const outcome = request.then(() => 'answered', (error: unknown) => error)
    await vi.advanceTimersByTimeAsync(REQUEST_TIME_LIMIT_MS - 1)
    await Promise.resolve()
    let settled = false
    void outcome.then(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const error = await outcome
    expect(error).toBeInstanceOf(RequestTimedOutError)
    expect((error as Error).message).toBe('Network request timed out')
    expect(isNetworkUnavailableError(error)).toBe(true)
  })

  it('keeps an abort of the caller an abort', async () => {
    const server = heldServer()
    const caller = new AbortController()
    const request = fetchWithTimeLimit(server.fetcher, '/api/habits', { signal: caller.signal })
    caller.abort()
    const error = await request.catch((reason: unknown) => reason)
    expect(isRequestTimedOut(error)).toBe(false)
    expect((error as Error).name).toBe('AbortError')
  })

  it('never cuts an answer that starts in time, however long its body takes', async () => {
    const server = heldServer()
    const request = fetchWithTimeLimit(server.fetcher, '/api/habits')
    await vi.advanceTimersByTimeAsync(REQUEST_TIME_LIMIT_MS - 100)
    server.answer(new Response('[]'))
    const response = await request
    await vi.advanceTimersByTimeAsync(REQUEST_TIME_LIMIT_MS * 2)
    expect(await response.text()).toBe('[]')
  })
})

describe('requestTimeLimitFor', () => {
  it.each([API.habits.list, API.habits.log('h1'), API.habits.calendarMonth + '?dateFrom=2026-12-01', API.goals.create, API.tags.create, API.profile.get, `http://localhost:3000${API.habits.list}`])('limits %s to 15 seconds', (path) => {
    expect(requestTimeLimitFor(path)).toBe(REQUEST_TIME_LIMIT_MS)
  })

  it.each([API.chat.stream, API.chat.transcribe, API.chat.previewHabitSuggestion, API.ai.pendingOperationRefresh('op'), API.habits.suggestSetup, API.onboarding.suggestSetup, API.tags.suggest, API.habits.readPhrase, API.habits.interpretDate, API.habits.summary, API.habits.retrospective, API.habits.rescheduleSuggestion('h1'), API.uploads.sign, API.events.stream, API.auth.refresh, '/api/auth/session/refresh'])('keeps the own limit of %s', (path) => {
    expect(requestTimeLimitFor(path)).toBeNull()
  })
})

describe('a read with no answer', () => {
  it('is sent again one time, so the error moment comes at about 31 seconds', () => {
    const timedOut = new RequestTimedOutError()
    expect(shouldRetryQuery(0, timedOut)).toBe(true)
    expect(shouldRetryQuery(1, timedOut)).toBe(false)
  })
})

describe('createRepeatKey', () => {
  it('keeps the key for the same answers and makes a new one for new answers', () => {
    let next = 0
    const keys = createRepeatKey(() => `key-${++next}`)
    expect(keys.keyFor({ title: 'Read' })).toBe('key-1')
    expect(keys.keyFor({ title: 'Read' })).toBe('key-1')
    expect(keys.keyFor({ title: 'Run' })).toBe('key-2')
    keys.forget()
    expect(keys.keyFor({ title: 'Run' })).toBe('key-3')
  })
})
