import { describe, expect, it } from 'vitest'
import {
  resolveUpgradeEntitlementDenial,
} from '../utils/upgrade'

describe('resolveUpgradeEntitlementDenial', () => {
  it('maps a premium requirement code to a pro upgrade', () => {
    expect(resolveUpgradeEntitlementDenial({ code: 'premium', reason: null, status: null })).toEqual({
      shouldUpgrade: true,
      requirement: 'pro',
      reason: null,
    })
  })

  it('infers a yearly requirement from a 403 reason', () => {
    expect(
      resolveUpgradeEntitlementDenial({ status: 403, code: null, reason: 'Yearly plan required' }),
    ).toEqual({
      shouldUpgrade: true,
      requirement: 'pro',
      reason: 'Yearly plan required',
    })
  })

  it('upgrades on a 403 whose reason only says to upgrade', () => {
    expect(
      resolveUpgradeEntitlementDenial({ status: 403, code: null, reason: 'Please upgrade' }),
    ).toEqual({
      shouldUpgrade: true,
      requirement: 'pro',
      reason: 'Please upgrade',
    })
  })

  it('does not sell an upgrade for a habit ceiling even if its text mentions Pro', () => {
    expect(resolveUpgradeEntitlementDenial({ status: 400, code: 'HABIT_LIMIT_REACHED', reason: 'Same ceiling on Free and Pro' }).shouldUpgrade).toBe(false)
  })

  it('does not upgrade when nothing indicates an entitlement gap', () => {
    expect(resolveUpgradeEntitlementDenial({ status: 500, code: null, reason: 'Server error' })).toEqual({
      shouldUpgrade: false,
      requirement: null,
      reason: 'Server error',
    })
  })
})

