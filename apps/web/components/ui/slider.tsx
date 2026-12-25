'use client'

import type { PointerEvent } from 'react'
import * as Primitive from '@radix-ui/react-slider'
import type { SliderProps } from '@orbit/shared/contracts/forms'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { questionSliderTick, questionSliderValue, questionSliderValueAtTick } from '@orbit/shared/types/question-block'
import { useTrackTouch } from '@/hooks/use-track-touch'

export function Slider({ label, value, valueText, min, max, step, disabled, onChange }: Readonly<SliderProps>) {
  const tickCount = questionSliderTick(max, min, step)
  const tick = questionSliderTick(value ?? min, min, step)
  const select = (next: number) => onChange(questionSliderValueAtTick(min, step, next))
  const touch = useTrackTouch((event: PointerEvent) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    onChange(questionSliderValue(min, max, step, (event.clientX - left - TOUCH_TARGET_MIN / 2) / (width - TOUCH_TARGET_MIN)))
  })
  // WHY: the library moves the value at the first touch, also when that finger scrolls the page, and it leaves a prevented event alone. https://github.com/radix-ui/primitives/blob/main/packages/react/slider/src/slider.tsx
  const own = (handle: (event: PointerEvent) => void) => (event: PointerEvent) => { event.preventDefault(); if (!disabled) handle(event) }
  return <Primitive.Root disabled={disabled} min={0} max={tickCount} step={1} value={[tick]}
    onValueChange={values => select(values[0]!)}
    onPointerDown={own((event) => { event.currentTarget.querySelector<HTMLElement>('[role="slider"]')?.focus({ preventScroll: true }); touch.onPointerDown(event) })}
    onPointerMove={own(touch.onPointerMove)} onPointerUp={own(touch.onPointerUp)}
    onKeyDown={event => {
      if (disabled) return
      if (event.key === 'Home') { event.preventDefault(); select(0) }
      if (event.key === 'End') { event.preventDefault(); select(tickCount) }
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); select(tick) }
    }} className="relative flex min-h-[var(--touch-min)] w-full touch-pan-y items-center px-6 data-[disabled]:opacity-60">
    <Primitive.Track className="relative h-1 w-full grow rounded-full bg-[var(--fg-3)]">
      <Primitive.Range className="absolute h-full rounded-full bg-[var(--primary)]" />
    </Primitive.Track>
    <Primitive.Thumb aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value ?? min} aria-valuetext={valueText} aria-disabled={disabled} onKeyDown={event => {
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); if (!disabled) select(tick) }
    }} className="orbit-press-content flex size-[var(--touch-min)] items-center justify-center rounded-full transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]">
      <span aria-hidden="true" className="size-6 rounded-full bg-[var(--primary)]" />
    </Primitive.Thumb>
  </Primitive.Root>
}
