import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { CalendarLoadError } from '@/components/calendar/calendar-load-error'

const view = vi.hoisted(() => ({ locale: 'en' as 'en' | 'pt-BR', online: true }))
vi.mock('next-intl', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = { en: (await import('@orbit/shared/i18n/en.json')).default, 'pt-BR': (await import('@orbit/shared/i18n/pt-BR.json')).default }
  return { useTranslations: () => createTranslator({ locale: view.locale, messages: messages[view.locale] }) }
})
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: view.online }) }))

const catalogs = { en, 'pt-BR': ptBR } as const
const strip = (text: string) => text.replace('|', ' ')

beforeEach(() => { view.locale = 'en'; view.online = true })
afterEach(cleanup)

describe.each(['en', 'pt-BR'] as const)('web calendar load error in %s', (locale) => {
  const messages = catalogs[locale]
  beforeEach(() => { view.locale = locale })

  it('shows one title, one line and the retry as the only way on', () => {
    const retry = vi.fn()
    render(<CalendarLoadError onRetry={retry} error="month unavailable" />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(messages.nav.calendar)
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(strip(messages.calendar.failTitle))
    expect(screen.getByText(messages.calendar.loadError)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: messages.calendar.retry }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('says that the connection is missing when the browser is offline', () => {
    view.online = false
    render(<CalendarLoadError onRetry={vi.fn()} />)
    expect(screen.getByText(messages.offline.description)).toBeInTheDocument()
    expect(screen.queryByText(messages.calendar.loadError)).toBeNull()
  })
})
