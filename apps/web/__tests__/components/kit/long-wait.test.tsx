import { act, cleanup, render, screen } from '@testing-library/react'
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PageSkeleton } from '@/components/kit/page-skeleton'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers() })

it.each([['pt-BR', ptBR], ['en', en]] as const)('says in %s that a page still waits after ten seconds, and not for an answer of eight', (locale, messages) => {
  render(<AppRouterContext.Provider value={{} as AppRouterInstance}><NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><PageSkeleton shape="list" label={messages.common.loading} top={null} /></NextIntlClientProvider></AppRouterContext.Provider>)
  act(() => { vi.advanceTimersByTime(8_000) })
  expect(screen.queryByText(messages.common.longWait)).toBeNull()
  act(() => { vi.advanceTimersByTime(2_000) })
  expect(screen.getByRole('status')).toHaveTextContent(messages.common.longWait)
})
