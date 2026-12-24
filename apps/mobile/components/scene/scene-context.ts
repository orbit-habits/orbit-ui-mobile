import { createContext } from 'react'
import type { SceneRun } from './scene-director'

export interface SceneHostValue {
  show: (owner: object, run: SceneRun) => void
  hide: (owner: object) => void
  /** The parts of the screen moved, so the scene reads their places again. */
  moved: () => void
}

export const SceneHostContext = createContext<SceneHostValue | null>(null)

/** Where a part of the window lies: on the page, in the conversation over the page, or over both, such as a sheet or a celebration. */
export type SceneLayer = 'page' | 'conversation' | 'over'

export const SceneLayerContext = createContext<SceneLayer>('page')
