import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ resolvedConfig: undefined as { features: Record<string, { enabled: boolean; planRequirement: null }> } | undefined }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ resolvedConfig: state.resolvedConfig }) }))

import { useGuidedOnboarding } from '@/hooks/use-guided-onboarding'

async function read(): Promise<boolean> {
  let value: boolean | undefined
  function Probe() { value = useGuidedOnboarding(); return null }
  let tree: ReturnType<typeof create> | undefined
  await act(() => { tree = create(createElement(Probe)) })
  await act(() => tree!.unmount())
  return value!
}

describe('useGuidedOnboarding', () => {
  it('is on before the config has loaded, so the first frame is the guided onboarding', async () => {
    state.resolvedConfig = undefined
    expect(await read()).toBe(true)
  })

  it('follows the flag orbit_guided_flows once the config has loaded', async () => {
    state.resolvedConfig = { features: { orbit_guided_flows: { enabled: false, planRequirement: null } } }
    expect(await read()).toBe(false)
    state.resolvedConfig = { features: { orbit_guided_flows: { enabled: true, planRequirement: null } } }
    expect(await read()).toBe(true)
  })
})
