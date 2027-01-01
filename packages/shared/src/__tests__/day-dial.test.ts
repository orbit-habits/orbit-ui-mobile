import { describe, expect, it } from 'vitest'
import { DIAL_CENTER, DIAL_FRONT_ROOM, dialEdges, dialFit, dialGroups, dialInnerPath, dialInset, dialLeast, dialLift, dialTitleSize, dialMiddle, dialPlaces, dialRing, dialSeats, dialSeen, dialSpan, nextInDial } from '../utils/day-dial'
import { fitTitle, splitTitle, titleLineRatio } from '../utils/title-fit'
import { minutesAtRuler, visibleHourMarks, clockValue } from '../utils/hour-ruler'
import { dayCircleLine, dayCirclePoints } from '../utils/day-circle'

const none = [0, 0, 0, 0, 0]
const depthsOf = (list: readonly number[]) => (index: number) => list[index] ?? 0
const dialEnd = (edges: readonly [number, number]) => edges[1]
const placesOf = (list: readonly number[], front: number, layout: 'phone' | 'small' | 'wide') => dialPlaces(depthsOf(list), front, layout, dialSpan(list.length, front))

describe('the places of the day', () => {
  it('puts the habit in front at the height of Orbit and the others above and below it', () => {
    expect(placesOf(none, 1, 'phone').map((place) => place.y)).toEqual([-96, 0, 96, 162, 228])
    expect(placesOf(none, 1, 'phone')[1]).toEqual({ x: 116, y: 0, hidden: false })
  })

  it('puts open sub-habits closer together', () => {
    expect(placesOf([0, 1, 1, 1, 0], 0, 'phone').map((place) => place.y)).toEqual([0, 96, 150, 204, 270])
  })

  it.each(['phone', 'small', 'wide'] as const)('makes room for a second line on both sides of the front habit in %s', (layout) => {
    const span = dialSpan(9, 4)
    const depthOf = depthsOf([0, 0, 0, 0, 1, 1, 1, 0, 0])
    const ring = dialRing(layout)
    const one = dialPlaces(depthOf, 4, layout, span, ring)
    const two = dialPlaces(depthOf, 4, layout, span, ring, 11.5)
    expect(dialPlaces(depthOf, 4, layout, span, ring, 0)).toEqual(one)
    expect(two[3]!.y).toBe(one[3]!.y - 11.5)
    expect(two[4]).toEqual(one[4])
    expect(two[5]!.y).toBe(one[5]!.y + 11.5)
    expect(two.map((place) => place.hidden)).toEqual(one.map((place) => place.hidden))
    expect(dialLift(two, layout, undefined, 4, span.from, 640, 11.5)).toBe(dialLift(one, layout, undefined, 4, span.from, 640))
  })

  it('hides a habit that is past the side of a phone or past the ring of a window', () => {
    const many = Array.from({ length: 14 }, () => 0)
    expect(placesOf(many, 0, 'phone').at(-1)!.hidden).toBe(true)
    expect(placesOf(many, 0, 'wide').filter((place) => !place.hidden)).toHaveLength(4)
  })

  it('gives each habit its own seat for the first paint, before the screen is measured', () => {
    for (const layout of ['phone', 'small', 'wide'] as const) {
      const seats = dialSeats(depthsOf(none), () => false, 1, layout, dialSpan(none.length, 1))
      expect(new Set(seats.map((seat) => seat.y)).size).toBe(none.length)
      expect(seats[1]!.seen).toBe(1)
    }
    expect(dialSeats(depthsOf(none), () => false, 1, 'wide', dialSpan(none.length, 1))[1]).toEqual({ y: 0, across: 634, seen: 1 })
  })

  it('draws only the habits near the one in front, however long the day is', () => {
    const day = depthsOf([])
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
    const seen = dialPlaces(depthsOf([]), 9, 'wide', dialSpan(19, 9), ring).filter((place) => !place.hidden)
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
    const day = Array.from({ length: 20 }, () => 0)
    for (const front of [1, 2, 3, 10]) {
      const { from } = dialSpan(day.length, front)
      const places = placesOf(day, front, 'small')
      const lift = dialLift(places, 'small', () => false, front, from, height)
      expect(dialSeen(places[front - from - 1]!.y, dialFit(dialEdges('small', false), 'small', height, lift))).toBe(1)
    }
  })

  it.each(['phone', 'small'] as const)('keeps the first habit whole in a %s dial of the least height', (layout) => {
    const day = Array.from({ length: 7 }, () => 0)
    const height = dialLeast(layout)
    for (const front of [0, 1, 3, 6]) {
      const { from } = dialSpan(day.length, front)
      const places = placesOf(day, front, layout)
      const lift = dialLift(places, layout, () => false, front, from, height)
      const middle = height * DIAL_CENTER[layout] - lift
      expect(middle - DIAL_FRONT_ROOM, `the top of habit ${front} in front`).toBeGreaterThanOrEqual(0)
      expect(middle + DIAL_FRONT_ROOM, `the bottom of habit ${front} in front`).toBeLessThanOrEqual(height)
      const edges = dialFit(dialEdges(layout, false), layout, height, lift)
      const near = [places[front - from - 1], places[front - from + 1]].filter((place) => place !== undefined)
      expect(near.some((place) => dialSeen(place.y, edges, layout) === 1), `a habit next to habit ${front} in full light`).toBe(true)
    }
  })

  it('gives the dial the room of the habit in front and one habit above and below it', () => {
    expect([dialLeast('phone'), dialLeast('small'), dialLeast('wide')]).toEqual([274, 266, 316])
  })

  it('lifts the ring as before in a dial that has the room', () => {
    expect(dialLift(placesOf(none, 0, 'small'), 'small', () => false, 0, 0, 369)).toBe(60)
    expect(dialLift(placesOf(none, 0, 'phone'), 'phone', () => false, 0, 0, 569)).toBe(104)
    expect(dialLift(placesOf(none, 4, 'small'), 'small', () => false, 4, 0, 369)).toBe(-60)
  })

  it('keeps the habits where they were when the first steps come after them', () => {
    const habits = placesOf([0, 0], 0, 'phone')
    const withSteps = placesOf(none, 0, 'phone')
    const steps = (index: number) => index >= 2
    expect(dialLift(withSteps, 'phone', steps, 0)).toBe(dialLift(habits, 'phone'))
    expect(dialLift(withSteps, 'phone', steps, 3)).toBe(dialLift(withSteps, 'phone', () => false, 3))
  })

  it('draws one inner orbit for each habit with open sub-habits', () => {
    const parts = [0, 1, 1, 0, 1]
    expect(dialInnerPath(depthsOf(parts), parts.length, placesOf(parts, 3, 'phone'), 3, 'phone', dialSpan(parts.length, 3)).match(/M/g)).toHaveLength(2)
    expect(dialInnerPath(depthsOf(none), none.length, placesOf(none, 0, 'phone'), 0, 'phone', dialSpan(none.length, 0))).toBe('')
  })
})

