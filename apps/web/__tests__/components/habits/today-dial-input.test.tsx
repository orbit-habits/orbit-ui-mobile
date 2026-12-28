import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { TodayDial, type DialRowInfo } from '@/components/habits/habit-list/today-dial'
import { publishSceneControls } from '@/components/scene/scene-controls'

const NONE: ReadonlySet<string> = new Set()
const onDetail = vi.fn()
const cheer = vi.fn(), sigh = vi.fn()
const wheel = () => screen.getByRole('list', { name: en.today.dial.label })
const inFront = () => document.querySelector('.k-moon[data-front]')!
const openButton = () => inFront().querySelector<HTMLElement>('[data-dial-open]')!
const nextTask = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 0) }))
const checkEnds = () => act(() => new Promise<void>((resolve) => { requestAnimationFrame(() => { setTimeout(resolve, 0) }) }))

function showDay(overrides: Partial<NormalizedHabit> = {}) {
  const roots = Array.from({ length: 5 }, (_, index) => createMockHabit({ id: `h-${index}`, title: `Habit ${index}`, ...overrides }))
  const rowOf = (habit: NormalizedHabit, depth: number, hasChildren: boolean): DialRowInfo => ({ habit, depth, hasChildren, loggable: true, readOnly: false, state: 'empty', canDrill: false, actions: { onDetail, onLog: vi.fn(), onUnlog: vi.fn() } })
  render(
    <QueryClientProvider client={new QueryClient()}><NextIntlClientProvider locale="en" messages={en as never}>
      <TodayDial roots={roots} getVisibleChildren={() => []} open={NONE} onToggleOpen={() => {}} doneOf={() => false} rowOf={rowOf} factsOf={(row) => ({ facts: [], spoken: row.habit.title })} canMove={() => true} refusedId={null} onScene={() => {}} stepsEnabled={false} />
    </NextIntlClientProvider></QueryClientProvider>,
  )
}

beforeEach(() => {
  onDetail.mockClear()
  cheer.mockClear()
  sigh.mockClear()
  publishSceneControls({ cheer, sigh } as never)
  HTMLElement.prototype.setPointerCapture = vi.fn()
})
afterEach(() => {
  publishSceneControls(null)
  Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture')
})

it('does not turn the wheel with the right button of the mouse', () => {
  showDay()
  fireEvent.pointerDown(wheel(), { button: 2, buttons: 2, pointerType: 'mouse', clientY: 400 })
  fireEvent.pointerMove(wheel(), { buttons: 2, pointerType: 'mouse', clientY: 200 })
  expect(inFront().getAttribute('data-habit-id')).toBe('h-0')
})

it('leaves the wheel where it is when the button was let go outside the window', () => {
  showDay()
  fireEvent.pointerDown(wheel(), { button: 0, buttons: 1, pointerType: 'mouse', clientY: 400 })
  fireEvent.pointerMove(wheel(), { buttons: 0, pointerType: 'mouse', clientY: 100 })
  expect(inFront().getAttribute('data-habit-id')).toBe('h-0')
})

it('opens the habit in front with the keyboard after a drag', async () => {
  showDay()
  fireEvent.pointerDown(wheel(), { button: 0, buttons: 1, pointerType: 'mouse', clientY: 400 })
  fireEvent.pointerMove(wheel(), { buttons: 1, pointerType: 'mouse', clientY: 300 })
  fireEvent.pointerUp(wheel(), { button: 0, pointerType: 'mouse', clientY: 300 })
  fireEvent.click(openButton())
  expect(onDetail).not.toHaveBeenCalled()
  await nextTask()
  fireEvent.click(openButton())
  expect(onDetail).toHaveBeenCalledOnce()
})

it('keeps the hidden list of the day out of the Tab order', () => {
  showDay()
  const buttons = screen.getByRole('list', { name: en.habits.sectionLabel }).querySelectorAll('button')
  expect(buttons.length).toBeGreaterThan(0)
  for (const button of buttons) expect(button.tabIndex).toBe(-1)
})

it.each([[false, 1], [true, 0]])('cheers for a check, and sighs for the slip of a habit to avoid (%s)', async (isBadHabit, times) => {
  showDay({ isBadHabit })
  const check = inFront().querySelector<HTMLElement>('.k-check')!
  expect(check.hasAttribute('data-slip')).toBe(isBadHabit)
  fireEvent.click(check)
  expect(cheer).toHaveBeenCalledTimes(times)
  expect(sigh).toHaveBeenCalledTimes(1 - times)
  await checkEnds()
})
