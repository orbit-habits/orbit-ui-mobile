import type { PaperMode } from './types'

export interface NeutralColors {
  readonly bg: string
  readonly bgCard: string
  readonly bgField: string
  readonly bgWell: string
  readonly bgElev: string
  readonly bgElev2: string
  readonly bgHover: string
  readonly bgHoverOpaque: string
  readonly bgRowAction: string
  readonly bgSunk: string
  readonly hairline: string
  readonly borderControl: string
  readonly hairlineGhost: string
  readonly hairlineStrong: string
  readonly fg1: string
  readonly fg2: string
  readonly fg3: string
  readonly fg4: string
  readonly trackEmpty: string
  readonly scrim: string
  /** The first line of a large title. On the orange paper it is ink. */
  readonly title: string
}

/** The neutral roles of the three papers, from the DESIGN.md token table. A row, a card and a group have no fill and no line. */
export const neutralColors: Record<PaperMode, NeutralColors> = {
  dark: {
    bg: '#09090B',
    bgCard: 'rgba(9,9,11,0)',
    bgField: 'rgba(9,9,11,0)',
    bgWell: '#1B1B1F',
    bgElev: '#1B1B1F',
    bgElev2: '#2A2A2F',
    bgHover: 'rgba(250,250,250,0.13)',
    bgHoverOpaque: 'rgba(250,250,250,0.13)',
    bgRowAction: '#09090B',
    bgSunk: '#1B1B1F',
    hairline: 'rgba(255,255,255,0)',
    borderControl: '#77777D',
    hairlineGhost: 'rgba(255,255,255,0)',
    hairlineStrong: 'rgba(255,255,255,0.16)',
    fg1: '#F4F4F6',
    fg2: '#C2C2C7',
    fg3: '#929298',
    fg4: '#77777D',
    trackEmpty: '#8B8B90',
    scrim: 'rgba(9,9,11,0.6)',
    title: '#F4F4F6',
  },
  light: {
    bg: '#FAFAFA',
    bgCard: 'rgba(250,250,250,0)',
    bgField: 'rgba(250,250,250,0)',
    bgWell: '#EDEDF0',
    bgElev: '#EDEDF0',
    bgElev2: '#DEDEE3',
    bgHover: 'rgba(9,9,11,0.11)',
    bgHoverOpaque: 'rgba(9,9,11,0.11)',
    bgRowAction: '#FAFAFA',
    bgSunk: '#EDEDF0',
    hairline: 'rgba(9,9,11,0)',
    borderControl: '#85858B',
    hairlineGhost: 'rgba(9,9,11,0)',
    hairlineStrong: 'rgba(9,9,11,0.16)',
    fg1: '#1A1A1D',
    fg2: '#424247',
    fg3: '#66666C',
    fg4: '#85858B',
    trackEmpty: '#7E7E84',
    scrim: 'rgba(9,9,11,0.32)',
    title: '#1A1A1D',
  },
  orange: {
    bg: '#C4530F',
    bgCard: 'rgba(196,83,15,0)',
    bgField: 'rgba(196,83,15,0)',
    bgWell: '#A9450A',
    bgElev: '#A9450A',
    bgElev2: '#8C3806',
    bgHover: 'rgba(51,21,10,0.18)',
    bgHoverOpaque: 'rgba(51,21,10,0.18)',
    bgRowAction: '#C4530F',
    bgSunk: '#A9450A',
    hairline: 'rgba(255,255,255,0)',
    borderControl: '#FFFFFF',
    hairlineGhost: 'rgba(255,255,255,0)',
    hairlineStrong: 'rgba(255,255,255,0.4)',
    fg1: '#FFFFFF',
    fg2: '#FFFFFF',
    fg3: '#FFFFFF',
    fg4: '#FFE9DD',
    trackEmpty: '#FFFFFF',
    scrim: 'rgba(9,9,11,0.6)',
    title: '#33150A',
  },
}

export interface StatusConstants {
  readonly overdue: string
  readonly bad: string
  readonly overdueText: string
  readonly badText: string
  readonly fgOnBad: string
  readonly fgOnOverdue: string
}

export const statusConstants: Record<PaperMode, StatusConstants> = {
  dark: {
    overdue: '#ED773E',
    bad: '#FF8A80',
    overdueText: '#ED773E',
    badText: '#FF8A80',
    fgOnBad: '#09090B',
    fgOnOverdue: '#09090B',
  },
  light: {
    overdue: '#C4530F',
    bad: '#B3261E',
    overdueText: '#9C3F09',
    badText: '#A8231B',
    fgOnBad: '#FFFFFF',
    fgOnOverdue: '#FFFFFF',
  },
  orange: {
    overdue: '#FFFFFF',
    bad: '#FFFFFF',
    overdueText: '#FFFFFF',
    badText: '#FFFFFF',
    fgOnBad: '#33150A',
    fgOnOverdue: '#33150A',
  },
}

export const selectionAlpha: Record<PaperMode, number> = {
  dark: 0.32,
  light: 0.18,
  orange: 0.32,
}

export function elevatedControlHoverFill(mode: PaperMode): string {
  const { bgElev, bgHoverOpaque } = neutralColors[mode]
  const overlay = bgHoverOpaque.match(/[\d.]+/g)!.map(Number)
  const alpha = overlay[3]!
  const channels = [1, 3, 5].map((start, index) => {
    const below = Number.parseInt(bgElev.slice(start, start + 2), 16)
    return Math.round(below * (1 - alpha) + overlay[index]! * alpha)
  })
  return `rgb(${channels.join(',')})`
}


const PILL_HOVER_INK = 0.1

/** The ink of each paper at 10% over a pill, so a filled pill, tile or round tool steps at least 1.2:1 under the pointer and its words keep 4.5:1. https://atlassian.design/foundations/color */
export function elevatedPillHoverFill(mode: PaperMode): string {
  const { bgElev2, fg1 } = neutralColors[mode]
  const channel = (color: string, start: number) => Number.parseInt(color.slice(start, start + 2), 16)
  return `#${[1, 3, 5].map((start) => Math.round(channel(fg1, start) * PILL_HOVER_INK + channel(bgElev2, start) * (1 - PILL_HOVER_INK)).toString(16).padStart(2, '0')).join('').toUpperCase()}`
}
