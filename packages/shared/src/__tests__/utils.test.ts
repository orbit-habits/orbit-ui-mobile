import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  parseAPIDate,
  formatAPIDate,
  formatAPIDateInTimeZone,
  getAccountDay,
  getAccountDateTime,
  millisecondsUntilNextDay,
  nowDate,
  resolveHabitDetailRouteDate,
} from '../utils/dates'
import { getTimezoneList } from '../utils/timezones'
import en from '../i18n/en.json'
import pt from '../i18n/pt-BR.json'
import { isValidEmail } from '../utils/email'
import {
  buildClientTimeZoneHeaders,
  CLIENT_TIME_ZONE_HEADER,
  getClientTimeZone,
} from '../utils/client-context'
import {
  createApiClientError,
  extractBackendError,
  getErrorMessage,
  getFriendlyErrorKey,
  getFriendlyErrorMessage,
  translateErrorKey,
} from '../utils/error-utils'


describe('parseAPIDate', () => {
  it('returns a Date object for a valid YYYY-MM-DD string', () => {
    const result = parseAPIDate('2025-06-15')
    expect(result).toBeInstanceOf(Date)
    expect(Number.isNaN(result.getTime())).toBe(false)
  })

  it('preserves the local date (month and day match the input)', () => {
    const result = parseAPIDate('2025-01-31')
    expect(result.getFullYear()).toBe(2025)
    expect(result.getMonth()).toBe(0)
    expect(result.getDate()).toBe(31)
  })

  it('parses as local time, not UTC', () => {
    const result = parseAPIDate('2025-03-01')
    expect(result.getDate()).toBe(1)
    expect(result.getMonth()).toBe(2)
  })

  it('handles year boundaries correctly', () => {
    const result = parseAPIDate('2025-12-31')
    expect(result.getFullYear()).toBe(2025)
    expect(result.getMonth()).toBe(11)
    expect(result.getDate()).toBe(31)
  })

  it('throws a descriptive error naming the bad value for a malformed string', () => {
    expect(() => parseAPIDate('not-a-date')).toThrow('not-a-date')
  })

  it('throws for an empty string', () => {
    expect(() => parseAPIDate('')).toThrow(/parseAPIDate/)
  })
})


describe('formatAPIDate', () => {
  it('formats a Date to YYYY-MM-DD string', () => {
    const date = new Date(2025, 5, 15)
    expect(formatAPIDate(date)).toBe('2025-06-15')
  })

  it('pads single-digit months and days with zeros', () => {
    const date = new Date(2025, 0, 5)
    expect(formatAPIDate(date)).toBe('2025-01-05')
  })

  it('roundtrip with parseAPIDate preserves the original string', () => {
    const original = '2025-12-25'
    const parsed = parseAPIDate(original)
    const formatted = formatAPIDate(parsed)
    expect(formatted).toBe(original)
  })

  it('handles first day of year', () => {
    const date = new Date(2025, 0, 1)
    expect(formatAPIDate(date)).toBe('2025-01-01')
  })
})

describe('formatAPIDateInTimeZone', () => {
  it('formats the account date when it differs from the browser-local date', () => {
    const instant = new Date('2026-09-12T01:30:00.000Z')

    expect(formatAPIDateInTimeZone(instant, 'Pacific/Kiritimati')).toBe('2026-09-12')
    expect(formatAPIDateInTimeZone(instant, 'America/Sao_Paulo')).toBe('2026-09-11')
  })

  it('uses UTC for a nullable or invalid account timezone', () => {
    const instant = new Date('2026-09-12T01:30:00.000Z')

    expect(formatAPIDateInTimeZone(instant, null)).toBe('2026-09-12')
    expect(formatAPIDateInTimeZone(instant, 'Invalid/Zone')).toBe('2026-09-12')
  })
})

describe('getAccountDay', () => {
  it('runs on the America/Sao_Paulo device calendar that vitest.config.ts sets', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/Sao_Paulo')
    expect(new Date('2026-06-16T02:59:00Z').getDate()).toBe(15)
  })

  it.each([
    { timeZone: undefined, expected: '2026-06-15' },
    { timeZone: null, expected: '2026-06-16' },
    { timeZone: 'America/Sao_Paulo', expected: '2026-06-15' },
    { timeZone: 'Pacific/Kiritimati', expected: '2026-06-16' },
  ])('resolves $timeZone to $expected on a different device calendar', ({ timeZone, expected }) => {
    expect(getAccountDay(new Date('2026-06-16T02:59:00Z'), timeZone)).toBe(expected)
  })
})

