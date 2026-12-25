'use client'



import { useEffect, useId, useRef, useEffectEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, X } from '@/components/ui/icons'
import { IconButton } from '@/components/ui/icon-button'
import { useLocale, useTranslations } from 'next-intl'
import type { Recap } from '@orbit/shared/types/gamification'
import { wrappedWaitsForProfile } from '@orbit/shared/utils/wrapped-moment'
import { formatClosedWrappedMonth, type ClosedRecapMonth, type RecapSharePeriod } from '@orbit/shared/utils'
import { useWrappedStory, type WrappedSlide as WrappedSlideModel } from '@/hooks/use-wrapped'
import { useProfile } from '@/hooks/use-profile'
import { useShareCard } from '@/hooks/use-share-card'
import { useReferralInvitation } from '@/hooks/use-referral-invitation'
import { PillButton } from '@/components/ui/pill-button'
import { useOverlayEscape } from '@/hooks/use-overlay-escape'
import { useUIStore } from '@/stores/ui-store'
import { WrappedSlide } from './wrapped-slide'

interface WrappedPlayerProps {
  slides: WrappedSlideModel[]
  recap: Recap
  period: RecapSharePeriod
  closedMonth?: ClosedRecapMonth
  onClose: () => void
  notice?: ReactNode
}

type PageDirection = 'back' | 'forward'

export function WrappedPlayer({
  slides,
  recap,
  period,
  closedMonth,
  onClose,
  notice,
}: Readonly<WrappedPlayerProps>) {
  const t = useTranslations()
  const invitation = useReferralInvitation()
  const locale = useLocale()
  const windowLabel = closedMonth && period === 'month'
    ? formatClosedWrappedMonth(closedMonth, locale)
    : t(`wrapped.player.window.${period}`)
  const { index, isFirst, isLast, next, prev } = useWrappedStory(slides.length)
  const { captureRef, isSharing, hasError, savedFileName, canShareFiles, share, download, resetFeedback } = useShareCard()
  const current = slides[index]
  const { profile, isError: profileFailed } = useProfile()
  const showsRetry = profileFailed && wrappedWaitsForProfile(current, period, Boolean(profile))
  const closeRef = useRef<HTMLButtonElement>(null)
  const playerRef = useRef<HTMLDivElement>(null)
  const overlayId = useId()
  const registerOpenOverlay = useUIStore((state) => state.registerOpenOverlay)
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)

  useEffect(() => {
    registerOpenOverlay(overlayId)
    return () => unregisterOpenOverlay(overlayId)
  }, [overlayId, registerOpenOverlay, unregisterOpenOverlay])

  // WHY: each page draws its own header, and the last page has no page buttons, so the control in focus can go away with its page: https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html
  useEffect(() => {
    if (document.activeElement === document.body) closeRef.current?.focus()
  }, [index])

  function dismiss() {
    resetFeedback()
    onClose()
  }

  useOverlayEscape({ open: true, onDismiss: dismiss, initialFocusRef: closeRef, panelRef: playerRef })

  function page(direction: PageDirection) {
    resetFeedback()
    if (direction === 'forward') next()
    else prev()
  }

  const onNavigationKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'ArrowRight') page('forward')
    else if (event.key === 'ArrowLeft') page('back')
  })

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      onNavigationKey(event)
    }
    globalThis.addEventListener('keydown', handleKey)
    return () => globalThis.removeEventListener('keydown', handleKey)
  }, [])

  if (!current) return null

  function handleShare() {
    void share({
      shareTitle: t('shareCard.shareTitle'),
      shareText: invitation,
      url: recap.shareDeepLink,
    })
  }

  const header = (
    <header className="k-top k-story">
      <div className="k-steps" role="progressbar" aria-label={t('wrapped.progressLabel', { current: index + 1, total: slides.length })} aria-valuemin={1} aria-valuemax={slides.length} aria-valuenow={index + 1}>
        {slides.map((item, at) => <i key={item.id} className={at <= index ? 'k-on' : undefined} />)}
      </div>
      {(isLast || showsRetry) && !isFirst ? <IconButton label={t('wrapped.previous')} onClick={() => page('back')}><ArrowLeft size={20} strokeWidth={2} aria-hidden="true" /></IconButton> : null}
      {showsRetry && !isLast ? <IconButton label={t('wrapped.next')} onClick={() => page('forward')}><ArrowRight size={20} strokeWidth={2} aria-hidden="true" /></IconButton> : null}
      <IconButton ref={closeRef} label={t('wrapped.close')} onClick={dismiss}><X size={20} strokeWidth={2} aria-hidden="true" /></IconButton>
    </header>
  )
  const closing = isLast ? (
    <>
      <ShareActions canShareFiles={canShareFiles} isSharing={isSharing} shareLabel={t('shareCard.share')} downloadLabel={t('shareCard.download')} onShare={handleShare} onDownload={() => void download()} closeLabel={t('wrapped.close')} onClose={dismiss} />
    </>
  ) : undefined
  return (
    <div ref={playerRef} role="dialog" aria-modal="true" aria-label={t('wrapped.title')} data-windows-label={windowLabel} data-paper={index % 2 === 1 ? 'moment' : 'page'} className="fixed inset-0 z-modal flex flex-col pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]">
      <WrappedSlide key={current.id} slide={current} index={index} recap={recap} period={period} captureRef={captureRef} shareError={hasError} savedFileName={savedFileName} top={header} ways={closing} windowLabel={windowLabel} />
      {!isLast && !showsRetry ? <TapZones isFirst={isFirst} onPage={page} /> : null}
      {isLast || showsRetry ? null : <div className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:right-4 focus-within:bottom-4 focus-within:z-20 focus-within:flex focus-within:gap-2">
        <IconButton label={t('wrapped.previous')} disabled={isFirst} onClick={() => page('back')}><ArrowLeft size={20} aria-hidden="true" /></IconButton>
        <IconButton label={t('wrapped.next')} onClick={() => page('forward')}><ArrowRight size={20} aria-hidden="true" /></IconButton>
      </div>}
      {notice ? <div className="relative z-7">{notice}</div> : null}
    </div>
  )
}

