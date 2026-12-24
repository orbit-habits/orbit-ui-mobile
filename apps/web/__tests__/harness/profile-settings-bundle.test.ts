import { describe, expect, it } from 'vitest'
import { bundleProfilePreferences } from '@/__tests__/support/profile-settings-browser'

describe('Profile geometry bundle compilation', () => {
  it('compiles the actual preferences composition without a browser', () => {
    expect(bundleProfilePreferences().length).toBeGreaterThan(0)
  })
})
