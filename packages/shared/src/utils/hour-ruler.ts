const MARKS = [0, 6, 12, 18, 24] as const
const STEPS = 48

/** The label of the chosen hour covers the marks near it. A clock with AM and PM needs more room. */
export function visibleHourMarks(minutes: number, uses12HourClock: boolean): number[] {
  const covered = uses12HourClock ? 5.2 : 3.6
  return MARKS.filter((hour) => Math.abs(hour - minutes / 60) > covered)
}

/** The short name of a mark: `18h`, or `6 PM` on a clock with AM and PM. */
export function hourMark(hour: number, uses12HourClock: boolean): string {
  if (!uses12HourClock) return `${hour}h`
  return `${hour % 12 || 12} ${hour % 24 < 12 ? 'AM' : 'PM'}`
}

/** The half hour below a finger that is at `part` of the ruler. */
export function minutesAtRuler(part: number): number {
  return Math.max(0, Math.min(STEPS - 1, Math.round(part * STEPS))) * 30
}

export function rulerPart(minutes: number): number {
  return minutes / (24 * 60)
}

export function clockValue(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

export function minutesOfClock(value: string): number {
  const [hours = 0, minutes = 0] = value.split(':').map(Number)
  return hours * 60 + minutes
}
