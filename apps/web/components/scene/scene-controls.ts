import type { SceneControls } from './scene-types'

let current: SceneControls | null = null

/** The scene on the screen gives its controls here, so that any part of the screen can reach them. */
export function publishSceneControls(next: SceneControls | null) {
  current = next
}

/** Orbit jumps when a person does something good. It does nothing when no scene runs. */
export function cheerOrbit() {
  current?.cheer()
}

/** Orbit is sad with a person who logs a slip. It does nothing when no scene runs. */
export function sighOrbit() {
  current?.sigh()
}
