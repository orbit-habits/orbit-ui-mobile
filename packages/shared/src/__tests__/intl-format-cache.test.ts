import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDateTimeFormat } from '../utils/intl-format-cache'

const lateEvening = new Date('2026-09-26T02:00:00Z')

describe('getDateTimeFormat', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('gives the date of the new time zone after the device moves to it', () => {
    vi.stubEnv('TZ', 'UTC')
    expect(getDateTimeFormat('en-US', { day: 'numeric' }).format(lateEvening)).toBe('26')
    vi.stubEnv('TZ', 'America/Sao_Paulo')
    expect(getDateTimeFormat('en-US', { day: 'numeric' }).format(lateEvening)).toBe('25')
  })

  it('keeps the named time zone when the device moves', () => {
    vi.stubEnv('TZ', 'UTC')
    const before = getDateTimeFormat('en-US', { day: 'numeric', timeZone: 'America/Sao_Paulo' })
    vi.stubEnv('TZ', 'Asia/Tokyo')
    expect(getDateTimeFormat('en-US', { day: 'numeric', timeZone: 'America/Sao_Paulo' })).toBe(before)
  })
})
