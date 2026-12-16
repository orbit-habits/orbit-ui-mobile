import { describe, expect, it } from 'vitest'
import { createPendingApiKeyRevoke } from '../utils/pending-api-key-revoke'

describe('pending API key revoke', () => {
  it('hands the key over once to the account that asked for it', () => {
    const pending = createPendingApiKeyRevoke()
    pending.setPendingApiKeyRevoke({ keyId: 'key-1', accountId: 'user-1' })
    expect(pending.takePendingApiKeyRevoke('user-1')).toBe('key-1')
    expect(pending.takePendingApiKeyRevoke('user-1')).toBeNull()
  })

  it.each(['user-2', null])('drops the key when the held account is %s', (heldAccountId) => {
    const pending = createPendingApiKeyRevoke()
    pending.setPendingApiKeyRevoke({ keyId: 'key-1', accountId: 'user-1' })
    expect(pending.takePendingApiKeyRevoke(heldAccountId)).toBeNull()
    expect(pending.takePendingApiKeyRevoke('user-1')).toBeNull()
  })

  it('forgets the key when a later code step asks for no revoke', () => {
    const pending = createPendingApiKeyRevoke()
    pending.setPendingApiKeyRevoke({ keyId: 'key-1', accountId: 'user-1' })
    pending.setPendingApiKeyRevoke(null)
    expect(pending.takePendingApiKeyRevoke('user-1')).toBeNull()
  })
})
