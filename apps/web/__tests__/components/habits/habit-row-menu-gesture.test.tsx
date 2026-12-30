import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'

const onDetail = vi.fn()
const onEdit = vi.fn()
beforeEach(() => { vi.useFakeTimers(); onDetail.mockReset() })
afterEach(() => { cleanup(); vi.useRealTimers() })

function row() {
  render(<NextIntlClientProvider locale="en" messages={en as never} timeZone="UTC"><HabitRow habit={createMockHabit({ title: 'Read' })} state="empty" actions={{ onLog: vi.fn(), onDetail, onEdit }} /></NextIntlClientProvider>)
  return document.querySelector<HTMLElement>('[data-testid="habit-row"]')!
}
const touch = (target: HTMLElement, type: string, x: number, pointerType = 'touch') => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 20 })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  act(() => { target.dispatchEvent(event) })
}
const wait = (time: number) => act(() => { vi.advanceTimersByTime(time) })
const menuIsOpen = () => document.querySelector('[data-habit-row-control="menu"]')?.getAttribute('aria-expanded') === 'true'

describe('the menu of a habit row on a touch screen', () => {
  it('opens with a long press, and the lift of the finger opens no page', () => {
    const target = row()
    touch(target, 'pointerdown', 20)
    wait(600)
    expect(menuIsOpen()).toBe(true)
    touch(target, 'pointerup', 20)
    fireEvent.click(target.querySelector('button')!)
    expect(onDetail).not.toHaveBeenCalled()
  })

  it('stays closed when the finger moves, and after a short press', () => {
    const target = row()
    touch(target, 'pointerdown', 20)
    touch(target, 'pointermove', 60)
    wait(600)
    touch(target, 'pointerup', 60)
    touch(target, 'pointerdown', 20)
    wait(100)
    touch(target, 'pointerup', 20)
    wait(600)
    expect(menuIsOpen()).toBe(false)
  })

  it('listens to a finger only while one is on the row, so a long list mounts with little work', () => {
    const listen = vi.spyOn(HTMLElement.prototype, 'addEventListener')
    const target = row()
    const heard = () => listen.mock.calls.flatMap(([type], index) => listen.mock.contexts[index] === target ? [type] : [])
    expect(heard()).toEqual(['keydown', 'contextmenu', 'pointerdown'])
    touch(target, 'pointerdown', 20)
    expect(heard()).toContain('pointermove')
    listen.mockRestore()
  })

  it('waits for the right button of a mouse', () => {
    const target = row()
    touch(target, 'pointerdown', 20, 'mouse')
    wait(600)
    expect(menuIsOpen()).toBe(false)
    act(() => { fireEvent.contextMenu(target) })
    expect(menuIsOpen()).toBe(true)
  })
})
