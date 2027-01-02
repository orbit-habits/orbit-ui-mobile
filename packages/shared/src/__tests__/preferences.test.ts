import { describe, it, expect } from 'vitest'
import { createShowGeneralOnTodayMigration, parseShowGeneralOnTodayPreference, resolveShowGeneralOnToday } from '../utils/preferences'

describe('parseShowGeneralOnTodayPreference', () => {
  it('returns true for "true"', () => {
    expect(parseShowGeneralOnTodayPreference('true')).toBe(true)
  })

  it('returns false for "false"', () => {
    expect(parseShowGeneralOnTodayPreference('false')).toBe(false)
  })

  it('returns false for null', () => {
    expect(parseShowGeneralOnTodayPreference(null)).toBe(false)
  })

  it('returns false for empty string', () => {
    expect(parseShowGeneralOnTodayPreference('')).toBe(false)
  })

  it('returns false for arbitrary string', () => {
    expect(parseShowGeneralOnTodayPreference('yes')).toBe(false)
  })

  it('returns false for "TRUE" (case-sensitive)', () => {
    expect(parseShowGeneralOnTodayPreference('TRUE')).toBe(false)
  })
})

describe('General list preference', () => {
  it.each([
    [undefined, true, true],
    [null, true, true],
    [true, false, true],
    [false, true, false],
    [null, false, false],
  ])('resolves account value %s and device value %s to %s', (account, device, expected) => {
    expect(resolveShowGeneralOnToday(account, device)).toBe(expected)
  })

  it('sends a legacy choice once and keeps it until the server accepts it', async () => {
    const migrate = createShowGeneralOnTodayMigration()
    let local = true
    let requests = 0
    const storage = { read: () => local, clear: () => { local = false } }
    let accept!: () => void
    const accepted = new Promise<void>((resolve) => { accept = resolve })
    const save = () => { requests += 1; return accepted }

    const first = migrate('account', null, storage, save)
    await migrate('account', null, storage, save)
    expect(requests).toBe(1)
    expect(local).toBe(true)

    accept()
    await first
    expect(local).toBe(false)
    await migrate('account', null, storage, save)
    expect(requests).toBe(1)
  })

  it('imports only when the API explicitly says the choice is unset', async () => {
    const migrate = createShowGeneralOnTodayMigration()
    let local = true
    const storage = { read: () => local, clear: () => { local = false } }
    const save = async () => { throw new Error('unavailable') }

    for (const stored of [undefined, false, true]) await migrate('account', stored, storage, save)
    expect(local).toBe(true)
    await expect(migrate('account', null, storage, save)).rejects.toThrow('unavailable')
    expect(local).toBe(true)
    await migrate('account', null, storage, async () => {})
    expect(local).toBe(false)
  })
})
