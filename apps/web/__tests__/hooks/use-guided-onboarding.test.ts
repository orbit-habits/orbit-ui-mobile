import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ resolvedConfig: undefined as { features: Record<string, { enabled: boolean; planRequirement: null }> } | undefined }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ resolvedConfig: state.resolvedConfig }) }))

import { useGuidedOnboarding } from '@/hooks/use-guided-onboarding'

describe('useGuidedOnboarding', () => {
  it('is on before the config has loaded, so the first frame is the guided onboarding', () => {
    state.resolvedConfig = undefined
    expect(renderHook(() => useGuidedOnboarding()).result.current).toBe(true)
  })

  it('follows the flag orbit_guided_flows once the config has loaded', () => {
    state.resolvedConfig = { features: { orbit_guided_flows: { enabled: false, planRequirement: null } } }
    expect(renderHook(() => useGuidedOnboarding()).result.current).toBe(false)
    state.resolvedConfig = { features: { orbit_guided_flows: { enabled: true, planRequirement: null } } }
    expect(renderHook(() => useGuidedOnboarding()).result.current).toBe(true)
  })
})
