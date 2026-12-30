import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Keyboard, Modal, Platform, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SPACING } from '@orbit/shared/theme'
import { SceneHost } from '@/components/scene'
import { AppToast } from '@/components/ui/app-toast'
import { FlowWindowProvider, type FlowWindowResultClose } from '@/components/ui/flow-window'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { KeyboardAwareView } from '@/components/ui/keyboard-aware-scroll-view'
import { closeOnBack } from '@/lib/modal-back'
import { createTokensV2 } from '@/lib/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useAppTheme } from '@/lib/use-app-theme'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useUIStore } from '@/stores/ui-store'
import { TopInset } from '@/components/kit/top-inset'
import { EdgeSwipeBack } from '@/components/navigation/edge-swipe-back'

interface FlowScreenProps {
  label: string
  onDismiss: () => void
  presentation?: 'overlay' | 'route'
  routeNotice?: boolean
  open?: boolean
  onDismissed?: () => void
  result?: ReactNode
  children: ReactNode
}

const WINDOW_FOCUS_MS = 250

function openKeyboard() {
  if (Platform.OS !== 'android') return
  // WHY: Android ignores a request for the keyboard until the new window has the focus, and a Modal gives no event for that moment. https://developer.android.com/develop/ui/views/touch-and-input/keyboard-input/visibility#ShowReliably
  setTimeout(() => {
    const field = TextInput.State.currentlyFocusedInput() as ReturnType<typeof TextInput.State.currentlyFocusedInput> | null
    if (!field || Keyboard.isVisible()) return
    field.blur()
    field.focus()
  }, WINDOW_FOCUS_MS)
}

function useOpenOverlay(open: boolean) {
  const overlayId = `flow-screen:${useId()}`
  const register = useUIStore((state) => state.registerOpenOverlay)
  const unregister = useUIStore((state) => state.unregisterOpenOverlay)
  useEffect(() => {
    if (!open) return
    register(overlayId)
    return () => unregister(overlayId)
  }, [open, overlayId, register, unregister])
  return overlayId
}

function FlowNotice({ flowId, color }: Readonly<{ flowId: string; color: string }>) {
  const insets = useSafeAreaInsets()
  const showing = useAppToastStore((state) => Boolean(state.currentToast))
  if (!showing) return null
  return <View testID="flow-notice" style={[styles.notice, { backgroundColor: color, paddingBottom: insets.bottom + SPACING.s16 }]}><AppToast placement="slot" flowId={flowId} /></View>
}

/** The one host of a one-question flow on Android and iOS. Every flow mounts inside it, and so does its result dialog. The page inside reaches the edge of the window and keeps its own words above the system bar, so its paper has no strip of another color below it. */
export function FlowScreen({ label, onDismiss, presentation = 'overlay', routeNotice = false, open = true, onDismissed, result, children }: Readonly<FlowScreenProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const reducedMotion = usePrefersReducedMotion()
  const flowId = useOpenOverlay(open && (presentation === 'overlay' || routeNotice))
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
      style={[styles.root, { backgroundColor: tokens.bg }]}
    >
      <TopInset taken={false}>{children}</TopInset>
    </View>
  )
  // WHY: the app shell already keeps a route above the keyboard, and no parent of a Modal does. https://reactnative.dev/docs/modal
  if (presentation === 'route') return (
    <>
      {screen}
      {routeNotice ? <FlowNotice flowId={flowId} color={tokens.bg} /> : null}
      {result}
    </>
  )
  return (
    <Modal visible={open} onDismiss={onDismissed} animationType={reducedMotion ? 'none' : 'fade'} statusBarTranslucent onShow={openKeyboard} onRequestClose={() => closeOnBack(resultClose.current ?? onDismiss)}>
      <EdgeSwipeBack onBack={() => (resultClose.current ?? onDismiss)()}>
      <SceneHost playing={open}>
        <OrbitOverlayLayer>
          <FlowWindowProvider value={resultClose}>
            <KeyboardAwareView style={styles.root} behavior="padding">{screen}<FlowNotice flowId={flowId} color={tokens.bg} /></KeyboardAwareView>
            {result}
          </FlowWindowProvider>
        </OrbitOverlayLayer>
      </SceneHost>
      </EdgeSwipeBack>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  notice: { paddingHorizontal: SPACING.s16, paddingTop: SPACING.s16 },
})
