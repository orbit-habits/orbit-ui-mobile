/**
 * Maximum silence between chat stream events before the client aborts the send
 * and offers retry. The tool rounds of a typed message emit keepalive `round`
 * events, so a healthy message never goes quiet this long.
 */
export const CHAT_STREAM_IDLE_TIMEOUT_MS = 60_000

/**
 * The same limit for the answer to a question card. The API sends no event between
 * `started` and the terminal event of a card answer, so this must outlast its
 * 240 second turn deadline (`ShutdownDrainOptions.Timeout` in orbit-api).
 */
export const CHAT_BLOCK_ANSWER_IDLE_TIMEOUT_MS = 250_000

/** The silence limit of one send. */
export function chatStreamIdleTimeoutMs(request: { blockAnswer?: unknown }): number {
  return request.blockAnswer ? CHAT_BLOCK_ANSWER_IDLE_TIMEOUT_MS : CHAT_STREAM_IDLE_TIMEOUT_MS
}

/**
 * How long the body of a stream that sent its terminal event has to end before the client aborts the
 * request. An abort sooner than the end rejects each other reader of the body, such as a clone. The
 * bound is the chunk timeout the Sentry SDK gives its own clone.
 */
export const CHAT_STREAM_END_GRACE_MS = 5_000
