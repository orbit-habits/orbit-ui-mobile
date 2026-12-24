import { splitTitle } from './split-title'
import { WRAPPED_WEEKDAY_KEYS } from './share-card'
import { getWeeklyConsistencyReading, type WrappedSlide } from './wrapped'

type Translate = (key: string, values?: Record<string, string | number>) => string

export interface WrappedMoment {
  /** Orange paper for the odd pages of the story. */
  orange: boolean
  figure?: string
  title: string
  line?: string
  scene: { act: string; options: Record<string, unknown> }
  /** The seven weekday bars of the rhythm page. */
  weekdays?: { id: string; label: string; value: number | null; hot: boolean }[]
}

/** What each page of Wrapped says and shows: one idea, one number, one scene. The same on web and phone. */
export function wrappedMoment(slide: WrappedSlide, index: number, ctx: { period: string; values: (number | null)[]; formatRate: (rate: number) => string }, t: Translate): WrappedMoment {
  const orange = index % 2 === 1
  const sky = { target: 'sky' }
  switch (slide.id) {
    case 'intro':
      return { orange, title: splitTitle(t(`wrapped.slides.intro.${ctx.period}`)), line: t('wrapped.slides.intro.caption'), scene: { act: 'hello', options: { ...sky, size: 2.2, fy: 0.94, face: { happy: 1 } } } }
    case 'completions':
      return { orange, figure: String(slide.totalCompletions), title: splitTitle(t('wrapped.slides.completions.label')), line: t('wrapped.slides.completions.caption'), scene: { act: 'line', options: { ...sky, props: ['shoe', 'bottle', 'book'] } } }
    case 'activeDays':
      return { orange, figure: String(slide.activeDays), title: splitTitle(t('wrapped.slides.activeDays.label')), line: t('wrapped.slides.activeDays.caption', { rate: ctx.formatRate(slide.completionRate) }), scene: { act: 'hello', options: { ...sky, size: 1.9, fy: 0.94, face: { happy: 1 } } } }
    case 'consistency': {
      const reading = getWeeklyConsistencyReading(ctx.values)
      const strongest = reading.kind === 'compared' ? reading.strongestIndex : -1
      const strongKey = strongest >= 0 ? WRAPPED_WEEKDAY_KEYS[strongest] : undefined
      const title = strongKey ? t('pro.wrapped.strongest', { day: t(`dates.daysLong.${strongKey}`) }) : t(reading.kind === 'thin' ? 'wrapped.slides.consistency.thin' : 'wrapped.slides.consistency.even')
      return {
        orange, title: splitTitle(title), line: t('wrapped.slides.consistency.note'),
        weekdays: ctx.values.slice(0, 7).map((value, at) => ({ id: WRAPPED_WEEKDAY_KEYS[at]!, label: t(`dates.daysShort.${WRAPPED_WEEKDAY_KEYS[at]!}`), value, hot: at === strongest })),
        scene: { act: 'walk', options: { target: 'seven', size: 0.55, high: 0.7, beat: 0.7, rest: 2.4 } },
      }
    }
    case 'streak':
      return { orange, figure: String(slide.bestStreak), title: t('pro.wrapped.streakTitle'), line: t('wrapped.slides.streak.caption', { count: slide.currentStreak }), scene: { act: 'line', options: { ...sky, props: ['clock', 'glass', 'plant'] } } }
    case 'topHabit':
      return { orange, title: `${slide.habit.name}|${ctx.formatRate(slide.habit.completionRate)}`, line: t('wrapped.slides.topHabit.caption', { rate: ctx.formatRate(slide.habit.completionRate) }), scene: { act: 'beside', options: { ...sky, name: 'bottle', thing: 2.6, tall: 1.08, size: 1.3 } } }
    case 'goals':
      return { orange, title: slide.closedGoals > 0 ? t('pro.wrapped.goals', { count: slide.closedGoals }) : splitTitle(t('wrapped.slides.goals.zero')), line: slide.closedGoals > 0 ? t('wrapped.slides.goals.some', { count: slide.closedGoals }) : undefined, scene: { act: 'cup', options: sky } }
    case 'share':
      return { orange, title: splitTitle(t('wrapped.slides.share.title')), scene: { act: 'system', options: { ...sky, party: true, size: 1.35 } } }
  }
}
