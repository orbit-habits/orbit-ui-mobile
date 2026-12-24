import { describe, expect, it } from 'vitest'
import { consumeChatSseStream, createChatSseParser } from '../chat/sse-stream'

const frame = (json: string) => `data: ${json}\n\n`

async function* chunksOf(...chunks: string[]) {
  for (const chunk of chunks) {
    yield chunk
  }
}

describe('createChatSseParser', () => {
  it.each([
    { type: 'started', turnId: 'fe4a8c19-9c97-481a-882d-ed7dea936ec0', state: 'running', replayed: false },
    { type: 'started', turnId: 'fe4a8c19-9c97-481a-882d-ed7dea936ec0', state: 'running', replayed: true },
    { type: 'started', turnId: 'fe4a8c19-9c97-481a-882d-ed7dea936ec0', state: 'completed', replayed: true },
    { type: 'error', status: 503, error: 'The turn was interrupted. Its effects may be partial; do not resend it with another key.', code: 'CHAT_TURN_INTERRUPTED', turnId: 'fe4a8c19-9c97-481a-882d-ed7dea936ec0', state: 'interrupted' },
  ])('preserves keyed turn metadata: %j', (event) => {
    expect(createChatSseParser().feed(frame(JSON.stringify(event)))).toEqual([event])
  })

  it('parses complete events as they arrive', () => {
    const parser = createChatSseParser()

    const events = parser.feed(frame('{"type":"started"}') + frame('{"type":"delta","text":"Hi"}'))

    expect(events).toEqual([
      { type: 'started' },
      { type: 'delta', text: 'Hi' },
    ])
  })

  it('buffers events fragmented across chunks', () => {
    const parser = createChatSseParser()

    expect(parser.feed('data: {"type":"del')).toEqual([])
    expect(parser.feed('ta","text":"He"}\n')).toEqual([])
    expect(parser.feed('\n')).toEqual([{ type: 'delta', text: 'He' }])
  })

  it('handles CRLF separators split across chunks', () => {
    const parser = createChatSseParser()

    expect(parser.feed('data: {"type":"reset"}\r')).toEqual([])
    expect(parser.feed('\n\r\n')).toEqual([{ type: 'reset' }])
  })

  it.each([
    [{ type: 'text', text: 'Hi' }, { type: 'text', text: 'Hi' }],
    [{ type: 'block', kind: 'futureKind', block: {} }, null],
  ])('reads a live part and skips one that it does not know: %j', (part, expected) => {
    expect(createChatSseParser().feed(frame(JSON.stringify({ type: 'part', part })))).toEqual([{ type: 'part', part: expected }])
  })

  it('ignores comment lines and unknown event shapes', () => {
    const parser = createChatSseParser()

    const events = parser.feed(
      ': keepalive\n\n' + frame('{"type":"mystery"}') + frame('{"type":"round","iteration":2}'),
    )

    expect(events).toEqual([{ type: 'round', iteration: 2 }])
  })

  it('parses final events carrying the full chat response', () => {
    const parser = createChatSseParser()
    const response = { aiMessage: 'done', actions: [], correlationId: 'trace-1' }

    const events = parser.feed(frame(JSON.stringify({ type: 'final', response, turnId: 'fe4a8c19-9c97-481a-882d-ed7dea936ec0', state: 'completed' })))

    expect(events).toEqual([
      {
        type: 'final',
        turnId: 'fe4a8c19-9c97-481a-882d-ed7dea936ec0',
        state: 'completed',
        response: expect.objectContaining({ aiMessage: 'done', correlationId: 'trace-1' }),
      },
    ])
  })

  it('parses final events whose action results omit null fields, as the stream serializer does', () => {
    const parser = createChatSseParser()
    const response = {
      aiMessage: 'Sub-habits need Pro.',
      actions: [
        {
          type: 'CreateSubHabit',
          status: 'Failed',
          error: 'Sub-habits are a Pro feature. Upgrade to unlock!',
        },
      ],
      policyDenials: [
        {
          operationId: 'create_sub_habit',
          sourceName: 'create_sub_habit',
          riskClass: 'Low',
          confirmationRequirement: 'None',
          reason: 'Sub-habits are a Pro feature. Upgrade to unlock!',
        },
      ],
    }

    const events = parser.feed(frame(JSON.stringify({ type: 'final', response })))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'final' })
  })

  it('parses error events with and without code', () => {
    const parser = createChatSseParser()

    const events = parser.feed(
      frame('{"type":"error","status":403,"error":"limit","code":"paygate"}') +
        frame('{"type":"error","status":500,"error":"down"}'),
    )

    expect(events).toEqual([
      { type: 'error', status: 403, error: 'limit', code: 'paygate' },
      { type: 'error', status: 500, error: 'down' },
    ])
  })

  it('drops malformed json without breaking subsequent events', () => {
    const parser = createChatSseParser()

    const events = parser.feed(frame('{"type":') + frame('{"type":"started"}'))

    expect(events).toEqual([{ type: 'started' }])
  })
})