describe('millisecondsUntilNextDay', () => {
  it('finds the exact account midnight across a device timezone mismatch', () => {
    expect(millisecondsUntilNextDay(new Date('2026-08-30T09:59:59.000Z'), 'Pacific/Kiritimati')).toBe(1_000)
    expect(millisecondsUntilNextDay(new Date('2026-09-11T23:59:59.000Z'), null)).toBe(1_000)
  })

  it('accounts for a daylight saving transition', () => {
    expect(millisecondsUntilNextDay(new Date('2026-11-01T04:00:00.000Z'), 'America/New_York')).toBe(25 * 60 * 60 * 1_000)
  })
})

describe('getAccountDateTime', () => {
  it('derives the account day and minute from one instant', () => {
    const instant = new Date('2026-09-11T10:30:00.000Z')

    expect(getAccountDateTime(instant, 'Pacific/Kiritimati')).toEqual({
      date: '2026-09-12',
      minutes: 30,
    })
    expect(getAccountDateTime(instant, 'America/Sao_Paulo')).toEqual({
      date: '2026-09-11',
      minutes: 450,
    })
  })
})

describe('resolveHabitDetailRouteDate', () => {
  it('preserves one valid API date', () => {
    expect(resolveHabitDetailRouteDate('2026-08-29')).toBe('2026-08-29')
  })

  it.each([
    'bad',
    '2026-02-30',
    ['2026-08-28', '2026-08-29'],
    [],
  ])('leaves malformed or repeated route input to the account-day fallback %#', (value) => {
    expect(resolveHabitDetailRouteDate(value)).toBeNull()
  })
})


describe('nowDate', () => {
  it('returns a Date instance carrying the current instant', () => {
    const before = Date.now()
    const result = nowDate()
    const after = Date.now()
    expect(result).toBeInstanceOf(Date)
    expect(result.getTime()).toBeGreaterThanOrEqual(before)
    expect(result.getTime()).toBeLessThanOrEqual(after)
  })
})


describe('getTimezoneList', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns a non-empty array', () => {
    const list = getTimezoneList()
    expect(Array.isArray(list)).toBe(true)
    expect(list.length).toBeGreaterThan(0)
  })

  it.each([
    'America/New_York',
    'Europe/London',
    'Asia/Tokyo',
    'America/Sao_Paulo',
  ])('includes %s', (timeZone) => {
    const list = getTimezoneList()
    expect(list).toContain(timeZone)
  })

  it('returns strings in every entry', () => {
    const list = getTimezoneList()
    for (const tz of list) {
      expect(typeof tz).toBe('string')
    }
  })

  it('includes the UTC value accepted by the profile API exactly once', () => {
    vi.stubGlobal('Intl', {
      supportedValuesOf: () => ['Etc/UTC', 'UTC', 'Europe/London'],
    })

    const list = getTimezoneList()
    expect(list).toContain('UTC')
    expect(list.filter((timeZone) => ['UTC', 'Etc/UTC'].includes(timeZone))).toEqual(['UTC'])
  })

  it('falls back to the bundled IANA list when Intl.supportedValuesOf is unavailable', () => {
    vi.stubGlobal('Intl', {})

    const list = getTimezoneList()
    expect(list.length).toBeGreaterThan(0)
    expect(list).toContain('UTC')
    expect(list).toContain('America/Sao_Paulo')
    expect(list).toContain('Europe/London')
  })
})


describe('getClientTimeZone', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the detected IANA timezone when available', () => {
    vi.stubGlobal('Intl', {
      DateTimeFormat: () => ({
        resolvedOptions: () => ({ timeZone: 'America/Sao_Paulo' }),
      }),
    })

    expect(getClientTimeZone()).toBe('America/Sao_Paulo')
  })

  it('returns null when timezone detection fails', () => {
    vi.stubGlobal('Intl', {
      DateTimeFormat: () => ({
        resolvedOptions: () => {
          throw new Error('unsupported')
        },
      }),
    })

    expect(getClientTimeZone()).toBeNull()
  })
})

