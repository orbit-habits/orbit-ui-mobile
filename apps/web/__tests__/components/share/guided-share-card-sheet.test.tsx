import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { motionDurations, motionPresets } from '@orbit/shared/theme'
import type { RecapSharePeriod } from '@orbit/shared/utils'

const mocks = vi.hoisted(() => ({
  share: vi.fn(), download: vi.fn(), resetFeedback: vi.fn(), refetch: vi.fn(),
  isLoading: false, isError: false, isEmpty: false, isSharing: false, hasError: false,
  canShareFiles: true, savedFileName: null as string | null,
}))
vi.mock('@/hooks/use-referral', () => ({ useReferral: () => ({ stats: null, isError: false }) }))
vi.mock('@/hooks/use-wrapped', () => ({ useWrapped: (period: RecapSharePeriod) => ({
  recap: createMockRecap({ period, metrics: createMockRetrospectiveMetrics({ activeDays: mocks.isEmpty ? 0 : 5, totalCompletions: mocks.isEmpty ? 0 : 40, completionRate: mocks.isEmpty ? 0 : 73.5 }) }),
  isLoading: mocks.isLoading, isError: mocks.isError, refetch: mocks.refetch,
}) }))
vi.mock('@/hooks/use-share-card', () => ({ useShareCard: () => ({ captureRef: { current: null }, ...mocks }) }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
import { ShareCardSheet } from '@/components/share/share-card-sheet'

const LOCALES = [{ locale: 'pt-BR', messages: ptBR }, { locale: 'en', messages: en }] as const
const PERIODS = ['week', 'month', 'year'] as const

function stubReducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('prefers-reduced-motion'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
}

function renderSheet(locale: (typeof LOCALES)[number] = LOCALES[0]) {
  const view = render(
    <NextIntlClientProvider locale={locale.locale} messages={locale.messages}>
      <ShareCardSheet onClose={vi.fn()} />
    </NextIntlClientProvider>,
  )
  return { ...view, copy: locale.messages.shareCard }
}

const options = (question: string) => within(screen.getByRole('radiogroup', { name: question })).getAllByRole('radio')
const mascots = (container: HTMLElement) => [...container.querySelectorAll('svg[data-asset="orbit-mascot"][data-orbit-face="rig"]')]

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(mocks, { isLoading: false, isError: false, isEmpty: false, isSharing: false, hasError: false, canShareFiles: true, savedFileName: null })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, this.hasAttribute('data-segmented-control') ? 400 : 0, 20)
  })
})
afterEach(() => { vi.restoreAllMocks() })

describe('the guided share card sheet on web', () => {
  it.each(LOCALES)('uses the period question as the heading and offers exactly three periods that change the preview in $locale', (locale) => {
    const { copy } = renderSheet(locale)

    expect(screen.getByRole('dialog', { name: copy.periodQuestion })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: copy.periodQuestion })).toBeInTheDocument()
    expect(options(copy.periodQuestion).map((option) => option.textContent)).toEqual(PERIODS.map((period) => copy.periods[period]))
    expect(options(copy.periodQuestion)[0]).toHaveAttribute('aria-checked', 'true')

    for (const [index, period] of PERIODS.entries()) {
      fireEvent.click(options(copy.periodQuestion)[index]!)
      expect(options(copy.periodQuestion)[index]).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByTestId('share-card')).toHaveTextContent(copy.periods[period])
    }
    expect(mocks.resetFeedback).toHaveBeenCalledTimes(PERIODS.length - 1)
  })

  it('keeps preview, share and download, and the saved feedback', () => {
    mocks.savedFileName = 'orbit-recap.png'
    const { copy } = renderSheet()

    expect(screen.getByTestId('share-card')).toHaveTextContent('74%')
    fireEvent.click(screen.getByRole('button', { name: copy.share }))
    expect(mocks.share).toHaveBeenCalledWith(expect.objectContaining({ shareTitle: copy.shareTitle, url: createMockRecap().shareDeepLink }))
    fireEvent.click(screen.getByRole('button', { name: copy.download }))
    expect(mocks.download).toHaveBeenCalledOnce()
    expect(screen.getByRole('status')).toHaveTextContent(copy.saved.replace('{file}', 'orbit-recap.png'))
  })

  it('shows no error text after a share that the person cancels', () => {
    const { copy } = renderSheet()

    fireEvent.click(screen.getByRole('button', { name: copy.share }))
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(screen.queryByText(copy.shareError)).not.toBeInTheDocument()
  })

  it('shows the current failure message after a share that fails', () => {
    mocks.hasError = true
    const { copy } = renderSheet()

    expect(screen.getByRole('alert')).toHaveTextContent(copy.shareError)
  })

  it.each(LOCALES)('keeps the title and shows the empty sentence with Orbit in Parado in $locale', (locale) => {
    mocks.isEmpty = true
    const { container, copy } = renderSheet(locale)

    expect(screen.getByRole('radiogroup', { name: copy.periodQuestion })).toBeInTheDocument()
    expect(screen.getByText(copy.empty)).toBeInTheDocument()
    expect(screen.queryByTestId('share-card')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: copy.download })).not.toBeInTheDocument()
  })

  it('shows the load error as an alert, and retry reads the recap again', () => {
    mocks.isError = true
    const { copy } = renderSheet()

    expect(screen.getByRole('alert')).toHaveTextContent(copy.error)
    fireEvent.click(screen.getByRole('button', { name: ptBR.common.retry }))
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })

  it('keeps the focus on the chosen period when the card gives its place to the empty page, and Escape still closes', () => {
    const onClose = vi.fn()
    const sheet = () => <NextIntlClientProvider locale="en" messages={en}><ShareCardSheet onClose={onClose} /></NextIntlClientProvider>
    const view = render(sheet())
    const week = screen.getByRole('radio', { name: en.shareCard.periods.week })
    week.focus()
    fireEvent.keyDown(week, { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: en.shareCard.periods.month })).toHaveFocus()
    mocks.isEmpty = true
    view.rerender(sheet())
    expect(screen.getByText(en.shareCard.empty)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: en.shareCard.periods.month })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps the loading skeleton and stops the period options during a capture', () => {
    mocks.isLoading = true
    const loading = renderSheet()
    expect(screen.getByRole('progressbar', { name: loading.copy.loading })).toBeInTheDocument()
    loading.unmount()

    Object.assign(mocks, { isLoading: false, isSharing: true })
    const { copy } = renderSheet()
    for (const option of options(copy.periodQuestion)) expect(option).toBeDisabled()
  })

  it.each(['row', 'button'] as const)('opens the guided sheet from the share entry %s', async (variant) => {
    const copy = ptBR.shareCard
    render(<NextIntlClientProvider locale="pt-BR" messages={ptBR}><ShareCardEntryButton variant={variant} /></NextIntlClientProvider>)

    expect(screen.queryByRole('group', { name: copy.periodQuestion })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: copy.entry }))
    await waitForLazyContent()
    expect(options(copy.periodQuestion)).toHaveLength(3)
    expect(screen.getByTestId('share-card')).toBeInTheDocument()
  })
})
