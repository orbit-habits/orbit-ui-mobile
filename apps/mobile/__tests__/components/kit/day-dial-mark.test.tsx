import type { ReactElement } from 'react'
import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DialHabit } from '@orbit/shared/contracts/kit'
import { DayDial } from '@/components/kit/day-dial'
import { HabitMark } from '@/components/kit/habit-mark'
import { SceneLayerContext } from '@/components/scene'
import { publishScene } from '@/components/scene/scene-controls'

let tree: ReactTestRenderer | undefined
const mount = (element: ReactElement) => { void act(() => { tree = create(element) }); return tree!.root }
afterEach(() => { void act(() => tree?.unmount()); tree = undefined })

const wordsIn = (place: ReactTestInstance) => place.findAllByType(Text).map((node) => [node.props.children].flat().join(''))
const marksIn = (place: ReactTestInstance) => place.findAllByType(HabitMark).map((mark) => wordsIn(mark).join(''))
const moonOf = (root: ReactTestInstance, id: string) => root.findAll((node) => node.props.testID === `dial-habit-${id}`)[0]!

const day: DialHabit[] = [
  { id: 'home', emoji: '🏠', title: 'House', done: false, expanded: true, parts: { done: 0, total: 2, label: '0 of 2' } },
  { id: 'dishes', emoji: '🍽️', title: 'Dishes', done: false, depth: 1 },
  { id: 'lunch', emoji: '', title: 'Lunch', done: false, depth: 1 },
  { id: 'charger', emoji: '', title: 'charger', done: false },
  { id: 'step', emoji: '', title: 'First step', done: false, step: true },
]
const mountDial = (front: string) => {
  const root = mount(<DayDial habits={day} habitOf={(id) => day.find((habit) => habit.id === id)} front={front} onFront={vi.fn()} onOpen={vi.fn()} onToggleParts={vi.fn()} onCheck={vi.fn()} checkLabel={(id) => `log ${id}`} label="Today" />)
  const dial = root.findAll((node) => node.props.testID === 'day-dial')[0]!
  void act(() => { (dial.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } }) })
  return root
}

describe('a habit with no emoji on the dial (mobile)', () => {
  it.each(['home', 'charger'])('is the first letter of its name on the dial while %s is in front', (front) => {
    expect(marksIn(moonOf(mountDial(front), 'charger'))).toEqual(['C'])
  })
})

describe('a sub-habit on the dial (mobile)', () => {
  it('is a point until it stands in front', () => {
    const root = mountDial('home')
    for (const id of ['dishes', 'lunch']) expect(marksIn(moonOf(root, id)), `${id} away from the front`).toEqual([])
  })

  it.each([['dishes', '🍽️'], ['lunch', 'L']])('shows the mark of %s in front', (id, mark) => {
    expect(marksIn(moonOf(mountDial(id), id))).toEqual([mark])
  })

  it('leaves a first step as a point in front too', () => {
    expect(marksIn(moonOf(mountDial('step'), 'step'))).toEqual([])
  })
})

it('shrinks the words of a first step to its room, and never the words of the person (mobile)', () => {
  const root = mountDial('home')
  const words = (title: string) => root.findAll((node) => String(node.type) === 'Text' && node.props.children === title)[0]!
  expect(words('First step').props).toMatchObject({ adjustsFontSizeToFit: true, minimumFontScale: 0.8 })
  expect(words('charger').props.adjustsFontSizeToFit).toBe(false)
})

describe('the emoji of the habit in front when a scene draws (mobile)', () => {
  const pills: DialHabit[] = [{ id: 'pills', emoji: '💊', title: 'Take a vitamin', done: false, object: 'bottle' }]
  const markOfPage = () => {
    const root = mount(
      <SceneLayerContext.Provider value="page">
        <DayDial habits={pills} habitOf={(id) => pills.find((habit) => habit.id === id)} front="pills" onFront={vi.fn()} onOpen={vi.fn()} onToggleParts={vi.fn()} onCheck={vi.fn()} checkLabel={(id) => `log ${id}`} label="Today" />
      </SceneLayerContext.Provider>,
    )
    const dial = root.findAll((node) => node.props.testID === 'day-dial')[0]!
    void act(() => { (dial.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } }) })
    return () => StyleSheet.flatten(root.findAllByType(HabitMark)[0]!.parent!.props.style as StyleProp<ViewStyle>).opacity ?? 1
  }
  afterEach(() => { void act(() => { publishScene({ live: { page: false, conversation: false, over: false } }) }) })

  it('stays when only the scene of a sheet draws, so the page never shows an empty place', () => {
    const opacity = markOfPage()
    void act(() => { publishScene({ live: { over: true } }) })
    expect(opacity()).toBe(1)
  })

  it('gives its place to the drawing when the scene of its own page draws', () => {
    const opacity = markOfPage()
    void act(() => { publishScene({ live: { page: true } }) })
    expect(opacity()).toBe(0)
    void act(() => { publishScene({ live: { page: false, over: true } }) })
    expect(opacity()).toBe(1)
  })
})
