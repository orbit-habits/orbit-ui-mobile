import type { CelebrationQueueItem } from '../stores'
import { plural } from './plural'
import { getGamificationLevelTitleKey } from './progress'

type Translate = (key: string, values?: Record<string, string | number>) => string

export interface CelebrationMoment {
  /** The large number of pride, or null. */
  figure: string | null
  title: string
  line: string
  scene: { act: string; options: Record<string, unknown> }
  /** A streak, a goal and a level can be shared. The end of a day has one way on. */
  shares: boolean
}

/** What each celebration says and shows, the same on web and phone. In a window (`wide`) the number stands in the left column, so Orbit takes the sky of the middle column and does not perch on it. */
export function celebrationMoment(active: CelebrationQueueItem, t: Translate, { wide = false }: { wide?: boolean } = {}): CelebrationMoment {
  switch (active.kind) {
    case 'daily-streak':
    case 'streak': {
      const count = active.payload.streak
      return { figure: String(count), title: plural(t('pro.party.streak', { count }), count), line: plural(t('celebration.streak.line', { count }), count), scene: wide ? { act: 'hello', options: { target: 'sky', size: 2.2, fy: 0.5 } } : { act: 'perch', options: { target: 'huge', x: 0.5, size: 2, dy: -0.1, jump: 1.1, looks: [[0.2, 0.1], ['title', 0.3, 0.5]] } }, shares: true }
    }
    case 'goal-completed': {
      return { figure: null, title: t('pro.party.goal'), line: t('celebration.goal.line', { name: active.payload.name }), scene: { act: 'cup', options: { target: 'sky' } }, shares: true }
    }
    case 'level-up':
      return { figure: null, title: `${t('pro.party.level', { level: active.payload.level })}|${t(getGamificationLevelTitleKey(active.payload.level))}`, line: t('celebration.level.line', { level: active.payload.level }), scene: { act: 'hello', options: { target: 'sky', size: 2.2, fy: 0.92 } }, shares: true }
    case 'all-done':
      return { figure: null, title: t('pro.party.day'), line: plural(t('celebration.day.line', { count: active.payload.count }), active.payload.count), scene: { act: 'system', options: { target: 'sky', party: true, size: 1.4 } }, shares: false }
  }
}
