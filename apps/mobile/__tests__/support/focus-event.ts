import { __getNativeHost, findNodeHandle } from '@/test-mocks/react-native'

/** The host that the handle of an `AccessibilityInfo.sendAccessibilityEvent` call names. */
export function __getEventHost(handle: unknown) {
  const nativeTag = findNodeHandle(handle)
  return nativeTag === null ? undefined : __getNativeHost(nativeTag)
}

/** Resolves in a later task, as a device mounts a commit after the JS task that made it. */
export function __nextTask() {
  return new Promise<void>((resolve) => { setTimeout(resolve, 0) })
}