describe('buildClientTimeZoneHeaders', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the timezone header when detection succeeds', () => {
    vi.stubGlobal('Intl', {
      DateTimeFormat: () => ({
        resolvedOptions: () => ({ timeZone: 'America/Sao_Paulo' }),
      }),
    })

    expect(buildClientTimeZoneHeaders()).toEqual({
      [CLIENT_TIME_ZONE_HEADER]: 'America/Sao_Paulo',
    })
  })

  it('reads the zone one time for the requests of one minute, and again after it', () => {
    vi.useFakeTimers()
    const DateTimeFormat = vi.fn(() => ({ resolvedOptions: () => ({ timeZone: 'America/Sao_Paulo' }) }))
    vi.stubGlobal('Intl', { DateTimeFormat })
    for (let request = 0; request < 20; request++) buildClientTimeZoneHeaders()
    expect(DateTimeFormat).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60_000)
    buildClientTimeZoneHeaders()
    expect(DateTimeFormat).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it('returns an empty object when timezone detection is unavailable', () => {
    vi.stubGlobal('Intl', {
      DateTimeFormat: () => ({
        resolvedOptions: () => ({ timeZone: '' }),
      }),
    })

    expect(buildClientTimeZoneHeaders()).toEqual({})
  })
})


describe('isValidEmail', () => {
  it('accepts a simple valid email', () => {
    expect(isValidEmail('hello@example.com')).toBe(true)
  })

  it('accepts a valid email after trimming whitespace', () => {
    expect(isValidEmail('  hello@example.com  ')).toBe(true)
  })

  it('rejects empty and whitespace-only values', () => {
    expect(isValidEmail('')).toBe(false)
    expect(isValidEmail('   ')).toBe(false)
  })

  it('rejects values without exactly one at-sign', () => {
    expect(isValidEmail('hello.example.com')).toBe(false)
    expect(isValidEmail('a@b@c.com')).toBe(false)
  })

  it('rejects empty local or domain parts', () => {
    expect(isValidEmail('@example.com')).toBe(false)
    expect(isValidEmail('hello@')).toBe(false)
  })

  it('rejects malformed domains', () => {
    expect(isValidEmail('hello@example')).toBe(false)
    expect(isValidEmail('hello@.example.com')).toBe(false)
    expect(isValidEmail('hello@example.com.')).toBe(false)
    expect(isValidEmail('hello@example..com')).toBe(false)
  })

  it('rejects emails with spaces in the middle', () => {
    expect(isValidEmail('hello world@example.com')).toBe(false)
  })

  it('rejects consecutive dots in local part', () => {
    expect(isValidEmail('he..llo@example.com')).toBe(false)
  })

  it('accepts valid subdomains', () => {
    expect(isValidEmail('user@mail.example.com')).toBe(true)
  })

  it('accepts plus addressing', () => {
    expect(isValidEmail('user+tag@example.com')).toBe(true)
  })
})


describe('getErrorMessage', () => {
  it('returns data.error when present', () => {
    const err = { data: { error: 'Invalid credentials' } }
    expect(getErrorMessage(err, 'Something went wrong')).toBe('Invalid credentials')
  })

  it('returns data.message when present', () => {
    const err = { data: { message: 'not the right field' } }
    expect(getErrorMessage(err, 'Fallback message')).toBe('not the right field')
  })

  it('returns fallback when data.error is empty string', () => {
    const err = { data: { error: '' } }
    expect(getErrorMessage(err, 'Fallback')).toBe('Fallback')
  })

  it('returns fallback when error is null', () => {
    expect(getErrorMessage(null, 'Fallback')).toBe('Fallback')
  })

  it('returns fallback when error is undefined', () => {
    expect(getErrorMessage(undefined, 'Fallback')).toBe('Fallback')
  })

  it('returns the Error message when given an Error instance', () => {
    expect(getErrorMessage(new Error('Network failed'), 'Fallback')).toBe('Network failed')
  })

  it('returns fallback when error is a plain string', () => {
    expect(getErrorMessage('some error', 'Fallback')).toBe('Fallback')
  })

  it('returns fallback when error is a number', () => {
    expect(getErrorMessage(42, 'Fallback')).toBe('Fallback')
  })
})


