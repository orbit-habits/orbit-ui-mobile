import type { CompletionSeries } from '../types/gamification'

/** One day of the month as a ray of the sun. */
export interface SunRay {
  key: string
  startDate: string
  /** The part of the day that is done, from 0 to 1. `null` when nothing was scheduled. */
  rate: number | null
  last: boolean
  /** The start and the end of the ray, in the box of the sun. */
  from: readonly [number, number]
  to: readonly [number, number]
}

const round = (value: number) => Math.round(value * 10) / 10

/**
 * The thirty days as rays round a hub. The length of a ray is the part of the day that is done. A day with nothing
 * done keeps a short ray, so the sun always shows its thirty days.
 */
export function buildSunRays(series: CompletionSeries | null | undefined, size: number, hole: number): SunRay[] {
  if (series?.granularity !== 'day') return []
  const points = series.points
  return points.map((point, index) => {
    const rate = point.scheduled === 0 ? null : Math.max(0, Math.min(1, (point.completionRate ?? 0) / 100))
    return { key: point.startDate, startDate: point.startDate, rate, last: index === points.length - 1, ...sunRayShape(index, points.length, rate, size, hole) }
  })
}

/** The place of one ray. A sun with no data, such as the one behind a gate, draws its rays from this. */
export function sunRayShape(index: number, total: number, rate: number | null, size: number, hole: number): Pick<SunRay, 'from' | 'to'> {
  const centre = size / 2
  const angle = ((index + 1) / total) * Math.PI * 2 - Math.PI / 2
  const reach = hole + Math.max(3, (rate ?? 0) * (centre - hole - 4))
  const at = (radius: number) => [round(centre + radius * Math.cos(angle)), round(centre + radius * Math.sin(angle))] as const
  return { from: at(hole), to: at(reach) }
}

/** The ray under a touch, from its angle round the hub. Null inside the hub, where the rays start too close together to tell. */
export function sunRayAt(x: number, y: number, total: number, size: number, hole: number): number | null {
  const [right, down] = [x - size / 2, y - size / 2]
  if (total === 0 || Math.hypot(right, down) < hole / 2) return null
  const turn = (Math.atan2(down, right) + Math.PI / 2) / (Math.PI * 2)
  return (Math.round(turn * total) - 1 + total) % total
}
