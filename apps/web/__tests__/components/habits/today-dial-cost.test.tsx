import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import { TodayDial, type DialRowInfo } from '@/components/habits/habit-list/today-dial'
import { NextIntlClientProvider } from 'next-intl'
import { installLayoutStep } from '@/__tests__/support/layout-step'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { NormalizedHabit } from '@orbit/shared/types/habit'

const layout = installLayoutStep()
const NONE: ReadonlySet<string> = new Set()
const noChildren = () => []
const nothing = () => {}
const notDone = vi.fn(() => false)
const canMove = () => true
const noFacts = (row: DialRowInfo) => ({ facts: [], spoken: row.habit.title })

afterEach(() => { vi.restoreAllMocks() })

function day(count: number) {
  const roots = Array.from({ length: count }, (_, index) => createMockHabit({ id: `h-${index}`, title: `Habit ${index}` }))
  const rowOf = vi.fn((habit: NormalizedHabit, depth: number, hasChildren: boolean): DialRowInfo => ({ habit, depth, hasChildren, loggable: true, readOnly: false, state: 'empty', canDrill: false, actions: {} }))
  const onScene = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><NextIntlClientProvider locale="en" messages={en as never}>
      <TodayDial roots={roots} getVisibleChildren={noChildren} open={NONE} onToggleOpen={nothing} doneOf={notDone} rowOf={rowOf} factsOf={noFacts} canMove={canMove} refusedId={null} onScene={onScene} stepsEnabled={false} />
    </NextIntlClientProvider></QueryClientProvider>,
  )
  const opened = { asks: rowOf.mock.calls.length, nodes: document.querySelectorAll('*').length }
  rowOf.mockClear()
  fireEvent.keyDown(screen.getByRole('list', { name: en.today.dial.label }), { key: 'ArrowDown' })
  return { ...opened, turnAsks: rowOf.mock.calls.length, scene: onScene.mock.calls.at(-1)![0] }
}

it('costs the same to open and to turn a day of 40 habits and a day of 1000', () => {
  const short = day(40)
  document.body.replaceChildren()
  const long = day(1000)
  expect(long.asks).toBe(short.asks)
  expect(long.nodes).toBe(short.nodes)
  expect(long.turnAsks).toBe(short.turnAsks)
  expect(long.scene.front).toBe(1)
})

it('answers a press with no read of the size of the wheel, and asks for no other habit of the day', () => {
  const press = (count: number) => {
    const size = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(500)
    day(count)
    size.mockClear()
    notDone.mockClear()
    fireEvent.click(document.querySelector('[data-front] [data-habit-row-control="check"]')!)
    const asked = { sizes: size.mock.calls.length, habits: notDone.mock.calls.length }
    document.body.replaceChildren()
    return asked
  }
  const short = press(40)
  expect(short.sizes).toBe(0)
  expect(short.habits).toBeLessThan(40)
  expect(press(1000)).toEqual(short)
})

it('opens in a window with no read of the size of the wheel, and takes its room after the browser placed it', () => {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: query === '(min-width: 1024px)', media: query, addEventListener: nothing, removeEventListener: nothing }) as unknown as MediaQueryList)
  const size = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(500)
  day(40)
  expect(size).not.toHaveBeenCalled()
  layout()
  expect(document.querySelector<HTMLElement>('[style*="--middle"]')).not.toBeNull()
})

it('brings every habit of a long day in reach of a screen reader, and says its place in the day', () => {
  day(60)
  const roster = screen.getByRole('list', { name: en.habits.sectionLabel })
  const last = () => [...roster.querySelectorAll('li')].at(-1)!
  while (last().getAttribute('aria-posinset') !== '60') fireEvent.focus(last().firstElementChild!)
  expect(last().getAttribute('aria-setsize')).toBe('60')
  fireEvent.click(last().firstElementChild!)
  expect(document.querySelector('[data-front] b')!.textContent).toBe('Habit 59')
})
