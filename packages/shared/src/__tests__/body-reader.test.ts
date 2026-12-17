import { describe, expect, it, vi } from 'vitest'
import { getBodyReader, readBodyChunks } from '../utils/body-reader'

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

async function collect(body: Parameters<typeof readBodyChunks>[0]): Promise<string[]> {
  const decoder = new TextDecoder()
  const out: string[] = []
  for await (const chunk of readBodyChunks(body)) out.push(decoder.decode(chunk))
  return out
}

describe('readBodyChunks', () => {
  it('returns no chunks for a null body', async () => {
    expect(await collect(null)).toEqual([])
  })

  it('returns no chunks for an undefined body', async () => {
    expect(await collect(undefined)).toEqual([])
  })

  it('returns no chunks for a response with a null body', async () => {
    const response = new Response(null, { status: 204 })
    expect(response.body).toBeNull()
    expect(await collect(response.body)).toEqual([])
  })

  it('returns every chunk of a real body in order', async () => {
    expect(await collect(streamOf('a', 'b', 'c'))).toEqual(['a', 'b', 'c'])
  })

  it('releases the reader lock when the consumer stops early', async () => {
    const body = streamOf('a', 'b')
    for await (const _chunk of readBodyChunks(body)) break
    expect(body.locked).toBe(false)
  })
})

describe('readBodyChunks cancel', () => {
  it('cancels the body when the consumer stops early, so a later abort has no open stream to reject', async () => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new TextEncoder().encode('a')) },
      cancel() { cancelled = true },
    })
    for await (const _chunk of readBodyChunks(body)) break
    expect(cancelled).toBe(true)
  })

  it('leaves a cloned body open for the other reader when the consumer stops early', async () => {
    let source: ReadableStreamDefaultController<Uint8Array> | undefined
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) { source = controller; controller.enqueue(new TextEncoder().encode('a')) },
    }))
    const other = response.clone().text()
    for await (const _chunk of readBodyChunks(response.body)) break
    source?.enqueue(new TextEncoder().encode('b'))
    source?.close()
    await expect(other).resolves.toBe('ab')
  })

  it('swallows a cancel that rejects', async () => {
    const reader = { read: vi.fn().mockResolvedValueOnce({ done: false, value: new Uint8Array([1]) }), releaseLock: vi.fn(), cancel: vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')) }
    for await (const _chunk of readBodyChunks({ getReader: () => reader })) break
    expect(reader.cancel).toHaveBeenCalledOnce()
    expect(reader.releaseLock).toHaveBeenCalledOnce()
  })

  it('reads a reader that has no cancel', async () => {
    const reader = { read: vi.fn().mockResolvedValue({ done: true }), releaseLock: vi.fn() }
    for await (const _chunk of readBodyChunks({ getReader: () => reader })) break
    expect(reader.releaseLock).toHaveBeenCalledOnce()
  })
})

describe('getBodyReader', () => {
  it('returns a reader that is done at once for a missing body', async () => {
    const reader = getBodyReader(undefined)
    expect(await reader.read()).toEqual({ done: true })
    expect(() => reader.releaseLock()).not.toThrow()
    await expect(reader.cancel?.()).resolves.toBeUndefined()
  })

  it('returns the real reader for a body', async () => {
    const reader = getBodyReader(streamOf('x'))
    expect((await reader.read()).done).toBe(false)
    expect((await reader.read()).done).toBe(true)
  })
})