interface ShareActionsProps {
  canShareFiles: boolean
  isSharing: boolean
  shareLabel: string
  downloadLabel: string
  onShare: () => void
  onDownload: () => void
  closeLabel: string
  onClose: () => void
}

function ShareActions(props: Readonly<ShareActionsProps>) {
  const downloadButton = (
    <PillButton
      variant={props.canShareFiles ? 'ghost' : 'primary'}
      loading={props.isSharing}
      disabled={props.isSharing}
      onClick={props.onDownload}
    >
      {props.downloadLabel}
    </PillButton>
  )

  const closeButton = <PillButton variant="ghost" onClick={props.onClose}>{props.closeLabel}</PillButton>
  if (!props.canShareFiles) return <>{downloadButton}{closeButton}</>

  const shareButton = (
    <PillButton loading={props.isSharing} disabled={props.isSharing} onClick={props.onShare}>
      {props.shareLabel}
    </PillButton>
  )

  return <>{shareButton}{downloadButton}{closeButton}</>
}

function TapZones({ isFirst, onPage }: Readonly<{ isFirst: boolean; onPage: (direction: PageDirection) => void }>) {
  return (
    <div aria-hidden="true" className="absolute inset-x-0 bottom-0 top-[calc(var(--safe-top)+48px)] z-6 flex lg:top-[calc(var(--safe-top)+96px)]">
      <button
        type="button"
        tabIndex={-1}
        data-testid="wrapped-previous-zone"
        onClick={() => onPage('back')}
        disabled={isFirst}
        className="h-full"
        style={{ flex: 1, cursor: isFirst ? 'default' : 'pointer', background: 'transparent', border: 0 }}
      />
      <button
        type="button"
        tabIndex={-1}
        data-testid="wrapped-next-zone"
        onClick={() => onPage('forward')}
        className="h-full"
        style={{ flex: 2, cursor: 'pointer', background: 'transparent', border: 0 }}
      />
    </div>
  )
}
