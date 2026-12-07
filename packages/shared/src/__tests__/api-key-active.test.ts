import { describe, expect, it } from 'vitest'
import type { ApiKey } from '../types/api-key'
import { activeApiKeys } from '../utils/api-key-active'

const key = (id: string, expiresAtUtc: string | null, isRevoked = false): ApiKey => ({
  id, name: 'Claude.ai', keyPrefix: `orb_${id}`, scopes: [], isReadOnly: false, expiresAtUtc,
  createdAtUtc: '2026-12-01T00:00:00.000Z', lastUsedAtUtc: null, isRevoked,
})

describe('activeApiKeys', () => {
  const now = new Date('2026-12-07T17:00:00.000Z')

  it('keeps a key with no expiry or a future expiry, as the API cap counts it', () => {
    expect(activeApiKeys([key('a', null), key('b', '2027-12-07T00:00:00.000Z')], now).map((k) => k.id)).toEqual(['a', 'b'])
  })

  it('drops an expired key and a revoked key, so hundreds of expired session keys never reach the cap', () => {
    const expired = Array.from({ length: 500 }, (_, i) => key(`x${i}`, '2026-12-07T12:00:00.000Z'))
    const keys = [...expired, key('r', null, true), key('live', null)]
    expect(activeApiKeys(keys, now).map((k) => k.id)).toEqual(['live'])
  })
})
