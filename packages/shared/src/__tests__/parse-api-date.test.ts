import { parse } from 'date-fns'
import { describe, expect, it } from 'vitest'
import { parseAPIDate } from '../utils/dates'

const valid = [
  ['a plain date', '2025-06-15', [2025, 5, 15]],
  ['the first day of the year', '2025-01-01', [2025, 0, 1]],
  ['the last day of the year', '2025-12-31', [2025, 11, 31]],
  ['a leap day', '2024-02-29', [2024, 1, 29]],
  ['a leap day of a 400 year', '2000-02-29', [2000, 1, 29]],
  ['a one digit month and day', '2025-3-4', [2025, 2, 4]],
  ['trailing whitespace', '2025-06-15 ', [2025, 5, 15]],
  ['a short year', '999-01-02', [999, 0, 2]],
] as const

const invalid = [
  ['an empty string', ''],
  ['text', 'not-a-date'],
  ['a month above 12', '2025-13-01'],
  ['a month of zero', '2025-00-10'],
  ['a day of zero', '2025-05-00'],
  ['a day above the month length', '2025-04-31'],
  ['a leap day of a common year', '2023-02-29'],
  ['a leap day of a 100 year', '1900-02-29'],
  ['leading whitespace', ' 2025-06-15'],
  ['a time suffix', '2025-06-15T10:00:00'],
  ['a slash separator', '2025/06/15'],
  ['a five digit year', '12025-06-15'],
  ['a year of zero', '0000-01-01'],
] as const

describe('parseAPIDate', () => {
  it.each(valid)('reads %s as local midnight', (_name, input, [year, month, day]) => {
    const result = parseAPIDate(input)
    expect(result.getFullYear()).toBe(year)
    expect(result.getMonth()).toBe(month)
    expect(result.getDate()).toBe(day)
    expect(result.getHours()).toBe(0)
    expect(result.getMinutes()).toBe(0)
    expect(result.getSeconds()).toBe(0)
    expect(result.getMilliseconds()).toBe(0)
  })

  it.each(valid)('matches the date-fns parse engine for %s', (_name, input) => {
    expect(parseAPIDate(input).getTime()).toBe(parse(input, 'yyyy-MM-dd', new Date()).getTime())
  })

  it.each(invalid)('throws a descriptive error for %s', (_name, input) => {
    expect(() => parseAPIDate(input)).toThrow(TypeError)
    expect(() => parseAPIDate(input)).toThrow(/parseAPIDate: invalid YYYY-MM-DD date string/)
  })

  it.each(invalid)('agrees with the date-fns parse engine that %s is not valid', (_name, input) => {
    const reference = parse(input, 'yyyy-MM-dd', new Date())
    if (Number.isNaN(reference.getTime())) expect(() => parseAPIDate(input)).toThrow()
  })
})
