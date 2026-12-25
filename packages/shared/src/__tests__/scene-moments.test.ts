import { IntlMessageFormat } from 'intl-messageformat'
import { describe, expect, it } from 'vitest'
import type { SceneSpec } from '../contracts/kit'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import type { CelebrationQueueItem } from '../stores'
import { celebrationMoment } from '../utils/celebration-moment'
import { SHEET_SCENE } from '../contracts/overlay/Sheet'
import { HABIT_SHEET_SCENES, habitFlowScene } from '../utils/habit-moments'
import { PROFILE_SCENES } from '../utils/profile-scenes'
import type { WrappedSlide } from '../utils/wrapped'
import { wrappedMoment } from '../utils/wrapped-moment'

const locales = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const

function translator(messages: unknown, locale: string) {
  return (key: string, values?: Record<string, string | number>) => {
    const text = key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], messages)
    if (typeof text !== 'string') throw new Error(`${locale} has no text for ${key}`)
    return String(new IntlMessageFormat(text, locale).format(values))
  }
}

const celebrations = [
  { kind: 'daily-streak', payload: { streak: 1 } },
  { kind: 'streak', payload: { streak: 30 } },
  { kind: 'goal-completed', payload: { name: 'Read', count: 12, unit: 'books' } },
  { kind: 'goal-completed', payload: { name: 'Read', count: 12, unit: ' ' } },
  { kind: 'level-up', payload: { level: 4 } },
  { kind: 'all-done', payload: { count: 7 } },
] as unknown as CelebrationQueueItem[]

describe.each(locales)('a celebration in $locale', ({ locale, messages }) => {
  const t = translator(messages, locale)

  it.each(celebrations.map((item) => ({ item, name: `${item.kind} ${JSON.stringify(item.payload)}` })))('has a title, a line and a scene for $name', ({ item }) => {
    const moment = celebrationMoment(item, t)
    expect(moment.title.split('|').length).toBeLessThanOrEqual(2)
    expect(moment.line).not.toMatch(/[{}|]/)
    expect(moment.scene.act).not.toBe('')
  })

  it('shows the streak as the number of the screen, and no number for a goal', () => {
    expect(celebrationMoment(celebrations[1]!, t).figure).toBe('30')
    expect(celebrationMoment(celebrations[2]!, t).figure).toBeNull()
  })

  it('names the goal in the line, with or without a unit', () => {
    expect(celebrationMoment(celebrations[2]!, t).line).toContain('Read')
    expect(celebrationMoment(celebrations[3]!, t).line).toContain('Read')
    expect(celebrationMoment(celebrations[3]!, t).line).not.toContain('{')
  })
})

const slides = [
  { id: 'intro' },
  { id: 'completions', totalCompletions: 212 },
  { id: 'activeDays', activeDays: 48, completionRate: 81 },
  { id: 'consistency' },
  { id: 'streak', bestStreak: 19, currentStreak: 0 },
  { id: 'topHabit', habit: { name: 'Read', completionRate: 92 } },
  { id: 'goals', closedGoals: 0 },
  { id: 'goals', closedGoals: 2 },
  { id: 'share' },
] as unknown as WrappedSlide[]

describe.each(locales)('a page of Wrapped in $locale', ({ locale, messages }) => {
  const t = translator(messages, locale)
  const page = (slide: WrappedSlide, index: number, values: (number | null)[] = [90, 40, 40, 40, 40, 40, 40]) =>
    wrappedMoment(slide, index, { period: 'year', values, formatRate: (rate) => `${rate}%` }, t)

  it.each(slides.map((slide, index) => ({ slide, index, id: slide.id })))('has one title of two lines at most on page $index ($id)', ({ slide, index }) => {
    const moment = page(slide, index)
    expect(moment.title.split('|').length).toBeLessThanOrEqual(2)
    expect(moment.orange).toBe(index % 2 === 1)
  })

  it('marks the strongest weekday, and no weekday when the week is even', () => {
    expect(page(slides[3]!, 3).weekdays?.map((day) => day.hot)).toEqual([true, false, false, false, false, false, false])
    expect(page(slides[3]!, 3, [50, 50, 50, 50, 50, 50, 50]).weekdays?.some((day) => day.hot)).toBe(false)
  })

  it('says nothing more on a period with no closed goal', () => {
    expect(page(slides[6]!, 6).line).toBeUndefined()
    expect(page(slides[7]!, 7).line).toBeDefined()
    expect(page(slides[6]!, 6).scene.act).not.toBe(page(slides[7]!, 7).scene.act)
  })

  it('writes one day and one habit in the singular', () => {
    const of = (slide: object) => page(slide as WrappedSlide, 1).title.replaceAll(/[|\s]+/g, ' ')
    const [habit, day, streak] = locale === 'en' ? ['Habit logged', 'Active day', 'day in the best streak'] : ['Hábito registrado', 'Dia ativo', 'dia na melhor sequência']
    expect(of({ id: 'completions', totalCompletions: 1 })).toBe(habit)
    expect(of({ id: 'activeDays', activeDays: 1, completionRate: 10 })).toBe(day)
    expect(of({ id: 'streak', bestStreak: 1, currentStreak: 1 })).toBe(streak)
  })
})

describe('what Orbit does in a habit flow', () => {
  const targetOf = (scene: SceneSpec) => scene.options?.target

  it('stands on the hour of the ruler at the time step', () => {
    expect(targetOf(habitFlowScene('time', 'shoe').scene)).toBe('ruler-now')
    expect(habitFlowScene('time', 'book').scene.options?.with).toEqual([{ act: 'prize', options: { target: 'sky', name: 'book' } }])
  })

  it('walks on the chosen days, and stands beside the object before a day is chosen', () => {
    expect(targetOf(habitFlowScene('repeat', 'shoe', true).scene)).toBe('week-day')
    expect(targetOf(habitFlowScene('repeat', 'shoe', false).scene)).toBe('sky')
  })

  it('shows the object of the habit, and a shoe when it has none', () => {
    expect(habitFlowScene('details', 'book').scene.options?.name).toBe('book')
    expect(habitFlowScene('details', undefined).scene.options?.name).toBe('shoe')
  })
})

it('gives each shared scene one act', () => {
  for (const scene of Object.values({ ...PROFILE_SCENES, ...HABIT_SHEET_SCENES, sheet: SHEET_SCENE })) expect(scene.act).toMatch(/^[a-z]+$/)
})
