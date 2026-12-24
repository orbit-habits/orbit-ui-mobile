import { describe, expect, it } from 'vitest'
import { dialInnerPath, dialLift, dialPlaces, nextInDial } from '../utils/day-dial'
import { fitTitle, splitTitle, titleLineRatio } from '../utils/title-fit'
import { minutesAtRuler, visibleHourMarks, clockValue } from '../utils/hour-ruler'
import { dayCirclePoints } from '../utils/day-circle'

const none = [false, false, false, false, false]

describe('the places of the day', () => {
  it('puts the habit in front at the height of Orbit and the others above and below it', () => {
    expect(dialPlaces(none, 1, 'phone').map((place) => place.y)).toEqual([-96, 0, 96, 162, 228])
    expect(dialPlaces(none, 1, 'phone')[1]).toEqual({ x: 116, y: 0, hidden: false })
  })

  it('puts open sub-habits closer together', () => {
    expect(dialPlaces([false, true, true, true, false], 0, 'phone').map((place) => place.y)).toEqual([0, 96, 150, 204, 270])
  })

  it('hides a habit that is past the side of a phone or past the ring of a window', () => {
    const many = Array.from({ length: 14 }, () => false)
    expect(dialPlaces(many, 0, 'phone').at(-1)!.hidden).toBe(true)
    expect(dialPlaces(many, 0, 'wide').filter((place) => !place.hidden)).toHaveLength(4)
  })

  it('lifts the ring when most of the day comes after the habit in front', () => {
    expect(dialLift(dialPlaces(none, 0, 'phone'), 'phone')).toBe(104)
    expect(dialLift(dialPlaces(none, 4, 'phone'), 'phone')).toBe(-60)
    expect(dialLift(dialPlaces(none, 0, 'wide'), 'wide')).toBe(0)
  })

  it('keeps the habits where they were when the first steps come after them', () => {
    const habits = dialPlaces([false, false], 0, 'phone')
    const withSteps = dialPlaces([false, false, false, false, false], 0, 'phone')
    const steps = [false, false, true, true, true]
    expect(dialLift(withSteps, 'phone', steps, 0)).toBe(dialLift(habits, 'phone'))
    expect(dialLift(withSteps, 'phone', steps, 3)).toBe(dialLift(withSteps, 'phone', [], 3))
  })

  it('draws one inner orbit for each habit with open sub-habits', () => {
    const parts = [false, true, true, false, true]
    expect(dialInnerPath(parts, dialPlaces(parts, 3, 'phone'), 3, 'phone').match(/M/g)).toHaveLength(2)
    expect(dialInnerPath(none, dialPlaces(none, 0, 'phone'), 0, 'phone')).toBe('')
  })
})

describe('the habit that comes to the front after a check', () => {
  const day = (done: string, children = '') => [...'abcde'].map((id) => ({ id, done: done.includes(id), child: children.includes(id) }))

  it.each([
    ['the next open one', day('b'), 1, 'c'],
    ['round the end of the day', day('cde'), 4, 'a'],
    ['none when the day is complete', day('abcde'), 2, null],
    ['the next open sub-habit', day('b', 'bcd'), 1, 'c'],
    ['the habit after its last sub-habit', day('bcd', 'bcd'), 3, 'a'],
    ['past the open sub-habits of a done habit', day('ab', 'cd'), 0, 'e'],
  ] as const)('is %s', (_, items, checked, next) => {
    const list = items[1]!.child || !items[2]!.child ? items : items.map((item) => (item.id === 'b' ? { ...item, done: true } : item))
    expect(nextInDial(list, checked)).toBe(next)
  })
})

describe('the large title', () => {
  it.each([
    ['Hoje', ['Hoje']],
    ['Nenhum hábito ainda', ['Nenhum', 'hábito ainda']],
    ['Mover para|qual hábito?', ['Mover para', 'qual hábito?']],
    ['Conquistas', ['Conquistas']],
  ])('puts "%s" in even lines', (text, lines) => { expect(splitTitle(text)).toEqual(lines) })

  it('gets smaller until its longest line fits', () => {
    const { lines, size } = fitTitle('Reorganizamos tudo com muito cuidado', { width: 300 })
    expect(Math.max(...lines.map(titleLineRatio)) * size).toBeLessThanOrEqual(300)
    expect(fitTitle('Hoje', { width: 300 }).size).toBe(32)
  })
})

describe('the hour ruler', () => {
  it('hides the marks that the label of the hour covers', () => {
    expect(visibleHourMarks(18 * 60, false)).toEqual([0, 6, 12, 24])
    expect(visibleHourMarks(15 * 60, true)).toEqual([0, 6, 24])
  })
  it.each([[0, '00:00'], [0.5, '12:00'], [0.26, '06:00'], [1, '23:30'], [-1, '00:00']])('reads %s of the line as %s', (part, value) => {
    expect(clockValue(minutesAtRuler(part))).toBe(value)
  })
})

it('puts today at the top of the circle of days', () => {
  const points = dayCirclePoints(['done', 'open', 'frozen', 'done'], { size: 200 })
  expect(points.at(-1)).toMatchObject({ x: 100, state: 'today' })
  expect(points.at(-1)!.y).toBeLessThan(10)
  expect(points.map((point) => point.state)).toEqual(['done', 'open', 'frozen', 'today'])
})

it.each([170, 230, 420])('keeps each dot of the circle inside its box of %i points', (size) => {
  for (const point of dayCirclePoints(Array.from({ length: 30 }, () => 'done' as const), { size })) {
    expect(Math.min(point.x, point.y) - point.r).toBeGreaterThanOrEqual(0)
    expect(Math.max(point.x, point.y) + point.r).toBeLessThanOrEqual(size)
  }
})
