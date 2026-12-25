import { describe, expect, it } from 'vitest'
import { dialEdges, dialFit, dialInnerPath, dialLift, dialMiddle, dialPlaces, dialRing, dialSeats, dialSeen, dialSpan, nextInDial } from '../utils/day-dial'
import { fitTitle, splitTitle, titleLineRatio } from '../utils/title-fit'
import { minutesAtRuler, visibleHourMarks, clockValue } from '../utils/hour-ruler'
import { dayCirclePoints } from '../utils/day-circle'

const none = [false, false, false, false, false]
const partsOf = (list: readonly boolean[]) => (index: number) => list[index] ?? false
const dialEnd = (edges: readonly [number, number]) => edges[1]
const placesOf = (list: readonly boolean[], front: number, layout: 'phone' | 'small' | 'wide') => dialPlaces(partsOf(list), front, layout, dialSpan(list.length, front))

describe('the places of the day', () => {
  it('puts the habit in front at the height of Orbit and the others above and below it', () => {
    expect(placesOf(none, 1, 'phone').map((place) => place.y)).toEqual([-96, 0, 96, 162, 228])
    expect(placesOf(none, 1, 'phone')[1]).toEqual({ x: 116, y: 0, hidden: false })
  })

  it('puts open sub-habits closer together', () => {
    expect(placesOf([false, true, true, true, false], 0, 'phone').map((place) => place.y)).toEqual([0, 96, 150, 204, 270])
  })

  it('hides a habit that is past the side of a phone or past the ring of a window', () => {
    const many = Array.from({ length: 14 }, () => false)
    expect(placesOf(many, 0, 'phone').at(-1)!.hidden).toBe(true)
    expect(placesOf(many, 0, 'wide').filter((place) => !place.hidden)).toHaveLength(4)
  })

  it('gives each habit its own seat for the first paint, before the screen is measured', () => {
    for (const layout of ['phone', 'small', 'wide'] as const) {
      const seats = dialSeats(partsOf(none), () => false, 1, layout, dialSpan(none.length, 1))
      expect(new Set(seats.map((seat) => seat.y)).size).toBe(none.length)
      expect(seats[1]!.seen).toBe(1)
    }
    expect(dialSeats(partsOf(none), () => false, 1, 'wide', dialSpan(none.length, 1))[1]).toEqual({ y: 0, across: 634, seen: 1 })
  })

  it('draws only the habits near the one in front, however long the day is', () => {
    const day = partsOf([])
    expect(dialSpan(2000, 1000)).toEqual({ from: 991, to: 1009 })
    expect(dialSpan(2000, 3)).toEqual({ from: 0, to: 12 })
    expect(dialPlaces(day, 1000, 'phone', dialSpan(2000, 1000))).toHaveLength(19)
  })

  it('shows a habit by its place, so that a habit on the way is as visible as one at rest', () => {
    const edges = dialEdges('phone', false)
    expect(dialSeen(0, edges)).toBe(1)
    expect(dialSeen(228, edges)).toBe(1)
    expect(dialSeen(dialEnd(edges), edges)).toBe(0)
    expect(dialSeen(dialEnd(edges) - 8, edges)).toBeCloseTo(0.5)
    expect(dialSeen(-dialEnd(edges) + 8, edges)).toBeCloseTo(0.5)
  })

  it('takes a habit out of the light before the top or the bottom of a short dial cuts it', () => {
    const edges = dialFit(dialEdges('small', false), 'small', 460, 0)
    expect(dialSeen(-246, edges)).toBe(0)
    expect(dialSeen(-192, edges)).toBeGreaterThan(0)
    expect(dialSeen(-192, edges)).toBeLessThan(1)
    expect(dialSeen(-138, edges)).toBe(1)
    expect(dialSeen(192, edges)).toBe(1)
    expect(dialSeen(246, edges)).toBe(0)
  })

  it.each([401, 423, 483, 529, 562, 690])('keeps the whole ring of a window inside a dial of %i, with free room at each end', (height) => {
    const { radius } = dialRing('wide', height)
    const middle = dialMiddle('wide', height)
    expect(middle - radius).toBeGreaterThanOrEqual(8)
    expect(height - middle - radius).toBeGreaterThanOrEqual(8)
    expect(radius).toBe(Math.min(262, Math.floor(height / 2 - 8)))
  })

  it.each([401, 423, 483, 529, 562, 690])('shows each habit whole or not at all at rest in a window with a dial of %i', (height) => {
    const ring = dialRing('wide', height)
    const [above, below] = dialFit(dialEdges('wide', false, ring), 'wide', height, 0)
    const seen = dialPlaces(partsOf([]), 9, 'wide', dialSpan(19, 9), ring).filter((place) => !place.hidden)
    expect(seen.length).toBeGreaterThanOrEqual(5)
    for (const { y } of seen) {
      expect(dialSeen(y, [above, below], 'wide')).toBe(1)
      expect(dialMiddle('wide', height) + y - 22).toBeGreaterThanOrEqual(0)
      expect(dialMiddle('wide', height) + y + 22).toBeLessThanOrEqual(height)
    }
  })

  it('leaves the arc of a phone as it is at each height', () => {
    expect(dialRing('phone', 300)).toEqual(dialRing('phone'))
    expect(dialMiddle('phone', 500)).toBe(230)
  })

  it('lifts the ring when most of the day comes after the habit in front', () => {
    expect(dialLift(placesOf(none, 0, 'phone'), 'phone')).toBe(104)
    expect(dialLift(placesOf(none, 4, 'phone'), 'phone')).toBe(-60)
    expect(dialLift(placesOf(none, 0, 'wide'), 'wide')).toBe(0)
  })

  it.each([360, 380, 400, 460])('keeps the habit above the one in front in full light in a short dial of %i', (height) => {
    const day = Array.from({ length: 20 }, () => false)
    for (const front of [1, 2, 3, 10]) {
      const { from } = dialSpan(day.length, front)
      const places = placesOf(day, front, 'small')
      const lift = dialLift(places, 'small', () => false, front, from, height)
      expect(dialSeen(places[front - from - 1]!.y, dialFit(dialEdges('small', false), 'small', height, lift))).toBe(1)
    }
  })

  it('keeps the habits where they were when the first steps come after them', () => {
    const habits = placesOf([false, false], 0, 'phone')
    const withSteps = placesOf([false, false, false, false, false], 0, 'phone')
    const steps = (index: number) => index >= 2
    expect(dialLift(withSteps, 'phone', steps, 0)).toBe(dialLift(habits, 'phone'))
    expect(dialLift(withSteps, 'phone', steps, 3)).toBe(dialLift(withSteps, 'phone', () => false, 3))
  })

  it('draws one inner orbit for each habit with open sub-habits', () => {
    const parts = [false, true, true, false, true]
    expect(dialInnerPath(partsOf(parts), placesOf(parts, 3, 'phone'), 3, 'phone').match(/M/g)).toHaveLength(2)
    expect(dialInnerPath(partsOf(none), placesOf(none, 0, 'phone'), 0, 'phone')).toBe('')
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
