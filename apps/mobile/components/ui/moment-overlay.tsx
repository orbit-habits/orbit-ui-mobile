import { useEffect, type ReactNode } from 'react'
import { Modal, StyleSheet, View } from 'react-native'
import { TopInset } from '@/components/kit/top-inset'
import { EdgeSwipeBack } from '@/components/navigation/edge-swipe-back'
import { SceneHost } from '@/components/scene'
import { useFlowWindow } from '@/components/ui/flow-window'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { ShellScrollerClearanceContext } from '@/components/shell/shell-scroller-clearance'
import { closeOnBack } from '@/lib/modal-back'
import { usePrefersReducedMotion } from '@/lib/motion'

interface MomentOverlayProps {
  visible?: boolean
  onDismissed?: () => void
  label: string
  hint?: string
  testID?: string
  onClose: () => void
  children: ReactNode
}

/**
 * A moment or a question that covers the whole screen: one `MomentScreen` with its own scene, never a native sheet.
 * Inside the window of a flow it draws there. Elsewhere it presents its own `Modal`, which has its own `SceneHost`,
 * because the scene of the app is behind a native window. The bar of the shell is behind it too, so the page keeps its own space below.
 */
export function MomentOverlay({ visible = true, onDismissed, label, hint, testID = 'moment-overlay', onClose, children }: Readonly<MomentOverlayProps>) {
  const reducedMotion = usePrefersReducedMotion()
  const flowWindow = useFlowWindow()
  useEffect(() => {
    if (!flowWindow) return undefined
    flowWindow.current = onClose
    return () => { flowWindow.current = null }
  }, [flowWindow, onClose])
  const body = <View testID={testID} accessibilityViewIsModal accessibilityLabel={label} accessibilityHint={hint} style={StyleSheet.absoluteFill}><TopInset taken={false}><ShellScrollerClearanceContext.Provider value={0}>{children}</ShellScrollerClearanceContext.Provider></TopInset></View>
  if (flowWindow) return <OrbitOverlayLayer>{body}</OrbitOverlayLayer>
  return (
    <Modal visible={visible} onDismiss={onDismissed} animationType={reducedMotion ? 'none' : 'fade'} statusBarTranslucent onRequestClose={() => closeOnBack(onClose)}>
      <EdgeSwipeBack onBack={onClose}><SceneHost playing={visible}><OrbitOverlayLayer>{body}</OrbitOverlayLayer></SceneHost></EdgeSwipeBack>
    </Modal>
  )
}
