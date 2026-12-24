import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

/** True while VoiceOver or TalkBack is on. */
export function useScreenReader() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setOn)
    const watch = AccessibilityInfo.addEventListener('screenReaderChanged', setOn)
    return () => watch.remove()
  }, [])
  return on
}
