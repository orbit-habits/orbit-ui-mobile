import type { ReactTestInstance } from 'react-test-renderer'

interface TrackGestureConfig {
  activeOffsetXStart?: number
  activeOffsetXEnd?: number
  failOffsetYStart?: number
  failOffsetYEnd?: number
  maxDist?: number
  enabled?: boolean
  onBegin?: () => void
  onActivate?: (event: { x: number }) => void
  onUpdate?: (event: { x: number }) => void
  onDeactivate?: (event: { x: number; canceled: boolean }) => void
  onFinalize?: () => void
}

/** The drag and the press that the native gesture reader gets for the track with this name. */
export function trackTouch(root: ReactTestInstance, label: string): { drag: TrackGestureConfig; press: TrackGestureConfig } {
  const detector = root.findAll((node) => String(node.type) === 'GestureDetector')
    .find((node) => node.findAll((inner) => inner.props.accessibilityLabel === label).length > 0)
  const gestures = (detector!.props.gesture as { gestures: { type: string; config: TrackGestureConfig }[] }).gestures
  const config = (type: string) => gestures.find((gesture) => gesture.type === type)!.config
  return { drag: config('PanGestureHandler'), press: config('TapGestureHandler') }
}
