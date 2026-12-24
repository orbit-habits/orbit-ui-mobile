import type { SceneSpec } from '../contracts/kit'

/** Orbit rests in the ice of a protected day, above the words of the freeze sheet. */
export const STREAK_FROZEN_SCENE = { act: 'frost', options: { target: 'room', block: 1.2, size: 0.7 } } as const satisfies SceneSpec
