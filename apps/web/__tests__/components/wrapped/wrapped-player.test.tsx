import { referralCopyCases } from '@orbit/shared/__tests__/referral-copy-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { createMockProfile, createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { buildWrappedSlides, formatClosedWrappedMonth } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { useAppToastStore } from '@/stores/app-toast-store'

const translationMock = vi.hoisted<{ labels: Record<string, string>; locale: string }>(() => ({ labels: {}, locale: '' }))
const rewardState = vi.hoisted(() => ({ stats: { rewardType: 'pro_days', proDaysPerReferral: 7, discountPercent: 23 } as { rewardType?: string; proDaysPerReferral?: number; discountPercent?: number } | null, isError: false }))
vi.mock('@/hooks/use-referral', () => ({ useReferral: () => rewardState }))

const profileState = vi.hoisted<{ available: boolean; isError: boolean; refetch: ReturnType<typeof vi.fn> }>(() => ({ available: true, isError: false, refetch: vi.fn() }))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: profileState.available ? createMockProfile({ weekStartDay: 1 }) : undefined,
    isError: profileState.isError,
    refetch: profileState.refetch,
  }),
}))

vi.mock('next-intl', async (importActual) => {
  const actual = await importActual<typeof import('next-intl')>()
  return { ...actual, useLocale: () => translationMock.locale || 'en', useTranslations: () => (key: string, params?: Record<string, string | number>) => translationMock.locale ? (() => { const translate = actual.createTranslator({ locale: translationMock.locale, messages: translationMock.locale === 'en' ? en : ptBR }); return translate(key as Parameters<typeof translate>[0], params) })() : params ? `${key}:${JSON.stringify(params)}` : translationMock.labels[key] ?? key }
})

vi.mock('@/components/share/share-card-qr', () => ({
  ShareCardQr: () => null,
}))

const shareCardMock = vi.hoisted(() => ({
  isSharing: false,
  hasError: false,
  canShareFiles: true,
  share: vi.fn(),
  download: vi.fn(),
  resetFeedback: vi.fn(),
}))

vi.mock('@/hooks/use-share-card', () => ({
  useShareCard: () => ({
    captureRef: { current: null },
    ...shareCardMock,
  }),
}))

import { hasOpenOverlay } from '@/lib/overlay-stack'
import { WrappedPlayer } from '@/app/(app)/wrapped/_components/wrapped-player'

function renderPlayer(onClose = vi.fn(), notice?: ReactNode, recap = createMockRecap()) {
  const slides = buildWrappedSlides(recap)
  const view = render(
    <WrappedPlayer
      slides={slides}
      recap={recap}
      period="week"
      onClose={onClose}
      notice={notice}
    />,
  )
  return { onClose, slides, unmount: view.unmount }
}

function advanceToLastSlide() {
  const lastIndex = buildWrappedSlides(createMockRecap()).length - 1
  for (let step = 0; step < lastIndex; step += 1) {
    fireEvent.click(screen.getByTestId('wrapped-next-zone'))
  }
}

