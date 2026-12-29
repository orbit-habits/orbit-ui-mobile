/** The two flat tones of a medal, the light half first. A medal keeps its ink on every paper. */
export const MEDAL_INKS = {
  blue: { light: '#4F7FE0', deep: '#3F69C2' },
  orange: { light: '#D9642A', deep: '#B84E1B' },
  yellow: { light: '#B98306', deep: '#9A6C04' },
  green: { light: '#3F8F61', deep: '#32774F' },
  purple: { light: '#8164D8', deep: '#6A4FBE' },
} as const

export type MedalInk = keyof typeof MEDAL_INKS

/** The ice of a frozen day: the fill and the ring of a day in the strip, and the point of a day in the month circle. */
export const ICE = { fill: '#CFE6FA', ring: '#4F86C6', month: '#7FB4E8' } as const

/** The white of a glyph on a medal and of the thumb of a switch, on every paper. */
export const MARK_WHITE = '#FFFFFF'

/** The CSS variables of the marks, for the web root. */
export function markVariables(): Record<`--${string}`, string> {
  const medals = Object.entries(MEDAL_INKS).flatMap(([ink, tones]) => [[`--medal-${ink}-light`, tones.light], [`--medal-${ink}-deep`, tones.deep]] as const)
  return Object.fromEntries([...medals, ['--ice-fill', ICE.fill], ['--ice-ring', ICE.ring], ['--ice-month', ICE.month], ['--mark-white', MARK_WHITE]])
}
