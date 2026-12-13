import { AccessibilityInfo, type HostInstance } from 'react-native'

/**
 * Moves screen reader focus to `target` after the current commit mounts, and returns a function that cancels the move.
 * Use it when the target can mount in the same React commit as the call: a ref callback or an effect.
 * Android mounts a commit after the JS task that made it, so a focus event that the same task sends reaches no view, and Android drops it.
 */
export function focusAfterMount(target: HostInstance | null): () => void {
  if (!target) return () => {}
  // WHY: completeRoot commits with mountSynchronously false, so the mount waits for the end of the task https://github.com/facebook/react-native/blob/main/packages/react-native/ReactCommon/react/renderer/uimanager/UIManagerBinding.cpp
  const timer = setTimeout(() => { AccessibilityInfo.sendAccessibilityEvent(target, 'focus') }, 0)
  return () => clearTimeout(timer)
}
