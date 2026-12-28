/** How long a request to the Orbit API may wait for the first byte of its answer. A slow link that works answers within it: at 50 KB/s and 400 ms the first habit came in 2.5 to 12 seconds, https://github.com/orbit-habits/orbit-tickets/issues/3167 */
export const REQUEST_TIME_LIMIT_MS = 15_000

/** The message that `isNetworkUnavailableError` already reads as a lost connection, so a change that times out takes the path of a lost connection. */
export const REQUEST_TIMED_OUT_MESSAGE = 'Network request timed out'

export class RequestTimedOutError extends TypeError {
  constructor() {
    super(REQUEST_TIMED_OUT_MESSAGE)
    this.name = 'RequestTimedOutError'
  }
}

export function isRequestTimedOut(error: unknown): boolean {
  return error instanceof Error && error.message === REQUEST_TIMED_OUT_MESSAGE
}

type Fetcher<I, R> = (input: I, init: RequestInit) => Promise<R>

/**
 * Sends a request that ends with `RequestTimedOutError` when no answer starts within `limitMs`.
 * The limit stops at the headers, so a slow body is never cut. An abort of the caller stays an abort.
 * WHY: neither the browser nor OkHttp in React Native nor URLSession in Expo puts a limit on a request, https://github.com/orbit-habits/orbit-tickets/issues/3167
 */
export async function fetchWithTimeLimit<I, R>(
  fetcher: Fetcher<I, R>,
  input: I,
  init: RequestInit = {},
  limitMs = REQUEST_TIME_LIMIT_MS,
): Promise<R> {
  const caller = init.signal ?? undefined
  caller?.throwIfAborted()
  const controller = new AbortController()
  const followCaller = () => controller.abort(caller?.reason)
  caller?.addEventListener('abort', followCaller, { once: true })
  const limit = { reached: false }
  const timer = setTimeout(() => {
    limit.reached = true
    controller.abort()
  }, limitMs)
  try {
    return await fetcher(input, { ...init, signal: controller.signal })
  } catch (error) {
    if (limit.reached && !caller?.aborted) throw new RequestTimedOutError()
    throw error
  } finally {
    clearTimeout(timer)
  }
}

const OWN_LIMIT_PATHS: readonly RegExp[] = [
  /^\/api\/chat(?:\/|$)/,
  /^\/api\/ai\//,
  /^\/api\/(?:onboarding|habits)\/suggest-setup$/,
  /^\/api\/tags\/suggest$/,
  /^\/api\/habits\/(?:interpret-date|read-phrase|summary|retrospective)$/,
  /^\/api\/habits\/[^/]+\/reschedule-suggestion$/,
  /^\/api\/uploads\//,
  /^\/api\/events$/,
  /^\/api\/auth\/refresh$/,
  /^\/api\/auth\/session\/refresh$/,
]

/**
 * The limit of a request to the Orbit API at `path` (with or without origin and query), or null when the path keeps its own:
 * it waits for the AI (the conversation and its cards, the suggestions, the reading of a phrase or a date, the summary, the retrospective, speech),
 * or it carries a stream, a file or the renewal of the session.
 */
export function requestTimeLimitFor(path: string): number | null {
  const pathname = path.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0] ?? ''
  return OWN_LIMIT_PATHS.some((pattern) => pattern.test(pathname)) ? null : REQUEST_TIME_LIMIT_MS
}
