import { afterEach, describe, expect, it } from 'vitest'
import {
  addKeptCheck,
  dropKeptCheck,
  forgetKeptChecks,
  keepCheck,
  keptChecksStorageKey,
  markSending,
  readKeptChecks,
  updateKeptCheck,
  type KeptCheck,
} from '@/lib/kept-checks'
import { isSettledOnServer } from '@/lib/kept-check-sender'

const NONE_SENDING = new Set<string>()

function check(overrides: Partial<KeptCheck> = {}): KeptCheck {
  return {
    key: crypto.randomUUID(), habitId: 'water', date: '2026-12-28', intent: 'log',
    madeAtUtc: '2026-12-28T10:00:00.000Z', waited: true, mayHaveArrived: false, ...overrides,
  }
}

afterEach(() => localStorage.clear())

describe('addKeptCheck', () => {
  it('keeps each check with the key it was made with, in the order the person made them', () => {
    const first = check()
    const second = check({ habitId: 'read' })
    const { checks } = addKeptCheck(addKeptCheck([], first, NONE_SENDING).checks, second, NONE_SENDING)
    expect(checks.map((kept) => kept.key)).toEqual([first.key, second.key])
    expect(new Set(checks.map((kept) => kept.key)).size).toBe(2)
  })

  it('cancels a check with its undo when the check never left the browser, so nothing is sent', () => {
    const logged = check()
    const result = addKeptCheck([logged], check({ intent: 'unlog' }), NONE_SENDING)
    expect(result).toEqual({ checks: [], cancelled: true })
  })

  it('keeps the undo behind a check that could have reached the API or that this page is sending', () => {
    const arrived = check({ mayHaveArrived: true })
    expect(addKeptCheck([arrived], check({ intent: 'unlog' }), NONE_SENDING).checks).toHaveLength(2)
    const sending = check()
    expect(addKeptCheck([sending], check({ intent: 'unlog' }), new Set([sending.key])).checks).toHaveLength(2)
  })

  it('cancels only a change of the same habit on the same day', () => {
    const today = check()
    expect(addKeptCheck([today], check({ intent: 'unlog', date: '2026-12-27' }), NONE_SENDING).checks).toHaveLength(2)
    expect(addKeptCheck([today], check({ intent: 'unlog', habitId: 'read' }), NONE_SENDING).checks).toHaveLength(2)
  })
})

describe('isSettledOnServer', () => {
  it('drops a check whose day the API already has done, and an undo whose day the API has open', () => {
    expect(isSettledOnServer({ date: '2026-12-28', intent: 'log' }, [{ date: '2026-12-28' }])).toBe(true)
    expect(isSettledOnServer({ date: '2026-12-28', intent: 'unlog' }, [])).toBe(true)
  })

  it('sends a check whose day is still open and an undo whose day is still done', () => {
    expect(isSettledOnServer({ date: '2026-12-28', intent: 'log' }, [{ date: '2026-12-27' }])).toBe(false)
    expect(isSettledOnServer({ date: '2026-12-28', intent: 'unlog' }, [{ date: '2026-12-28T00:00:00' }])).toBe(false)
  })
})

describe('the kept checks of an account', () => {
  it('are read only by the account that made them', () => {
    keepCheck('first', check())
    expect(readKeptChecks('first')).toHaveLength(1)
    expect(readKeptChecks('second')).toEqual([])
    expect(readKeptChecks(null)).toEqual([])
    expect(localStorage.getItem(keptChecksStorageKey('second'))).toBeNull()
  })

  it('stay after the page closes, with their day, time, intent and key', () => {
    const kept = check({ date: '2026-12-27', takenAtUtc: '2026-12-28T02:55:00.000Z', waited: false })
    keepCheck('first', kept)
    const stored = JSON.parse(localStorage.getItem(keptChecksStorageKey('first'))!) as KeptCheck[]
    expect(stored).toEqual([kept])
  })

  it('cancel a check and its undo in storage, and the undo of a check that is being sent waits behind it', () => {
    const logged = check()
    keepCheck('first', logged)
    expect(keepCheck('first', check({ intent: 'unlog' }))).toEqual({ cancelled: true })
    expect(readKeptChecks('first')).toEqual([])

    keepCheck('first', logged)
    markSending(logged.key, true)
    expect(keepCheck('first', check({ intent: 'unlog' }))).toEqual({ cancelled: false })
    markSending(logged.key, false)
    expect(readKeptChecks('first').map((kept) => kept.intent)).toEqual(['log', 'unlog'])
  })

  it('leave storage when they are sent or forgotten', () => {
    const logged = check()
    keepCheck('first', logged)
    updateKeptCheck('first', logged.key, { mayHaveArrived: true })
    expect(readKeptChecks('first')[0]?.mayHaveArrived).toBe(true)
    dropKeptCheck('first', logged.key)
    expect(localStorage.getItem(keptChecksStorageKey('first'))).toBeNull()

    keepCheck('first', check())
    keepCheck('second', check())
    forgetKeptChecks('first')
    expect(readKeptChecks('first')).toEqual([])
    expect(readKeptChecks('second')).toHaveLength(1)
  })

  it('ignore a stored value that is not a list of checks', () => {
    localStorage.setItem(keptChecksStorageKey('first'), '{"key":1}')
    expect(readKeptChecks('first')).toEqual([])
    localStorage.setItem(keptChecksStorageKey('first'), 'not json')
    expect(readKeptChecks('first')).toEqual([])
  })
})
