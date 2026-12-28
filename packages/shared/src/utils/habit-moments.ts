import type { SceneSpec } from '../contracts/kit'

/** What Orbit does inside the sheet of a question of a habit. Each other question keeps Orbit on the edge of its sheet. */
export const HABIT_SHEET_SCENES = {
  allDone: { act: 'done', options: { target: 'room', size: 1.15 }, flip: true },
  slip: { act: 'sorry', options: { target: 'room', size: 1.15 }, flip: true },
  skip: { act: 'nap', options: { target: 'room', size: 1.15 }, flip: true },
  takenAt: { act: 'perch', options: { target: 'ruler-now', x: 0.5, size: 0.5 }, flip: true },
} as const satisfies Record<string, SceneSpec>

/** The scene of one step of the flow: Orbit stands on the ruler, on the chosen days or beside the object, as the drawing shows. */
export function habitFlowScene(step: string, object: unknown, daysChosen = true): { scene: SceneSpec; flip: boolean } {
  const name = object ?? 'shoe'
  if (step === 'what') return { scene: { act: 'system', options: { target: 'sky', size: 1.4 } }, flip: false }
  if (step === 'time') return { scene: { act: 'perch', options: { target: 'ruler-now', x: 0.5, size: 0.5, with: [{ act: 'prize', options: { target: 'sky', name } }] } }, flip: true }
  if (step === 'repeat' && daysChosen) return { scene: { act: 'walk', options: { target: 'week-day', size: 0.42, high: 0.8, beat: 1.1, with: [{ act: 'prize', options: { target: 'sky', name } }] } }, flip: true }
  return { scene: { act: 'beside', options: { target: 'sky', name, thing: 2.4, tall: 0.62, size: 1.3 } }, flip: false }
}
