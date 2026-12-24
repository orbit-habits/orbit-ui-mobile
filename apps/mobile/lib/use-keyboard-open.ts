import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

/** True while the keyboard of the system covers the bottom of the screen. */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(() => Keyboard.metrics() !== undefined)
  useEffect(() => {
    const shown = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true))
    const hidden = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false))
    return () => { shown.remove(); hidden.remove() }
  }, [])
  return open
}
