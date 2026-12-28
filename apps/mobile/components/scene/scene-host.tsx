import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState, Image, Keyboard, StyleSheet, useWindowDimensions, View } from 'react-native'
import { TrueSheetOverlay } from '@lodev09/react-native-true-sheet'
import { GLView } from 'expo-gl'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import type { Mode, Rect, Seat } from '@orbit/scene'
import { isOrbitMotionEnabled, subscribeOrbitLoop } from '@orbit/shared/utils'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useUIStore } from '@/stores/ui-store'
import { OrbitDoor } from './orbit-door'
import { SceneHostContext, SceneLayerContext } from './scene-context'
import { FlatOrbit, type Flat } from './flat-orbit'
import { createDirector, SHOWN_AFTER, type SceneRun, type StillPicture } from './scene-director'
import { openSceneWindow } from './scene-windows'
import { useIsScreenInFront } from './use-screen-in-front'

const FADE = { duration: SHOWN_AFTER }
const STILL_WAIT = 400

interface Still extends StillPicture { shown: () => void }

function createLayer(view: { show: (on: boolean) => void; place: (rect: Rect | null) => void; flat: (seat: Seat | null, mode: Mode) => void; still: (picture: StillPicture | null) => Promise<void> }) {
  let box: Rect = { left: 0, top: 0, width: 1, height: 1 }
  const director = createDirector({ ...view, boxInWindow: () => box })
  return { director, place: (next: Rect) => { box = next; director.moved() } }
}

/**
 * One window of the app and the one drawing of Orbit over it. The drawing is above the page, its bar and its native sheets, so Orbit can
 * stand on a title, on the edge of a sheet or on the create button. It takes no press. A window of another size gets a new surface, because the buffer keeps the size of its start. `warm` makes the surface before a screen asks for
 * it: it is the window of the app, where the conversation lies over the page. `playing` is false while the window goes away. A window whose screen is behind another screen is gone from the view of the system, so it gives its place to the window below.
 */
export function SceneHost({ warm = false, playing = true, children }: Readonly<{ warm?: boolean; playing?: boolean; children: ReactNode }>) {
  const calm = usePrefersReducedMotion()
  const inFront = useIsScreenInFront()
  const talking = useUIStore((state) => state.aiConversationOpen)
  const layer = useRef<View>(null)
  const { width, height } = useWindowDimensions()
  const shown = useSharedValue(0)
  const door = useSharedValue<Rect | null>(null)
  const [wanted, setWanted] = useState(warm)
  const [flat, setFlat] = useState<Flat | null>(null)
  const [still, setStill] = useState<Still | null>(null)
  const [{ director, place }] = useState(() => createLayer({
    show: (on) => { shown.value = on ? withTiming(1, FADE) : 0 },
    place: (rect) => { door.value = rect },
    flat: (seat, mode) => { setFlat(seat && { ...seat, mode }) },
    still: (picture) => new Promise<void>((done) => {
      if (!picture) { setStill(null); done(); return }
      const timer = setTimeout(done, STILL_WAIT)
      setStill({ ...picture, shown: () => { clearTimeout(timer); requestAnimationFrame(() => { done() }) } })
    }),
  }))
  const host = useMemo(() => ({
    show: (owner: object, run: SceneRun) => { setWanted(true); director.show(owner, run) },
    hide: director.hide,
    moved: director.moved,
  }), [director])

  useEffect(() => (playing && inFront ? openSceneWindow(director.setCovered) : undefined), [director, playing, inFront])
  useEffect(() => {
    const follow = () => { director.setCalm(calm || !isOrbitMotionEnabled()) }
    follow()
    return subscribeOrbitLoop(follow)
  }, [calm, director])
  useEffect(() => { director.setTalking(warm && talking) }, [director, talking, warm])
  useEffect(() => {
    const watch = AppState.addEventListener('change', (state) => { director.setPaused(state !== 'active') })
    return () => { watch.remove(); director.dispose() }
  }, [director])

  useEffect(() => {
    const readAgain = () => { setTimeout(director.moved, 0) }
    const watches = [Keyboard.addListener('keyboardDidShow', readAgain), Keyboard.addListener('keyboardDidHide', readAgain)]
    return () => { for (const watch of watches) watch.remove() }
  }, [director])

  const read = () => {
    layer.current?.measureInWindow((left, top, width, height) => {
      place({ left, top, width, height })
    })
  }
  const visible = useAnimatedStyle(() => ({ opacity: shown.value }))

  return (
    <SceneHostContext.Provider value={host}>
      <View style={styles.window}>
        <SceneLayerContext.Provider value="page">{children}</SceneLayerContext.Provider>
        {/* WHY: the still picture of the objects is part of the page, so it stays below the shade of a sheet, as the words of the page do. https://developer.apple.com/design/human-interface-guidelines/modality */}
        {still ? <View pointerEvents="none" style={StyleSheet.absoluteFill}><Image testID="scene-still" accessible={false} fadeDuration={0} source={{ uri: still.uri }} onLoad={still.shown} onError={still.shown} style={{ position: 'absolute', left: still.left, top: still.top, width: still.width, height: still.height }} /></View> : null}
        <OrbitDoor place={door} />
        <TrueSheetOverlay>
        <View ref={layer} collapsable={false} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} onLayout={read}>
          {wanted ? <Animated.View style={[StyleSheet.absoluteFill, visible]}><GLView key={`${width}x${height}`} testID="orbit-scene" style={StyleSheet.absoluteFill} msaaSamples={4} onContextCreate={director.attach} /></Animated.View> : null}
          {flat ? <FlatOrbit {...flat} /> : null}
        </View>
        </TrueSheetOverlay>
      </View>
    </SceneHostContext.Provider>
  )
}

const styles = StyleSheet.create({ window: { flex: 1 } })
