import { useSyncExternalStore } from 'react'

export interface SceneState {
  /** The first picture of the scene is on the screen, so a drawing can take the place of an emoji. */
  live: boolean
  /** Orbit waits on the create button of the bar. */
  onCreate: boolean
}

const NOTHING: SceneState = { live: false, onCreate: false }
let state = NOTHING
interface OrbitMoods { cheer: () => void; sigh: () => void }
let moods: OrbitMoods | null = null
const listeners = new Set<() => void>()

/** The scene on the screen tells its state here, so that the bar and the parts of the screen can follow it. */
export function publishScene(next: Partial<SceneState>) {
  const changed = { ...state, ...next }
  if (changed.live === state.live && changed.onCreate === state.onCreate) return
  state = changed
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
