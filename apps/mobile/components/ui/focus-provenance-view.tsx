import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from 'react'
import { AccessibilityInfo, UIManager, View, type ViewProps } from 'react-native'
import { useUIStore } from '@/stores/ui-store'

interface FocusCaptureEvent {
  nativeEvent: { target: number }
}

type FocusCaptureViewProps = ViewProps & {
  onFocusCapture?: (event: FocusCaptureEvent) => void
  onBlurCapture?: (event: FocusCaptureEvent) => void
  onBlur?: (event: FocusCaptureEvent) => void
}

const PreviousFocusTargetContext = createContext<(() => number | null) | null>(null)
const ActiveFocusTargetContext = createContext<(() => number | null) | null>(null)

export function FocusProvenanceView({
  children,
  ...props
}: Readonly<ViewProps & { children: ReactNode }>) {
  const currentTargetRef = useRef<number | null>(null)
  const previousTargetRef = useRef<number | null>(null)
  const activeTargetRef = useRef<number | null>(null)
  const getPreviousTarget = useCallback(() => previousTargetRef.current, [])
  const getActiveTarget = useCallback(() => activeTargetRef.current, [])
  const recordFocusTarget = useCallback((event: FocusCaptureEvent) => {
    previousTargetRef.current = currentTargetRef.current
    currentTargetRef.current = event.nativeEvent.target
    activeTargetRef.current = event.nativeEvent.target
  }, [])
  const clearActiveTarget = useCallback((event: FocusCaptureEvent) => {
    if (activeTargetRef.current === event.nativeEvent.target) {
      activeTargetRef.current = null
    }
  }, [])
  const focusCaptureProps: FocusCaptureViewProps = {
    ...props,
    onFocusCapture: recordFocusTarget,
    onBlurCapture: clearActiveTarget,
    onBlur: clearActiveTarget,
  }

  return (
    <PreviousFocusTargetContext.Provider value={getPreviousTarget}>
      <ActiveFocusTargetContext.Provider value={getActiveTarget}>
        <View {...focusCaptureProps}>
          {children}
        </View>
      </ActiveFocusTargetContext.Provider>
    </PreviousFocusTargetContext.Provider>
  )
}

export function usePreviousFocusTarget() {
  return useContext(PreviousFocusTargetContext)
}

export function useOverlayFocus(open: boolean) {
  const getActiveTarget = useContext(ActiveFocusTargetContext)
  useEffect(() => {
    if (!open) return
    const target = getActiveTarget?.() ?? null
    const previousOverlay = useUIStore.getState().openOverlayIds.at(-1)
    return () => {
      if (target === null) return
      setTimeout(() => {
        if (useUIStore.getState().openOverlayIds.at(-1) !== previousOverlay) return
        // WHY: the control may be gone, for example when its action opens the select mode. A focus event to a missing view is dropped with an error log. https://github.com/facebook/react-native/blob/main/packages/react-native/Libraries/ReactNative/UIManager.js
        UIManager.measure(target, (_x, _y, width) => { if (Number.isFinite(width)) AccessibilityInfo.setAccessibilityFocus(target) })
      }, 50)
    }
  }, [getActiveTarget, open])
}
