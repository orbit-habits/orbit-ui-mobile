import { describe, expect, it } from 'vitest'
import { onboardingStepScene } from '../utils/onboarding-scenes'

describe('onboardingStepScene', () => {
  it('gives the habit object to the scene of a step that places Orbit', () => {
    expect(onboardingStepScene('days', 'shoe')).toEqual({ act: 'prize', options: { target: 'sky', name: 'shoe', with: [{ act: 'walk', options: { target: 'week-day', size: 0.42, high: 0.8, beat: 1.1 } }] }, flip: true })
    expect(onboardingStepScene('time', undefined)).toEqual({ act: 'system', options: { target: 'sky', size: 1.4, with: [{ act: 'perch', options: { target: 'ruler-now', x: 0.5, size: 0.5 } }] }, flip: true })
  })

  it('looks at the answers of a question, and at nothing in a summary without an object', () => {
    expect(onboardingStepScene('mode', 'book')).toEqual({ act: 'guide', options: { target: 'sky', name: 'book', looks: [['answer', 0.4, 0.5, 0], ['answer', 0.4, 0.5, 2]] } })
    expect(onboardingStepScene('summary', undefined)).toEqual({ act: 'guide', options: { target: 'sky', name: '', looks: [] } })
    expect(onboardingStepScene('summary', 'glass').act).toBe('beside')
  })
})
