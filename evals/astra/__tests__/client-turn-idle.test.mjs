import { afterEach, expect, it, vi } from 'vitest'
import { openConversation, sendTurn } from '../core/client-turn.mjs'
import { offlineCredentials } from './fixtures/credentials.mjs'

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const frame = (event) => new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)

// orbit-api sends the started event of a card answer, then nothing until the final event.
function answerAfter(silenceMs) {
  return async (_url, { signal }) => new Response(new ReadableStream({ start(stream) {
    stream.enqueue(frame({ type: 'started' }))
    const timer = setTimeout(() => {
      stream.enqueue(frame({ type: 'final', response: { aiMessage: 'Simplified', actions: [] } }))
      stream.close()
    }, silenceMs)
    signal.addEventListener('abort', () => { clearTimeout(timer); stream.error(new DOMException('Aborted', 'AbortError')) })
  } }))
}

it.each([
  ['a card answer', { blockId: '22222222-2222-4222-8222-222222222222', selectedIds: [], freeText: 'Too much' }, 'final'],
  ['a typed message', undefined, 'failed'],
])('waits for %s as long as a shipped client does', async (_name, blockAnswer, kind) => {
  offlineCredentials()
  vi.stubEnv('ORBIT_EVAL_TOKEN', 'offline-token')
  vi.stubGlobal('fetch', answerAfter(150_000))
  vi.useFakeTimers()
  const conversation = openConversation({ credentialKey: 'ORBIT_EVAL_TOKEN' })
  const pending = sendTurn(conversation, { content: 'Too much', ...(blockAnswer ? { blockAnswer } : {}) })
  await vi.advanceTimersByTimeAsync(150_000)
  expect((await pending).kind).toBe(kind)
})
