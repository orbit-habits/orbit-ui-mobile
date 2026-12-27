import { describe, expect, it } from 'vitest'
import {
  commitTimeFieldPickerDraft,
  initialTimeFieldPickerDraft,
  presentTimeFieldValue,
  readCompleteTypedTime,
  readTypedTime,
  reconcileTimeFieldInput,
  selectTimeFieldHour,
  selectTimeFieldMinute,
  selectTimeFieldPeriod,
  timeFieldExample,
  toTime24,
} from '../utils/time-field'

describe('API time conversion', () => {
  it.each([
    ['21:00', '21:00'],
    ['21:00:00', '21:00'],
    ['00:30:59', '00:30'],
    ['23:59:59', '23:59'],
    ['21:00:00.000', '21:00'],
    ['21:00:00.1230000', '21:00'],
    ['22:30:45.5', '22:30'],
    [null, ''],
    [undefined, ''],
    ['', ''],
    ['9:00', ''],
    ['24:00:00', ''],
    ['21:60:00', ''],
    ['21:00:60', ''],
    ['21:00:00.', ''],
    ['21:00:00.12345678', ''],
    ['21:00.123', ''],
    ['21:00 trailing', ''],
    [' 21:00', ''],
  ])('converts %s to the TimeField wire value %s', (value, expected) => {
    expect(toTime24(value)).toBe(expected)
  })

  it('presents and opens a seconds-bearing API time at its stored hour and minute', () => {
    const value = toTime24('21:00:00')
    expect(presentTimeFieldValue(value, 'h23')).toBe('21:00')
    expect(presentTimeFieldValue(value, 'h12')).toBe('9:00 pm')
    expect(initialTimeFieldPickerDraft(value, new Date(2026, 7, 28, 9, 15))).toEqual({ hour24: 21, minute: 0 })
  })
})

const READ_AS_MEANT = [
  ['730', '07:30'], ['7:30', '07:30'], ['800', '08:00'], ['19h30', '19:30'], ['0730', '07:30'], ['1930', '19:30'],
  ['19:30', '19:30'], ['7', '07:00'], ['7:30 am', '07:30'], ['7:30 pm', '19:30'], ['19h', '19:00'], ['130', '01:30'],
] as const
const REFUSED = ['25:00', '7:75', 'abc'] as const

describe('a typed hour', () => {
  it.each(READ_AS_MEANT.flatMap(([typed, time]) => (['h23', 'h12'] as const).map((cycle) => [typed, cycle, time] as const)))('reads "%s" on the %s clock as %s', (typed, cycle, time) => {
    expect(readTypedTime(typed, cycle, '06:00')).toBe(time)
  })

  it.each(REFUSED.flatMap((typed) => (['h23', 'h12'] as const).map((cycle) => [typed, cycle] as const)))('refuses "%s" on the %s clock', (typed, cycle) => {
    expect(readTypedTime(typed, cycle, '18:00')).toBeNull()
  })

  it('keeps the half of the day of the field on the 12-hour clock when no am or pm is typed, and reads an hour above 12 as a 24-hour time', () => {
    expect(readTypedTime('730', 'h12', '18:00')).toBe('19:30')
    expect(readTypedTime('7', 'h12', '18:00')).toBe('19:00')
    expect(readTypedTime('12', 'h12', '18:00')).toBe('12:00')
    expect(readTypedTime('12', 'h12', '06:00')).toBe('00:00')
    expect(readTypedTime('19:30', 'h12', '06:00')).toBe('19:30')
    expect(readTypedTime('7:30 am', 'h12', '18:00')).toBe('07:30')
    expect(readTypedTime('730', 'h23', '18:00')).toBe('07:30')
  })

  it('reads am and pm written in other common ways', () => {
    expect(readTypedTime('9pm', 'h12')).toBe('21:00')
    expect(readTypedTime('9 p.m.', 'h23')).toBe('21:00')
    expect(readTypedTime('12 am', 'h12')).toBe('00:00')
    expect(readTypedTime('13 pm', 'h12')).toBeNull()
  })

  it('saves only a complete hour while the person types, so 7 can still become 730', () => {
    expect(readCompleteTypedTime('7', 'h23')).toBeNull()
    expect(readCompleteTypedTime('73', 'h23')).toBeNull()
    expect(readCompleteTypedTime('730', 'h23')).toBe('07:30')
    expect(readCompleteTypedTime('193', 'h23')).toBeNull()
    expect(readCompleteTypedTime('1930', 'h23')).toBe('19:30')
    expect(readCompleteTypedTime('7:30 p', 'h12', '06:00')).toBeNull()
    expect(readCompleteTypedTime('7 pm', 'h12')).toBe('19:00')
  })

  it('shows the example of its error in the clock of the person', () => {
    expect(timeFieldExample('h23')).toBe('19:30')
    expect(timeFieldExample('h12')).toBe('7:30 pm')
  })

  it('presents both clock cycles while keeping a 24-hour wire value', () => {
    expect(presentTimeFieldValue('19:30', 'h23')).toBe('19:30')
    expect(presentTimeFieldValue('19:30', 'h12')).toBe('7:30 pm')
    expect(presentTimeFieldValue('00:05', 'h12')).toBe('12:05 am')
    expect(presentTimeFieldValue('', 'h12')).toBe('')
  })

  it.each([
    { draft: '08:00', previous: 'h12', next: 'h23', display: '08:00', parsed: '08:00' },
    { draft: '8:13 pm', previous: 'h12', next: 'h23', display: '20:13', parsed: '20:13' },
    { draft: '00:00', previous: 'h23', next: 'h12', display: '12:00 am', parsed: '00:00' },
    { draft: '8:13 pm', previous: 'h23', next: 'h12', display: '8:13 pm', parsed: '20:13' },
    { draft: '08:', previous: 'h12', next: 'h23', display: '08:', parsed: null },
    { draft: '25:00', previous: 'h12', next: 'h23', display: '25:00', parsed: null },
    { draft: '', previous: 'h12', next: 'h23', display: '', parsed: null },
  ] as const)('reconciles "$draft" from $previous to $next without guessing an invalid time', ({ draft, previous, next, display, parsed }) => {
    expect(reconcileTimeFieldInput(draft, previous, next)).toEqual({ draft: display, parsed })
  })

  it('keeps the picker draft in 24-hour time across hour, minute, and period choices', () => {
    const initial = initialTimeFieldPickerDraft('19:30', new Date(0))
    expect(initial).toEqual({ hour24: 19, minute: 30 })
    const hour = selectTimeFieldHour(initial, 8, 'h12')
    expect(hour.hour24).toBe(20)
    const minute = selectTimeFieldMinute(hour, 45)
    const morning = selectTimeFieldPeriod(minute, 'AM')
    expect(commitTimeFieldPickerDraft(morning)).toBe('08:45')
    expect(selectTimeFieldHour(initial, 9, 'h23').hour24).toBe(9)
  })
})
