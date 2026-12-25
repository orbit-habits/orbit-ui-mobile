/** `none` is a place before the first turn: the circle draws no point there. */
export type DayCircleState = 'done' | 'frozen' | 'open' | 'none'

const TODAY_DOT = 1.35

export interface DayCirclePoint { x: number; y: number; r: number; state: Exclude<DayCircleState, 'none'> | 'today' }

/** The last days or turns as points round a circle, from the top. The last point is the one of today. */
export function dayCirclePoints(days: readonly DayCircleState[], { size, dot = Math.max(6.5, size / 44) }: Readonly<{ size: number; dot?: number }>): DayCirclePoint[] {
  const radius = size / 2 - dot * TODAY_DOT - 1
  const place = (value: number) => Math.round(10 * (size / 2 + radius * value)) / 10
  return days.flatMap((state, index) => {
    if (state === 'none') return []
    const angle = ((index + 1) / days.length) * Math.PI * 2 - Math.PI / 2
    const today = index === days.length - 1
    return { x: place(Math.cos(angle)), y: place(Math.sin(angle)), r: today ? dot * TODAY_DOT : state === 'open' ? dot * 0.55 : dot, state: today ? 'today' as const : state }
  })
}
