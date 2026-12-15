import { afterEach, expect, it, vi } from 'vitest'
import { AccessibilityInfo, type HostInstance } from 'react-native'
import { focusAfterMount } from '@/lib/focus-after-mount'

const host = { __nativeTag: 7 } as unknown as HostInstance

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

it('sends no focus event in the task that mounts the target, and one focus event for the target in the next task', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const send = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  focusAfterMount(host)
  expect(send).not.toHaveBeenCalled()
  vi.runOnlyPendingTimers()
  expect(send).toHaveBeenCalledExactlyOnceWith(host, 'focus')
})

it('sends nothing when the target unmounts before the next task', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const send = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  const cancel = focusAfterMount(host)
  cancel()
  vi.runOnlyPendingTimers()
  expect(send).not.toHaveBeenCalled()
})

it('sends nothing for a missing target', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const send = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  focusAfterMount(null)()
  vi.runOnlyPendingTimers()
  expect(send).not.toHaveBeenCalled()
})
