import { useContext, useSyncExternalStore } from 'react'
import { SceneLayerContext, type SceneLayer } from './scene-context'

export interface SceneState {
  /** For each layer, the scene of that layer has its picture on the screen, or its still picture under a sheet, so a drawing can take the place of an emoji there. */
  live: Readonly<Record<SceneLayer, boolean>>
  /** Orbit waits on the create button of the bar. */
  onCreate: boolean
}

const NONE: SceneState['live'] = { page: false, conversation: false, over: false }
const NOTHING: SceneState = { live: NONE, onCreate: false }
let state = NOTHING
interface OrbitMoods { cheer: () => void; sigh: () => void }
let moods: OrbitMoods | null = null
const listeners = new Set<() => void>()

/** The scene on the screen tells its state here, so that the bar and the parts of the screen can follow it. `live` changes only the layers that it names. */
export function publishScene(next: { live?: Partial<Record<SceneLayer, boolean>>; onCreate?: boolean }) {
  const live = { ...state.live, ...next.live }
  const onCreate = next.onCreate ?? state.onCreate
  if (onCreate === state.onCreate && (Object.keys(live) as SceneLayer[]).every((layer) => live[layer] === state.live[layer])) return
  state = { live, onCreate }
  for (const listener of listeners) listener()
}

export function publishMoods(next: OrbitMoods | null) {
  moods = next
}

/** Orbit jumps when a person does something good. It does nothing when no scene runs. */
export function cheerOrbit() {
  moods?.cheer()
}

/** Orbit is sad with a person who logs a slip. It does nothing when no scene runs. */
export function sighOrbit() {
  moods?.sigh()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useSceneState(): SceneState {
  return useSyncExternalStore(subscribe, () => state, () => NOTHING)
}

/** True when the scene of the layer of the caller draws its objects, so that a sheet with its own scene never hides an emoji of the page. */
export function useSceneLive(): boolean {
  const layer = useContext(SceneLayerContext)
  return useSceneState().live[layer]
}
