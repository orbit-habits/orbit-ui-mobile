import { Keyboard } from 'react-native'

/**
 * The back key of a React Native `Modal`. Android closes an open keyboard with this key and gives the same key to the `Modal` too,
 * so one press closed the keyboard and the page. The first press now closes the keyboard only, as on every other page.
 */
export function closeOnBack(close: () => void): void {
  // WHY: the listener of the dialog gets the key after the back callback of the keyboard. https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/views/modal/ReactModalHostView.kt#L307-L321
  if (!Keyboard.isVisible()) close()
}
