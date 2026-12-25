import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { referralCopyCases } from '@orbit/shared/__tests__/referral-copy-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'

const rewardState = vi.hoisted(() => ({ locale: '', stats: null as { rewardType?: string; proDaysPerReferral?: number; discountPercent?: number } | null, isError: false }))
vi.mock('@/hooks/use-referral', () => ({ useReferral: () => rewardState }))
const mocks = vi.hoisted(() => ({
  wrapped: vi.fn(), share: vi.fn(), download: vi.fn(), resetFeedback: vi.fn(), refetch: vi.fn(),
  isLoading: false, isError: false, isEmpty: false, isSharing: false, hasError: false,
  canShareFiles: true, savedFileName: null as string | null,
}))
vi.mock('next-intl', async (importActual) => {
  const actual = await importActual<typeof import('next-intl')>()
  return { ...actual, useTranslations: () => (key: string, values?: Record<string, string | number>) => rewardState.locale ? (() => { const translate = actual.createTranslator({ locale: rewardState.locale, messages: rewardState.locale === 'en' ? en : ptBR }); return translate(key as Parameters<typeof translate>[0], values) })() : values?.file ? `${key}:${values.file}` : key }
})
vi.mock('@/hooks/use-wrapped', () => ({ useWrapped: (period: string, options: unknown) => {
  mocks.wrapped(period, options)
  return { recap: createMockRecap({ metrics: createMockRetrospectiveMetrics({ activeDays: mocks.isEmpty ? 0 : 5, totalCompletions: mocks.isEmpty ? 0 : 40, completionRate: mocks.isEmpty ? 0 : 73.5 }) }), ...mocks }
} }))
vi.mock('@/hooks/use-share-card', () => ({ useShareCard: () => ({ captureRef: { current: null }, ...mocks }) }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'

async function openSheet() {
  fireEvent.click(screen.getByRole('button', { name: 'shareCard.entry' }))
  await waitForLazyContent()
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, this.hasAttribute('data-segmented-control') ? 400 : 0, 20)
  })
})
afterEach(() => { vi.restoreAllMocks() })

describe('Share progress sheet', () => {
  beforeEach(() => {
    vi.clearAllMocks(); rewardState.locale = ''; rewardState.stats = null; rewardState.isError = false
    Object.assign(mocks, { isLoading: false, isError: false, isEmpty: false, isSharing: false, hasError: false, canShareFiles: true, savedFileName: null })
  })

  it('fetches only after opening and restores the figures in the capture target', async () => {
    render(<ShareCardEntryButton />)
    expect(mocks.wrapped).not.toHaveBeenCalled()
    await openSheet()
    expect(screen.getByRole('dialog', { name: 'shareCard.periodQuestion' })).toBeInTheDocument()
    expect(screen.getByTestId('share-card')).toHaveTextContent('shareCard.stats.activeDays')
    expect(screen.getByTestId('share-card')).toHaveTextContent('74%')
    expect(mocks.wrapped).toHaveBeenLastCalledWith('week', { enabled: true })
    expect(screen.getByRole('radiogroup', { name: 'shareCard.periodQuestion' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'shareCard.periods.month' }))
    expect(mocks.wrapped).toHaveBeenLastCalledWith('month', { enabled: true })
    expect(mocks.resetFeedback).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shares the current recap and downloads its image', async () => {
    render(<ShareCardEntryButton />)
    await openSheet()
    fireEvent.click(screen.getByRole('button', { name: 'shareCard.share' }))
    expect(mocks.share).toHaveBeenCalledWith({ shareTitle: 'shareCard.shareTitle', shareText: 'referral.share.neutral', url: createMockRecap().shareDeepLink })
    fireEvent.click(screen.getByRole('button', { name: 'shareCard.download' }))
    expect(mocks.download).toHaveBeenCalledOnce()
  })

  it('withholds export while the card loads', async () => {
    mocks.isLoading = true
    render(<ShareCardEntryButton />)
    await openSheet()
    expect(screen.queryByTestId('share-card')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'shareCard.download' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'shareCard.share' })).toBeDisabled()
    expect(screen.getByRole('progressbar', { name: 'shareCard.loading' })).toBeInTheDocument()
  })

  it.each([['isError', 'shareCard.error'], ['isEmpty', 'shareCard.empty']] as const)('has the periods and no way to export during %s', async (state, sentence) => {
    mocks[state] = true
    render(<ShareCardEntryButton />)
    await openSheet()
    expect(screen.queryByTestId('share-card')).not.toBeInTheDocument()
    expect(screen.getByText(sentence)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'shareCard.periods.month' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'shareCard.download' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'shareCard.share' })).not.toBeInTheDocument()
    if (state === 'isEmpty') return
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })

  it('disables both exports and period changes while capturing', async () => {
    mocks.isSharing = true
    render(<ShareCardEntryButton />)
    await openSheet()
    for (const label of ['shareCard.download', 'shareCard.share']) {
      const button = screen.getByRole('button', { name: label })
      expect(button).toBeDisabled()
      fireEvent.click(button)
    }
    expect(mocks.share).not.toHaveBeenCalled()
    expect(mocks.download).not.toHaveBeenCalled()
    expect(screen.getByRole('radio', { name: 'shareCard.periods.month' })).toBeDisabled()
  })

  it('keeps download available without native file sharing', async () => {
    mocks.canShareFiles = false
    render(<ShareCardEntryButton />)
    await openSheet()
    expect(screen.queryByRole('button', { name: 'shareCard.share' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'shareCard.download' })).toBeEnabled()
  })

  it('announces export errors and saved files persistently', async () => {
    const view = render(<ShareCardEntryButton />)
    await openSheet()
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    mocks.hasError = true
    view.rerender(<ShareCardEntryButton />)
    expect(screen.getByRole('alert')).toHaveTextContent('shareCard.shareError')
    mocks.hasError = false
    mocks.savedFileName = 'orbit-recap.png'
    view.rerender(<ShareCardEntryButton />)
    expect(screen.getByRole('status')).toHaveTextContent('shareCard.saved:orbit-recap.png')
  })
  it.each(referralCopyCases)('sends the exact approved $locale invitation for $stats.rewardType', async ({ locale, stats, invitation }) => {
    rewardState.locale = locale
    rewardState.stats = stats
    render(<ShareCardEntryButton />)
    fireEvent.click(screen.getByRole('button', { name: (locale === 'en' ? en : ptBR).shareCard.entry }))
    await waitForLazyContent()
    expect(document.body.textContent).not.toContain(invitation)
    fireEvent.click(screen.getByRole('button', { name: (locale === 'en' ? en : ptBR).shareCard.share }))
    expect(mocks.share).toHaveBeenLastCalledWith({ shareTitle: (locale === 'en' ? en : ptBR).shareCard.shareTitle, shareText: invitation, url: createMockRecap().shareDeepLink })
  })

  it.each([false, true])('shares a neutral invitation while optional reward data is unavailable, error %s', async (isError) => {
    rewardState.locale = 'en'
    rewardState.isError = isError
    render(<ShareCardEntryButton />)
    fireEvent.click(screen.getByRole('button', { name: en.shareCard.entry }))
    await waitForLazyContent()
    fireEvent.click(screen.getByRole('button', { name: en.shareCard.share }))
    expect(mocks.share).toHaveBeenLastCalledWith({ shareTitle: en.shareCard.shareTitle, shareText: 'Join me on Orbit.', url: createMockRecap().shareDeepLink })
    expect(screen.getByRole('button', { name: en.shareCard.download })).toBeEnabled()
  })

})
