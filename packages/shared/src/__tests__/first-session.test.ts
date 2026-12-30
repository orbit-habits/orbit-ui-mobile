import { describe, expect, it } from 'vitest'
import { createFirstSession, firstSessionFailure } from '../utils/first-session'
import { RequestTimedOutError } from '../utils/request-time-limit'
import { ApiClientError } from '../utils/error-utils'

function device() {
  const events: Record<string, unknown>[] = []
  let stored: string | null = null
  let off = false
  const start = () => createFirstSession({
    platform: 'ios', build: '42', uuid: () => crypto.randomUUID(),
    read: () => stored, write: value => { stored = value }, optedOut: () => off,
    capture: properties => events.push(properties),
  })
  return { start, events, stored: () => stored, optOut: () => { off = true } }
}

describe('anonymous first session', () => {
  it('keeps one ordered attempt across a redirect, two callbacks and an interrupted save', async () => {
    const { start, events, stored } = device()
    const first = start()
    await first.open('pt-BR', true, true)
    await first.open('pt-BR', true, true)
    await first.select('apple')
    const callback = start()
    await callback.challenge('apple', 'success')
    await Promise.all([callback.authenticated('apple'), callback.authenticated('apple')])
    await callback.save('network')
    const resume = start()
    await resume.save('success')
    await resume.save('duplicate')
    await resume.authenticated('apple')
    await resume.open('en', false, true)
    expect(stored()).toBe('done')
    expect(events.map(e => [e.stage, e.result])).toEqual([
      ['first_open', undefined], ['draft_ready', undefined], ['screen_visible', undefined],
      ['provider_selected', undefined], ['challenge_result', 'success'], ['auth_success', undefined],
      ['challenge_result', 'duplicate'], ['save_result', 'network'], ['save_result', 'success'], ['draft_restored', 'saved'],
    ])
    expect(new Set(events.map(e => e.distinct_id)).size).toBe(1)
    expect(events.every((e, index) => e.sequence === index + 1 && e.locale === 'pt-BR')).toBe(true)
  })

  it.each(['existing_account', 'duplicate', 'no_draft'] as const)('never reports a restored plan for %s', async result => {
    const { start, events } = device()
    const session = start()
    await session.open('en', result !== 'no_draft', true)
    await session.select('google')
    await session.challenge('google', 'cancelled')
    await session.select('magic_code')
    await session.challenge('magic_code', 'expired')
    await session.select('magic_code')
    await session.challenge('magic_code', 'success')
    await session.authenticated('magic_code')
    await session.save(result)
    expect(events.filter(e => e.stage === 'challenge_result').map(e => e.result)).toEqual(['cancelled', 'expired', 'success'])
    expect(events.at(-1)).toMatchObject({ stage: 'save_result', result })
    expect(events.some(e => e.stage === 'draft_restored')).toBe(false)
  })

  it('respects an opt-out before open and while events wait', async () => {
    const deviceOff = device()
    deviceOff.optOut()
    await deviceOff.start().open('en', true)
    expect(deviceOff.stored()).toBeNull()
    expect(deviceOff.events).toEqual([])
    const { start, events, stored } = device()
    const session = start()
    await session.open('en', false)
    await Promise.all([session.select('google'), session.stop()])
    await session.authenticated('google')
    expect(events.map(e => e.stage)).toEqual(['first_open'])
    expect(stored()).toBe('done')
  })

  it('keeps sign-in independent of storage errors', async () => {
    const session = createFirstSession({
      platform: 'web', build: 'unknown', uuid: () => crypto.randomUUID(), optedOut: () => false,
      read: () => { throw new Error('Access denied') }, write: () => {}, capture: () => {},
    })
    await session.open('en', false)
    await session.authenticated('google')
    await session.save('existing_account')
  })

  it.each([
    [new RequestTimedOutError(), 'timeout'],
    [new TypeError('Failed to fetch'), 'network'],
    [new ApiClientError(401, '', { code: 'INVALID_VERIFICATION_CODE' }), 'rejected'],
    [{ status: 401, body: { errorCode: 'CODE_EXPIRED' } }, 'expired'],
    [{ code: 'ERR_REQUEST_CANCELED' }, 'cancelled'],
    [{ status: 409 }, 'duplicate'],
    [new Error('private data'), 'failed'],
  ])('reduces errors to a fixed outcome (%s)', (error, expected) => {
    expect(firstSessionFailure(error)).toBe(expected)
  })
})
