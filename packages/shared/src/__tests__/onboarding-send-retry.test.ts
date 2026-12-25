import { describe, expect, it } from 'vitest'
import { onboardingSendRetryDelay } from '../utils/onboarding-send-retry'

describe('onboardingSendRetryDelay', () => {
  it('waits longer after each failed try, and never longer than five minutes', () => {
    expect([1, 2, 3, 4, 5, 40].map(onboardingSendRetryDelay)).toEqual([5000, 15000, 60000, 300000, 300000, 300000])
  })
})
