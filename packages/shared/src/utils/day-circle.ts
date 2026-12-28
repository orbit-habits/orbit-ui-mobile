/** `none` is a place before the first turn: the circle draws no point there, only its line. */
export type DayCircleState = 'done' | 'frozen' | 'open' | 'none'

const TODAY_DOT = 1.35

export interface DayCirclePoint { x: number; y: number; r: number; state: Exclude<DayCircleState, 'none'> | 'today' }

interface DayCircleRoom { size: number; dot?: number }

const pointSize = ({ size, dot = Math.max(6.5, size / 44) }: Readonly<DayCircleRoom>) => dot
const pathRadius = (room: Readonly<DayCircleRoom>) => room.size / 2 - pointSize(room) * TODAY_DOT - 1

/** The radius of the line under the points while a place has no point yet, so a new habit shows a whole circle and not one point alone. */
export function dayCircleLine(days: readonly DayCircleState[], room: Readonly<DayCircleRoom>): number | null {
  return days.includes('none') ? pathRadius(room) : null
}

/** The last days or turns as points round a circle, from the top. The last point is the one of today. */
export function dayCirclePoints(days: readonly DayCircleState[], room: Readonly<DayCircleRoom>): DayCirclePoint[] {
  const { size } = room
  const dot = pointSize(room)
  const radius = pathRadius(room)
  const place = (value: number) => Math.round(10 * (size / 2 + radius * value)) / 10
  return days.flatMap((state, index) => {
    if (state === 'none') return []
    const angle = ((index + 1) / days.length) * Math.PI * 2 - Math.PI / 2
    const today = index === days.length - 1
    return { x: place(Math.cos(angle)), y: place(Math.sin(angle)), r: today ? dot * TODAY_DOT : state === 'open' ? dot * 0.55 : dot, state: today ? 'today' as const : state }
  })
}
