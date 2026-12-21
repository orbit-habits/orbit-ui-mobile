import { describe, expect, it } from 'vitest'
import { scrubAuthNavigation, scrubSpanEvent } from '../utils/auth-navigation-privacy'

describe('scrubAuthNavigation', () => {
  it('removes sign-in queries and stream tickets from each place of an event', () => {
    const link = 'https://app.example.test/auth-callback?code=private-code'
    const event = scrubAuthNavigation({
      transaction: '/login?code=private-code',
      request: { url: link, query_string: 'code=private-code', headers: { Referer: link } },
      breadcrumbs: [
        { message: `Opening ${link}` },
        { data: { to: '/api/events?ticket=private-ticket&cursor=next', status_code: 200 } },
      ],
    })

    expect(event).toEqual({
      transaction: '/login',
      request: { url: 'https://app.example.test/auth-callback', headers: { Referer: 'https://app.example.test/auth-callback' } },
      breadcrumbs: [
        { message: 'Opening https://app.example.test/auth-callback' },
        { data: { to: '/api/events?ticket=[Filtered]&cursor=next', status_code: 200 } },
      ],
    })
  })

  it.each([{}, { request: {} }, { breadcrumbs: [{}] }])('adds nothing to an event with no link: %o', (event) => {
    const before = structuredClone(event)

    expect(scrubAuthNavigation(event)).toEqual(before)
  })
})

describe('scrubSpanEvent', () => {
  it.each([
    ['https://app.example.test/login?email=person%40example.test&code=135790', 'https://app.example.test/login'],
    ['https://app.example.test/auth-callback/notion?code=private-code&state=private-state', 'https://app.example.test/auth-callback/notion'],
    ['https://app.example.test/auth-callback#access_token=private-token', 'https://app.example.test/auth-callback'],
    ['https://app.example.test/habits/new?title=Read%20ten%20pages', 'https://app.example.test/habits/new'],
    ['https://app.example.test/progress', 'https://app.example.test/progress'],
  ])('keeps only the path of %s', (address, path) => {
    expect(scrubSpanEvent({
      transaction: 'ui.tap.response',
      request: { url: address, query_string: 'code=private-code', headers: { Referer: address, 'User-Agent': 'Chrome' } },
      breadcrumbs: [{ message: 'button[aria-label="Log Habit: Read ten pages"]' }],
    })).toEqual({ transaction: 'ui.tap.response', request: { url: path, headers: { Referer: path, 'User-Agent': 'Chrome' } } })
  })

  it('accepts the span of a phone, which has no address', () => {
    expect(scrubSpanEvent({ transaction: 'ui.tap.response', request: { url: '', headers: {} } })).toEqual({ transaction: 'ui.tap.response', request: { url: '', headers: {} } })
    expect(scrubSpanEvent({ transaction: 'ui.tap.response' })).toEqual({ transaction: 'ui.tap.response' })
  })
})
