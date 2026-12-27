import { vi } from 'vitest'

export function createMarketingConsentTestState() {
  const performQueuedApiMutation = vi.fn().mockResolvedValue(undefined)
  const patchProfile = vi.fn()
  const state = {
    performQueuedApiMutation,
    patchProfile,
    profile: { marketingEmailConsent: null } as { marketingEmailConsent: boolean | null } | undefined,
    reset() {
      patchProfile.mockClear()
      performQueuedApiMutation.mockClear()
      performQueuedApiMutation.mockResolvedValue(undefined)
      state.profile = { marketingEmailConsent: null }
    },
  }
  return state
}

export function createOptimisticBooleanUseMutationMock() {
  return (options: {
    mutationFn: (vars: boolean) => Promise<unknown>
    onMutate?: (vars: boolean) => unknown
    onError?: (err: unknown, vars: boolean, ctx: unknown) => void
  }) => ({
    isPending: false,
    mutate: (vars: boolean) => {
      const ctx = options.onMutate?.(vars)
      Promise.resolve(options.mutationFn(vars)).catch((err) =>
        options.onError?.(err, vars, ctx),
      )
    },
  })
}
