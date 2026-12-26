import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { HourRuler } from '@/components/kit/hour-ruler'
import { Slider } from '@/components/ui/slider'

const held = new Set<Element>()
const box = { left: 0, width: 240, top: 0, height: 58, right: 240, bottom: 58, x: 0, y: 0, toJSON: () => ({}) }

beforeEach(() => {
  held.clear()
  Element.prototype.setPointerCapture = function hold(this: Element) { held.add(this) }
  Element.prototype.hasPointerCapture = function holds(this: Element) { return held.has(this) }
  Element.prototype.releasePointerCapture = function free(this: Element) { held.delete(this) }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box)
})

const tracks = {
  ruler: (onChange: (value: never) => void) => <HourRuler value="20:00" label="Track" uses12HourClock={false} formatTime={(time) => time} onChange={onChange as (value: string) => void} />,
  slider: (onChange: (value: never) => void) => <Slider label="Track" value={9} valueText="9" min={0} max={10} step={1} onChange={onChange as (value: number) => void} />,
}

it.each([['ruler', '12:00'], ['slider', 5]] as const)('moves the %s with a press and with a sideways drag, and leaves it alone while the finger scrolls the page', (name, middle) => {
  const onChange = vi.fn()
  render(tracks[name](onChange))
  const track = screen.getByRole('slider', { name: 'Track' })
  const finger = { pointerId: 1, pointerType: 'touch' }

  fireEvent.pointerDown(track, { ...finger, clientX: 120 })
  fireEvent.pointerMove(track, { ...finger, clientX: 122 })
  fireEvent.pointerCancel(track, finger)
  expect(onChange).not.toHaveBeenCalled()

  held.clear()
  fireEvent.pointerDown(track, { ...finger, clientX: 120 })
  fireEvent.pointerUp(track, { ...finger, clientX: 120 })
  expect(onChange).toHaveBeenLastCalledWith(middle)

  onChange.mockClear()
  held.clear()
  fireEvent.pointerDown(track, { ...finger, clientX: 200 })
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.pointerMove(track, { ...finger, clientX: 120 })
  expect(onChange).toHaveBeenLastCalledWith(middle)

  onChange.mockClear()
  held.clear()
  fireEvent.pointerDown(track, { pointerId: 2, pointerType: 'mouse', clientX: 120 })
  expect(onChange).toHaveBeenLastCalledWith(middle)
})
