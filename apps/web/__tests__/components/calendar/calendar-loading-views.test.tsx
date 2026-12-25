import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it, onTestFinished, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { CalendarLoadingBody } from '@/components/calendar-loading'
import { createQueryClient } from '@/lib/query-client'

it.each([['month', 'month'], ['week', 'week'], ['range', 'range'], ['agenda', 'hours']] as const)('draws the %s view with its own shape while it loads', (view, shape) => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
  onTestFinished(() => { vi.unstubAllGlobals() })
  const { container } = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><QueryClientProvider client={createQueryClient()}><CalendarLoadingBody label="Loading" view={view} /></QueryClientProvider></NextIntlClientProvider>)
  expect(screen.getAllByRole('progressbar', { name: 'Loading', hidden: true })).toHaveLength(1)
  expect(container.querySelector('[data-page-skeleton]')).toHaveAttribute('data-page-skeleton', shape)
  const strings = [...container.querySelectorAll('.k-string')].map((string) => string.childElementCount)
  expect(strings).toEqual(view === 'week' ? [0, 2, 2, 2, 2, 2, 2, 2] : [])
})
