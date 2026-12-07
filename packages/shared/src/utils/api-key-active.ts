import type { ApiKey } from '../types/api-key'

/**
 * The keys that the API counts against `maxActiveApiKeys`: not revoked and not expired. It matches
 * `ActiveApiKeyPredicate` in orbit-api. Each Claude.ai session gets an OAuth key that expires the same day,
 * so a count of every listed key reaches the limit after a few sessions and hides the create button.
 */
export function activeApiKeys(keys: readonly ApiKey[], now: Date = new Date()): ApiKey[] {
  const at = now.getTime()
  return keys.filter((key) => !key.isRevoked && (key.expiresAtUtc === null || Date.parse(key.expiresAtUtc) > at))
}