describe('consumeChatSseStream', () => {
  it('dispatches each tool step before the final response', async () => {
    const steps: { domain: string; access: string }[] = []
    const outcome = await consumeChatSseStream(
      chunksOf(
        frame('{"type":"step","domain":"habits","access":"read"}') +
          frame('{"type":"step","domain":"goals","access":"write"}') +
          frame('{"type":"final","response":{"aiMessage":"Done","actions":[]}}'),
      ),
      { onDelta: () => {}, onReset: () => {}, onStep: (step) => steps.push(step) },
    )

    expect(steps).toEqual([
      { domain: 'habits', access: 'read' },
      { domain: 'goals', access: 'write' },
    ])
    expect(outcome.kind).toBe('final')
  })

  it('dispatches deltas and resolves on the final event, ignoring trailing chunks', async () => {
    const deltas: string[] = []
    const rounds: number[] = []

    const outcome = await consumeChatSseStream(
      chunksOf(
        frame('{"type":"started"}'),
        frame('{"type":"round","iteration":1}'),
        frame('{"type":"delta","text":"Hel"}') + frame('{"type":"delta","text":"lo"}'),
        frame('{"type":"final","response":{"aiMessage":"Hello","actions":[]}}'),
        frame('{"type":"delta","text":"ignored"}'),
      ),
      {
        onDelta: (text) => deltas.push(text),
        onReset: () => deltas.length = 0,
        onRound: (iteration) => rounds.push(iteration),
      },
    )

    expect(deltas).toEqual(['Hel', 'lo'])
    expect(rounds).toEqual([1])
    expect(outcome).toEqual({
      kind: 'final',
      response: expect.objectContaining({ aiMessage: 'Hello' }),
    })
  })

  it('resolves error outcomes with a null code default', async () => {
    const outcome = await consumeChatSseStream(
      chunksOf(frame('{"type":"error","status":500,"error":"down"}')),
      { onDelta: () => {}, onReset: () => {} },
    )

    expect(outcome).toEqual({ kind: 'error', status: 500, error: 'down', code: null })
  })

  it('invokes reset and resolves incomplete when the source ends without a terminal event', async () => {
    let resets = 0

    const outcome = await consumeChatSseStream(
      chunksOf(frame('{"type":"delta","text":"Hi"}') + frame('{"type":"reset"}')),
      { onDelta: () => {}, onReset: () => resets++ },
    )

    expect(resets).toBe(1)
    expect(outcome).toEqual({ kind: 'incomplete' })
  })
})

describe('unreadable chat stream event', () => {
  it('names the field that the app could not read when the stream ends with no other terminal event', async () => {
    const chunks = (async function* () { yield 'data: {"type":"final","response":{"actions":null}}\n\n' })()
    expect(await consumeChatSseStream(chunks, { onDelta: () => {}, onReset: () => {} }))
      .toEqual({ kind: 'incomplete', unreadable: 'response.actions: invalid_type' })
  })
})