describe('the levels of a habit with sub-habits inside sub-habits', () => {
  const day = [0, 0, 1, 2, 2, 1, 1, 0]
  const depthOf = depthsOf(day)
  const span = dialSpan(day.length, 3)

  it.each(['phone', 'small', 'wide'] as const)('gives each level its own orbit on a %s dial, and the deepest one never goes back', (layout) => {
    const insets = [0, 1, 2, 3, 4].map((depth) => dialInset(depth, layout))
    for (let depth = 1; depth < insets.length; depth += 1) expect(insets[depth]! - insets[depth - 1]!).toBeGreaterThanOrEqual(12)
    expect(dialInset(9, layout)).toBe(insets.at(-1))
  })

  it('groups the sub-habits of one habit, also past the ones that stand deeper', () => {
    expect(dialGroups(depthOf, day.length, span)).toEqual([
      { home: 1, first: 2, last: 6, depth: 1 },
      { home: 2, first: 3, last: 4, depth: 2 },
    ])
  })

  it('finds the habit of a group that starts before the drawn habits', () => {
    const long = [0, ...Array.from({ length: 30 }, () => 1), 0]
    expect(dialGroups(depthsOf(long), long.length, dialSpan(long.length, 20))).toEqual([{ home: 0, first: 1, last: 30, depth: 1 }])
  })

  it('draws one line for each group', () => {
    const line = dialInnerPath(depthOf, day.length, placesOf(day, 3, 'wide'), 3, 'wide', span)
    expect(line.match(/M/g)).toHaveLength(2)
    expect(line.match(/A/g)).toHaveLength(2)
  })

  it('leaves more room where a deeper group ends than between its sub-habits', () => {
    const y = placesOf(day, 0, 'phone').map((place) => place.y)
    const steps = y.slice(1).map((value, index) => value - y[index]!)
    expect(steps[3]).toBeLessThan(steps[4]!)
    expect(steps[5]).toBe(steps[3])
  })
})