describe('WrappedPlayer', () => {
  beforeEach(() => {
    profileState.available = true
    profileState.isError = false
    profileState.refetch.mockReset()
    translationMock.labels = {}; translationMock.locale = ''; rewardState.stats = { rewardType: 'pro_days', proDaysPerReferral: 7, discountPercent: 23 }; rewardState.isError = false
    shareCardMock.isSharing = false
    shareCardMock.hasError = false
    shareCardMock.canShareFiles = true
    shareCardMock.share.mockReset()
    shareCardMock.download.mockReset()
    useAppToastStore.setState({ currentToast: null, queue: [] })
  })

  it('keeps paging by the tap zones while the weekday profile is pending', () => {
    profileState.available = false
    renderPlayer()
    for (let index = 0; index < 3; index += 1) fireEvent.click(screen.getByTestId('wrapped-next-zone'))
    expect(screen.getByTestId('wrapped-slide-consistency')).toBeInTheDocument()
    expect(screen.getByTestId('wrapped-next-zone')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'wrapped.next' })).toBeEnabled()
    fireEvent.click(screen.getByTestId('wrapped-next-zone'))
    expect(screen.getByTestId('wrapped-slide-streak')).toBeInTheDocument()
  })

  it('leaves the retry of the rhythm page free of the tap zones, with visible ways to the pages beside it', () => {
    profileState.available = false
    profileState.isError = true
    renderPlayer()
    for (let index = 0; index < 3; index += 1) fireEvent.click(screen.getByTestId('wrapped-next-zone'))
    expect(screen.queryByTestId('wrapped-next-zone')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'wrapped.retry' }))
    expect(profileState.refetch).toHaveBeenCalledOnce()
    const header = () => within(document.querySelector<HTMLElement>('header.k-top')!)
    expect(header().getByRole('button', { name: 'wrapped.previous' })).toBeInTheDocument()
    fireEvent.click(header().getByRole('button', { name: 'wrapped.next' }))
    expect(screen.getByTestId('wrapped-slide-streak')).toBeInTheDocument()
  })

  it('moves the keyboard to Close when the page button in focus goes away on the last page', () => {
    const { slides } = renderPlayer()
    for (let step = 0; step < slides.length - 2; step += 1) fireEvent.click(screen.getByRole('button', { name: 'wrapped.next' }))
    const next = screen.getByRole('button', { name: 'wrapped.next' })
    next.focus()
    fireEvent.click(next)
    expect(within(document.querySelector<HTMLElement>('header.k-top')!).getByRole('button', { name: 'wrapped.close' })).toHaveFocus()
  })

  it.each([['en', en], ['pt-BR', ptBR]] as const)('moves one slide for next and previous, and the progress label follows in %s', (locale, messages) => {
    translationMock.locale = locale
    renderPlayer()
    const progress = (current: number) => messages.wrapped.progressLabel.replace('{current}', String(current)).replace('{total}', '8')
    expect(screen.getByRole('progressbar', { name: progress(1) })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: messages.wrapped.next }))
    expect(screen.getByRole('progressbar', { name: progress(2) })).toBeInTheDocument()
    expect(screen.getByTestId('wrapped-slide-completions')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: messages.wrapped.previous }))
    expect(screen.getByRole('progressbar', { name: progress(1) })).toBeInTheDocument()
  })

  it('blocks first-run prompts while the player is open', () => {
    const { unmount } = renderPlayer()
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
    unmount()
    expect(useUIStore.getState().openOverlayIds).toHaveLength(0)
  })

  it('keeps the shortcuts of the shell off while it plays, and gives them back after', () => {
    const { unmount } = renderPlayer()
    expect(hasOpenOverlay()).toBe(true)
    unmount()
    expect(hasOpenOverlay()).toBe(false)
  })

  it('opens on the intro slide and gives the header one progress step per slide', () => {
    const { slides } = renderPlayer()
    const progress = screen.getByRole('progressbar', { name: `wrapped.progressLabel:{"current":1,"total":${slides.length}}` })
    expect(screen.getByTestId('wrapped-slide-intro')).toBeInTheDocument()
    expect(progress).toHaveAttribute('aria-valuenow', '1')
    expect(progress).toHaveAttribute('aria-valuemax', '8')
    expect(progress.querySelectorAll('i')).toHaveLength(slides.length)
    expect(progress.querySelectorAll('.k-on')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'wrapped.close' })).toBeInTheDocument()
  })

  it('shows the closed month on the dialog and keeps the close control in the header', () => {
    const recap = createMockRecap()
    const slides = buildWrappedSlides(recap)
    const view = render(<WrappedPlayer slides={slides} recap={recap} period="month" onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'wrapped.title' })).toHaveAttribute('data-windows-label', 'wrapped.player.window.month')
    expect(screen.getByRole('button', { name: 'wrapped.close' })).toBeInTheDocument()
    view.unmount()
    render(<WrappedPlayer slides={slides} recap={recap} period="month" closedMonth={{ year: 2026, month: 8 }} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'wrapped.title' })).toHaveAttribute('data-windows-label', formatClosedWrappedMonth({ year: 2026, month: 8 }, 'en'))
  })

  it('pages forward and back through the labelled controls', () => {
    renderPlayer()
    fireEvent.click(screen.getByRole('button', { name: 'wrapped.next' }))
    expect(screen.getByTestId('wrapped-slide-completions')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'wrapped.previous' }))
    expect(screen.getByTestId('wrapped-slide-intro')).toBeInTheDocument()
  })

  it.each([
    ['en', en, 'Back', 'Continue'],
    ['pt-BR', ptBR, 'Voltar', 'Continuar'],
  ] as const)('uses the drawn accessible control labels in %s', (_locale, messages, back, forward) => {
    translationMock.labels = {
      'wrapped.previous': messages.wrapped.previous,
      'wrapped.next': messages.wrapped.next,
    }
    renderPlayer()
    expect(screen.getByRole('button', { name: back })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: forward }))
    expect(screen.getByTestId('wrapped-slide-completions')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: back }))
    expect(screen.getByTestId('wrapped-slide-intro')).toBeInTheDocument()
  })

  it('pages through the transparent tap zones', () => {
    renderPlayer()
    const previousZone = screen.getByTestId('wrapped-previous-zone')
    expect(previousZone).toBeDisabled()
    expect(previousZone).toHaveAttribute('tabindex', '-1')
    expect(previousZone.closest('[aria-hidden="true"]')).not.toBeNull()
    const nextZone = screen.getByTestId('wrapped-next-zone')
    expect(nextZone).toHaveAttribute('tabindex', '-1')
    expect(nextZone.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getAllByRole('button').every((button) => button.textContent || button.getAttribute('aria-label'))).toBe(true)
    fireEvent.click(screen.getByTestId('wrapped-next-zone'))
    expect(screen.getByTestId('wrapped-slide-completions')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('wrapped-previous-zone'))
    expect(screen.getByTestId('wrapped-slide-intro')).toBeInTheDocument()
  })

  const ways = () => within(document.querySelector<HTMLElement>('[data-scene="ways"]')!).getAllByRole('button')

  it('goes back from the last page with the control of the header', () => {
    renderPlayer()
    advanceToLastSlide()
    const header = () => within(document.querySelector<HTMLElement>('header.k-top')!)
    fireEvent.click(header().getByRole('button', { name: 'wrapped.previous' }))
    expect(header().queryByRole('button', { name: 'wrapped.previous' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'wrapped.next' })).toBeInTheDocument()
  })

  it('ends on Share, Download and Close as the ways, with no next control, and keeps the close X of the header', () => {
    renderPlayer()
    advanceToLastSlide()
    expect(ways().map((button) => button.textContent)).toEqual(['shareCard.share', 'shareCard.download', 'wrapped.close'])
    expect(ways().map((button) => button.dataset.variant)).toEqual(['primary', 'ghost', 'ghost'])
    expect(screen.queryByRole('button', { name: 'wrapped.next' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'wrapped.close' })).toHaveLength(2)
    expect(within(document.querySelector<HTMLElement>('header.k-top')!).getByRole('button', { name: 'wrapped.close' })).toBeInTheDocument()
    expect(screen.queryByTestId('wrapped-next-zone')).not.toBeInTheDocument()
  })

  it('closes the player from the Close way of the last slide', () => {
    const { onClose } = renderPlayer()
    advanceToLastSlide()
    fireEvent.click(ways()[2]!)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows both final actions as busy while the card renders', () => {
    shareCardMock.isSharing = true
    renderPlayer()
    advanceToLastSlide()
    for (const button of ways().slice(0, 2)) expect(button).toHaveAttribute('aria-busy', 'true')
  })

  it('makes download the primary action when file sharing is unsupported', () => {
    shareCardMock.canShareFiles = false
    renderPlayer()
    advanceToLastSlide()
    expect(ways().map((button) => button.textContent)).toEqual(['shareCard.download', 'wrapped.close'])
    expect(screen.getByRole('button', { name: 'shareCard.download' })).toHaveAttribute('data-variant', 'primary')
  })

  it('hands the composed image to the platform share sheet and downloads it', () => {
    renderPlayer()
    advanceToLastSlide()
    fireEvent.click(screen.getByRole('button', { name: 'shareCard.share' }))
    expect(shareCardMock.share).toHaveBeenCalledWith({
      shareTitle: 'shareCard.shareTitle',
      shareText: 'referral.share.proDays:{"proDays":7}',
      url: 'https://app.useorbit.org/r/ABC123?recap=week',
    })
    fireEvent.click(screen.getByRole('button', { name: 'shareCard.download' }))
    expect(shareCardMock.download).toHaveBeenCalledOnce()
  })

  it('responds to ArrowRight / ArrowLeft and closes on Escape', () => {
    const { onClose } = renderPlayer()

    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByTestId('wrapped-slide-completions')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(screen.getByTestId('wrapped-slide-intro')).toBeInTheDocument()

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps a queued action inside the active player', async () => {
    const reload = vi.fn()
    renderPlayer(vi.fn(), <AppToastHost />)
    act(() => { useAppToastStore.getState().showQueued('App updated', 'Reload', reload) })

    await waitForLazyContent()
    await screen.findByText('App updated')
    const dialog = screen.getByRole('dialog', { name: 'wrapped.title' })
    expect(within(dialog).getByText('App updated')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('omits the standout slide when there are no top habits', () => {
    const recap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({ topHabits: [] }),
    })
    const slides = buildWrappedSlides(recap)
    render(
      <WrappedPlayer slides={slides} recap={recap} period="month" onClose={vi.fn()} />,
    )

    expect(screen.queryByTestId('wrapped-slide-topHabit')).not.toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '7')
  })
  it.each(['en', 'pt-BR'])('sends the approved invitation with the original recap link in %s', (locale) => {
    translationMock.locale = locale
    renderPlayer()
    advanceToLastSlide()
    fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? en.shareCard.share : ptBR.shareCard.share }))
    expect(shareCardMock.share).toHaveBeenCalledWith(expect.objectContaining({ shareText: expect.stringContaining(locale === 'en' ? 'I can earn 7 days of Pro.' : 'Eu posso ganhar 7 dias de Pro.'), url: createMockRecap().shareDeepLink }))
  })

  it.each(referralCopyCases)('shares exact $locale $stats.rewardType copy using the matching amount', ({ locale, stats, invitation }) => {
    translationMock.locale = locale
    rewardState.stats = stats
    const recap = createMockRecap({ shareDeepLink: 'https://app.useorbit.org/r/RECAP?recap=month&year=2025&month=4' })
    renderPlayer(vi.fn(), undefined, recap)
    advanceToLastSlide()
    expect(document.body.textContent).not.toContain(invitation)
    fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? en.shareCard.share : ptBR.shareCard.share }))
    expect(shareCardMock.share).toHaveBeenLastCalledWith({ shareTitle: (locale === 'en' ? en : ptBR).shareCard.shareTitle, shareText: invitation, url: recap.shareDeepLink })
  })

  it.each([null, { rewardType: 'future_reward', proDaysPerReferral: 11, discountPercent: 23 }, { rewardType: 'pro_days', discountPercent: 23 }, { discountPercent: 23 }])('keeps a valid recap share usable with neutral optional reward data %s', (stats) => {
    translationMock.locale = 'en'
    rewardState.stats = stats
    renderPlayer()
    advanceToLastSlide()
    fireEvent.click(screen.getByRole('button', { name: en.shareCard.share }))
    expect(shareCardMock.share).toHaveBeenLastCalledWith({ shareTitle: en.shareCard.shareTitle, shareText: 'Join me on Orbit.', url: createMockRecap().shareDeepLink })
    expect(screen.getByRole('button', { name: en.shareCard.download })).toBeEnabled()
  })

  it('uses the neutral invitation after an optional reward request fails', () => {
    translationMock.locale = 'en'
    rewardState.isError = true
    renderPlayer()
    advanceToLastSlide()
    fireEvent.click(screen.getByRole('button', { name: en.shareCard.share }))
    expect(shareCardMock.share).toHaveBeenLastCalledWith(expect.objectContaining({ shareText: 'Join me on Orbit.' }))
  })

})
