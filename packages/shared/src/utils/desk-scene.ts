import type { SceneSpec } from '../contracts/kit'

/** The parts of a scene that stand on the answers. A screen with no room for Orbit, such as one with the keyboard open, still shows them. */
export function deskScene(scene: SceneSpec | undefined): SceneSpec | undefined {
  const [first, ...others] = (scene?.options?.with ?? []) as readonly SceneSpec[]
  return first && { ...first, options: { ...first.options, with: others }, flip: scene?.flip }
}
