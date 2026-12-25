import { render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AccountClock } from '@/lib/account-clock'

const written = vi.fn<(cookie: string) => void>()

beforeEach(() => {
  written.mockReset()
  vi.spyOn(document, 'cookie', 'set').mockImplementation(written)
})
afterEach(() => vi.restoreAllMocks())

const savedZones = () => written.mock.calls.map(([cookie]) => /^orbit_time_zone=([^;]+)/.exec(cookie)?.[1]).filter(Boolean)

it('saves the time zone of the account for the next document, also after it changes', () => {
  const view = render(<AccountClock now={0} timeZone="America/Sao_Paulo">{null}</AccountClock>)
  view.rerender(<AccountClock now={0} timeZone="Asia/Tokyo">{null}</AccountClock>)

  expect(savedZones()).toEqual(['America%2FSao_Paulo', 'Asia%2FTokyo'])
})

it('keeps the saved time zone when a document has no account', () => {
  render(<AccountClock now={0} timeZone={null}>{null}</AccountClock>)

  expect(savedZones()).toEqual([])
})