describe('the habit that comes to the front after a check', () => {
  const day = (done: string, children = '') => [...'abcde'].map((id) => ({ id, done: done.includes(id), depth: children.includes(id) ? 1 : 0 }))

  it.each([
    ['the next open one', day('b'), 1, 'c'],
    ['round the end of the day', day('cde'), 4, 'a'],
    ['none when the day is complete', day('abcde'), 2, null],
    ['the next open sub-habit', day('b', 'bcd'), 1, 'c'],
    ['the habit after its last sub-habit', day('bcd', 'bcd'), 3, 'a'],
    ['past the open sub-habits of a done habit', day('ab', 'cd'), 0, 'e'],
  ] as const)('is %s', (_, items, checked, next) => {
    const list = items[1]!.depth || !items[2]!.depth ? items : items.map((item) => (item.id === 'b' ? { ...item, done: true } : item))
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

it('closes the circle with a line only while a turn has no point, and the line goes through the points', () => {
  const room = { size: 200 }
  expect(dayCircleLine(['done', 'open'], room)).toBeNull()
  const radius = dayCircleLine(['none', 'none', 'none', 'done'], room)!
  const [today] = dayCirclePoints(['none', 'none', 'none', 'done'], room)
  expect(100 - today!.y).toBeCloseTo(radius, 0)
})

describe('the size of the name in front', () => {
  it.each([
    ['Walk', 24, 141, 24],
    ['Conferências', 24, 111, 18],
    ['Cliente azul', 21, 85, 21],
    ['Extraordinariamente', 24, 85, 16],
  ])('%s at %i in a room of %i is %i', (title, size, room, expected) => {
    expect(dialTitleSize(title, size, room)).toBe(expected)
  })
  it('fits both lines even when each word alone fits at full size', () => {
    expect(dialTitleSize('One two three four five', 24, 141)).toBe(22)
    expect(dialTitleSize('Beber 2 litros de água', 24, 140)).toBe(23)
    expect(dialTitleSize('Beber 2 litros de água', 24, 162)).toBe(24)
  })
})

it('the tall arc holds five habits below the front habit', () => {
  const places = dialPlaces(() => 0, 0, 'tall', dialSpan(6, 0))
  expect(places.map((place) => place.y)).toEqual([0, 96, 162, 228, 294, 360])
  expect(places.every((place) => !place.hidden)).toBe(true)
  for (const height of [680, 749, 905]) {
    const lift = dialLift(places, 'tall', () => false, 0, 0, height)
    const edges = dialFit(dialEdges('tall', false), 'tall', height, lift)
    expect(places.map(({ y }) => dialSeen(y, edges, 'tall'))).toEqual([1, 1, 1, 1, 1, 1])
  }
})
