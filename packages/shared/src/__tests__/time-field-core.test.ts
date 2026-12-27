import { describe, expect, it, vi } from 'vitest'
import type { Time24 } from '../contracts/forms'
import { createUseTimeField, settleTypedTimes, type TimeFieldInput } from '../hooks/time-field-core'
import { createHookStateHarness } from '../test-support/hook-state'

function mountTimeField(start: Time24 | '', hourCycle: 'h23' | 'h12' = 'h23') {
  const harness = createHookStateHarness()
  const effects: { dependencies?: readonly unknown[]; cleanup?: void | (() => void) }[] = []
  let effectIndex = 0
  const useTimeField = createUseTimeField({
    useState: harness.useState,
    useRef: (initial) => harness.useState(() => ({ current: initial }))[0],
    useEffect: (effect, dependencies) => {
      const slot = effects[effectIndex] ?? (effects[effectIndex] = {})
      effectIndex += 1
      if (slot.dependencies && slot.dependencies.every((value, index) => Object.is(value, dependencies[index]))) return
      if (typeof slot.cleanup === 'function') slot.cleanup()
      slot.dependencies = dependencies
      slot.cleanup = effect()
    },
  })
  const held = { value: start }
  const onChange = vi.fn((value: Time24) => { held.value = value })
  const onClear = vi.fn(() => { held.value = '' })
  const input = (): TimeFieldInput => ({ value: held.value, hourCycle, disabled: false, onChange, onClear, closeSheet: (after) => after() })
  const render = () => { effectIndex = 0; return harness.render(() => useTimeField(input())) }
  const unmount = () => { for (const slot of effects) if (typeof slot.cleanup === 'function') slot.cleanup() }
  return { held, onChange, onClear, render, unmount }
}

function type(field: ReturnType<typeof mountTimeField>, text: string) {
  field.render().beginTyping()
  field.render().changeText(text)
  return field.render()
}

describe('the typed hour of a time field', () => {
  it('keeps a text that it cannot read, says so, and saves nothing', () => {
    const field = mountTimeField('18:00')
    type(field, '25:00').finishTyping()
    const state = field.render()
    expect(state.inputValue).toBe('25:00')
    expect(state.invalid).toBe(true)
    expect(field.held.value).toBe('18:00')
    expect(settleTypedTimes()).toBe('invalid')
    field.render().changeText('19h30')
    expect(field.render().invalid).toBe(false)
    field.render().finishTyping()
    expect(field.held.value).toBe('19:30')
    expect(field.render().inputValue).toBe('19:30')
    field.unmount()
  })

  it('replaces the old hour with 730 as the person types it, with no separator added', () => {
    const field = mountTimeField('18:00')
    expect(type(field, '7').inputValue).toBe('7')
    expect(field.held.value).toBe('18:00')
    field.render().changeText('73')
    field.render().changeText('730')
    expect(field.render().inputValue).toBe('730')
    expect(field.held.value).toBe('07:30')
    field.render().finishTyping()
    expect(field.render().inputValue).toBe('07:30')
    field.unmount()
  })

  it('reads a bare hour in full when Continue settles the field that the person still types in', () => {
    const field = mountTimeField('18:00')
    type(field, '7')
    expect(settleTypedTimes()).toBe('changed')
    expect(field.held.value).toBe('07:00')
    field.render()
    expect(settleTypedTimes()).toBe('ready')
    field.unmount()
  })

  it('keeps an erased field empty while the person types, and clears the hour at once', () => {
    const field = mountTimeField('18:00')
    type(field, '')
    expect(field.onClear).toHaveBeenCalledTimes(1)
    expect(field.render().inputValue).toBe('')
    field.render().changeText('7')
    expect(field.render().inputValue).toBe('7')
    field.render().finishTyping()
    expect(field.held.value).toBe('07:00')
    field.unmount()
  })

  it('keeps the half of the day of the field on the 12-hour clock', () => {
    const field = mountTimeField('18:00', 'h12')
    expect(field.render().inputValue).toBe('6:00 pm')
    type(field, '730').finishTyping()
    expect(field.held.value).toBe('19:30')
    expect(field.render().inputValue).toBe('7:30 pm')
    field.unmount()
  })
})