describe('extractBackendError', () => {
  it('returns string from nested data.data.error', () => {
    const err = { data: { data: { error: 'Email already exists' } } }
    expect(extractBackendError(err)).toBe('Email already exists')
  })

  it('returns string from direct data.error when nested is absent', () => {
    const err = { data: { error: 'Not found' } }
    expect(extractBackendError(err)).toBe('Not found')
  })

  it('prefers nested data.data.error over direct data.error', () => {
    const err = { data: { error: 'outer', data: { error: 'inner' } } }
    expect(extractBackendError(err)).toBe('inner')
  })

  it('returns first validation error from errors object', () => {
    const err = {
      data: {
        errors: {
          Title: ['Title is required', 'Title is too short'],
        },
      },
    }
    expect(extractBackendError(err)).toBe('Title is required')
  })

  it('returns first validation error from nested data.data.errors', () => {
    const err = {
      data: {
        data: {
          errors: {
            Email: ['Invalid email format'],
          },
        },
      },
    }
    expect(extractBackendError(err)).toBe('Invalid email format')
  })

  it('returns undefined when error has no data property', () => {
    expect(extractBackendError({})).toBeUndefined()
  })

  it('returns undefined when data.error is not a string (number)', () => {
    const err = { data: { error: 42 } }
    expect(extractBackendError(err)).toBeUndefined()
  })

  it('returns undefined when data.error is not a string (object)', () => {
    const err = { data: { error: { code: 'ERR' } } }
    expect(extractBackendError(err)).toBeUndefined()
  })

  it('returns undefined for null input', () => {
    expect(extractBackendError(null)).toBeUndefined()
  })

  it('returns undefined for primitive input', () => {
    expect(extractBackendError('error string')).toBeUndefined()
    expect(extractBackendError(42)).toBeUndefined()
  })
})


describe('translateErrorKey', () => {
  const translate = (key: string) => `translated:${key}`

  it('returns translated text when a key exists', () => {
    expect(translateErrorKey(translate, 'habits.form.titleRequired')).toBe(
      'translated:habits.form.titleRequired',
    )
  })

  it('returns null when the key is missing', () => {
    expect(translateErrorKey(translate, null)).toBeNull()
    expect(translateErrorKey(translate, undefined)).toBeNull()
  })
})


describe('getFriendlyErrorKey', () => {
  it('routes an account switch refusal to reload guidance in both locales', () => {
    const err = createApiClientError(409, {
      error: 'The signed in account changed before this request ran',
      errorCode: 'ACCOUNT_CHANGED',
    }, 'fallback')
    expect(getFriendlyErrorKey(err, 'auth.genericError')).toBe('errors.api.accountChanged')
    expect(getFriendlyErrorMessage(err, (key) => key === 'errors.api.accountChanged' ? en.errors.api.accountChanged : '', 'auth.genericError'))
      .toBe('Your account changed. Reload to continue.')
    expect(getFriendlyErrorMessage(err, (key) => key === 'errors.api.accountChanged' ? pt.errors.api.accountChanged : '', 'auth.genericError'))
      .toBe('Sua conta mudou. Recarregue para continuar.')
  })

  it('maps tag color validation errors', () => {
    const err = createApiClientError(
      400,
      { error: 'Color must be a valid hex color (e.g. #FF5733)' },
      'fallback',
    )
    expect(getFriendlyErrorKey(err, 'errors.generic', 'tag')).toBe(
      'habits.form.tagColorInvalid',
    )
  })

  it('shows the shared Pro message for an unspecified pay gate', () => {
    const err = createApiClientError(
      400,
      { errorCode: 'PAY_GATE', error: 'Upgrade required' },
      'fallback',
    )
    expect(getFriendlyErrorKey(err, 'goals.errors.create', 'goal')).toBe(
      'errors.api.payGate',
    )
  })

  it('maps 404 errors to not found', () => {
    const err = createApiClientError(
      404,
      { error: 'Habit not found' },
      'fallback',
    )
    expect(getFriendlyErrorKey(err, 'errors.generic', 'habit')).toBe(
      'toast.errors.notFound',
    )
  })

  it('maps 429 errors to too many requests', () => {
    const err = createApiClientError(
      429,
      { error: 'Please wait before trying again' },
      'fallback',
    )
    expect(getFriendlyErrorKey(err, 'errors.generic')).toBe(
      'toast.errors.tooManyRequests',
    )
  })

  it('maps 500 errors to server fallback', () => {
    const err = createApiClientError(
      500,
      { error: 'Internal server error' },
      'fallback',
    )
    expect(getFriendlyErrorKey(err, 'errors.generic')).toBe(
      'toast.errors.server',
    )
  })
})

describe('getFriendlyErrorMessage', () => {
  const translate = (key: string) => `translated:${key}`

  it('translates the resolved friendly key', () => {
    const err = createApiClientError(
      400,
      { error: 'Color must be a valid hex color (e.g. #FF5733)' },
      'fallback',
    )
    expect(getFriendlyErrorMessage(err, translate, 'errors.generic', 'tag')).toBe(
      'translated:habits.form.tagColorInvalid',
    )
  })
})
