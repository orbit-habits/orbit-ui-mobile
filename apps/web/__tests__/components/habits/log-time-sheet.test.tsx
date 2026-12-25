import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { LogTimeSheet } from '@/components/habits/log-time-sheet'

beforeEach(() => {
  vi.stubEnv('TZ', 'America/Sao_Paulo')
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-28T15:20:00Z') })
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({}, { status: 404 })))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it.each([[null, '15:20'], ['Asia/Tokyo', '00:20']] as const)('gives the hour of the account for Now with the time zone %s, on a device in another one', async (timeZone, time) => {
  const onSave = vi.fn(() => Promise.resolve())
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    <LogTimeSheet open reminderTime="08:00" timeZone={timeZone} onSave={onSave} onClose={vi.fn()} />
  </NextIntlClientProvider></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('radio', { name: en.calendar.timeGrid.now }))
  fireEvent.click(screen.getByRole('button', { name: en.common.save }))
  await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith(time))
})
