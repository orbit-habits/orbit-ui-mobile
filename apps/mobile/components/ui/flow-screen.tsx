import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Keyboard, Modal, Platform, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { FlowWindowProvider, type FlowWindowResultClose } from '@/components/ui/flow-window'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { KeyboardAwareView } from '@/components/ui/keyboard-aware-scroll-view'
import { createTokensV2 } from '@/lib/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useAppTheme } from '@/lib/use-app-theme'

interface FlowScreenProps {
  label: string
  onDismiss: () => void
  presentation?: 'overlay' | 'route'
  open?: boolean
  onDismissed?: () => void
  result?: ReactNode
  children: ReactNode
}

function useKeyboardOpen() {
  const [open, setOpen] = useState(() => Keyboard.metrics() !== undefined)
  useEffect(() => {
    const shown = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true))
    const hidden = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false))
    return () => { shown.remove(); hidden.remove() }
  }, [])
  return open
}

/** The one host of a one-question flow on Android and iOS. Every flow mounts inside it, and so does its result dialog. */
export function FlowScreen({ label, onDismiss, presentation = 'overlay', open = true, onDismissed, result, children }: Readonly<FlowScreenProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const reducedMotion = usePrefersReducedMotion()
  const insets = useSafeAreaInsets()
  const keyboardOpen = useKeyboardOpen()
  const showsResult = Boolean(result)
  const resultClose: FlowWindowResultClose = useRef(null)
  useEffect(() => {
    if (showsResult) Keyboard.dismiss()
  }, [showsResult])
  const screen = (
    <View
      testID="flow-screen"
      accessibilityViewIsModal={presentation === 'overlay' && !result}
      accessibilityElementsHidden={showsResult}
      importantForAccessibility={showsResult ? 'no-hide-descendants' : 'auto'}
      accessibilityLabel={label}
      style={[styles.root, { backgroundColor: tokens.bg, paddingTop: insets.top, paddingBottom: keyboardOpen ? 0 : insets.bottom }]}
    >
      {children}
    </View>
  )
  // WHY: the app shell already keeps a route above the keyboard, and no parent of a Modal does. https://reactnative.dev/docs/modal
  if (presentation === 'route') return <>{screen}{result}</>
  return (
    <Modal visible={open} onDismiss={onDismissed} animationType={reducedMotion ? 'none' : 'fade'} statusBarTranslucent onRequestClose={() => (resultClose.current ?? onDismiss)()}>
      <OrbitOverlayLayer>
        <FlowWindowProvider value={resultClose}>
          <KeyboardAwareView style={styles.root} behavior="padding">{screen}</KeyboardAwareView>
          {result}
        </FlowWindowProvider>
      </OrbitOverlayLayer>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
})
