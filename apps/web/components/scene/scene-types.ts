import type { Mode, Paper, Rect, Seat } from '@orbit/scene'
import type { SceneSpec } from '@orbit/shared/contracts/kit'

export interface SceneRun {
  spec: SceneSpec
  /** The paper of Orbit. `flip` is the paper opposite to `paper`. */
  mode: Mode
  /** The paper of the page. */
  paper: Paper
  /** Where Orbit is, in points of the window. At least 44 by 44. */
  onOrbitPlace: (rect: Rect) => void
  /** Orbit left its seat for the create button of the bar, or came back. */
  onHome: (on: boolean) => void
  /** Where the flat Orbit stands while the scene has no picture, and null when it has one. */
  onFlat: (seat: Seat | null) => void
  /** The first picture is on the screen. */
  onDrawn: () => void
}

export interface SceneControls {
  /** A person did something good: Orbit jumps and is glad. */
  cheer: () => void
  /** A person logged a slip: Orbit is sad for a moment. */
  sigh: () => void
}
