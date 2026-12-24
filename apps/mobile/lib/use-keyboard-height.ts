import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

/** The height that the keyboard of the system covers at the bottom of the screen, or 0. */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(() => Keyboard.metrics()?.height ?? 0)
  useEffect(() => {
    const shown = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (event) => setHeight(event.endCoordinates.height))
    const hidden = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0))
    return () => { shown.remove(); hidden.remove() }
  }, [])
  return height
}
