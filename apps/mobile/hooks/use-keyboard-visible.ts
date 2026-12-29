import { useSyncExternalStore } from 'react'
import { Keyboard } from 'react-native'

function subscribe(onChange: () => void) {
  const show = Keyboard.addListener('keyboardDidShow', onChange)
  const hide = Keyboard.addListener('keyboardDidHide', onChange)
  return () => { show.remove(); hide.remove() }
}

export function useKeyboardVisible() {
  return useSyncExternalStore(subscribe, () => Keyboard.isVisible())
}
