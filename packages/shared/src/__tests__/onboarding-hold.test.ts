import { expect, it } from 'vitest'
import { createOnboardingHoldState, type OnboardingHoldState } from '../stores/onboarding-hold'

it('holds the first start back while a page must stay in front, and gives it back after', () => {
  let state: OnboardingHoldState
  state = createOnboardingHoldState((change) => { state = { ...state, ...change } })
  expect(state.held).toBe(false)
  state.setHeld(true)
  expect(state.held).toBe(true)
  state.setHeld(false)
  expect(state.held).toBe(false)
})
