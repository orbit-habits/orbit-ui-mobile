export interface PendingApiKeyRevoke {
  keyId: string
  accountId: string
}

export interface PendingApiKeyRevokeStore {
  setPendingApiKeyRevoke: (next: PendingApiKeyRevoke | null) => void
  takePendingApiKeyRevoke: (heldAccountId: string | null) => string | null
}

/**
 * Holds the key whose revoke waits for the e-mail code step. Every code step for keys sets it, so a step with no
 * revoke drops an abandoned one. It hands the key over once, and only to the account that asked for the revoke.
 */
export function createPendingApiKeyRevoke(): PendingApiKeyRevokeStore {
  let pending: PendingApiKeyRevoke | null = null

  return {
    setPendingApiKeyRevoke: (next) => {
      pending = next
    },
    takePendingApiKeyRevoke: (heldAccountId) => {
      const taken = pending
      pending = null
      return taken && taken.accountId === heldAccountId ? taken.keyId : null
    },
  }
}

const defaultPendingApiKeyRevoke = createPendingApiKeyRevoke()
export const setPendingApiKeyRevoke = defaultPendingApiKeyRevoke.setPendingApiKeyRevoke
export const takePendingApiKeyRevoke = defaultPendingApiKeyRevoke.takePendingApiKeyRevoke
