import { beforeEach, describe, expect, it } from 'vitest'

export function describePendingApiKeyPermissionSuite({
  clearStepUpState,
  bindStepUpStateToAccount,
  rememberApiKeyCreationPermission,
  readPendingApiKeyPermission,
  markStepUpVerified,
  clearPendingApiKeyPermission,
}: {
  clearStepUpState: () => void
  bindStepUpStateToAccount: (accountId: string) => void
  rememberApiKeyCreationPermission: (isReadOnly: boolean) => void
  readPendingApiKeyPermission: () => boolean
  markStepUpVerified: (operation: 'keys') => void
  clearPendingApiKeyPermission: () => void
}): void {
  describe('pending API key permission', () => {
    beforeEach(() => {
      clearStepUpState()
      bindStepUpStateToAccount('account-a')
    })

    it('restores permission only after verification and clears it for the next flow', () => {
      rememberApiKeyCreationPermission(true)
      expect(readPendingApiKeyPermission()).toBe(false)
      markStepUpVerified('keys')
      expect(readPendingApiKeyPermission()).toBe(true)
      clearPendingApiKeyPermission()
      expect(readPendingApiKeyPermission()).toBe(false)
    })

    it('retains the intent for the same account and forgets it on account replacement', () => {
      rememberApiKeyCreationPermission(true)
      markStepUpVerified('keys')
      bindStepUpStateToAccount('account-a')
      expect(readPendingApiKeyPermission()).toBe(true)
      bindStepUpStateToAccount('account-b')
      markStepUpVerified('keys')
      expect(readPendingApiKeyPermission()).toBe(false)
      bindStepUpStateToAccount('account-a')
      markStepUpVerified('keys')
      expect(readPendingApiKeyPermission()).toBe(false)
    })

    it('forgets the intent on sign-out and keeps the off choice explicit', () => {
      rememberApiKeyCreationPermission(true)
      clearStepUpState()
      bindStepUpStateToAccount('account-a')
      markStepUpVerified('keys')
      expect(readPendingApiKeyPermission()).toBe(false)
      rememberApiKeyCreationPermission(false)
      expect(readPendingApiKeyPermission()).toBe(false)
    })
  })
}
