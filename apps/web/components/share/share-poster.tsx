'use client'

import type { CSSProperties, Ref } from 'react'
import { useTranslations } from 'next-intl'
import type { Recap } from '@orbit/shared/types/gamification'
import { buildShareCardWeekday, buildSharePoster, recapPeriodLabelKey } from '@orbit/shared/utils'
import { ShareCardQr, type ShareCardQrHandle } from './share-card-qr'

export const POSTER_WIDTH = 360
/** The code of the poster is drawn at this size. A white pad of 12 gives it more than 4 modules of quiet zone. */
export const POSTER_QR_SIZE = 72
const QR_PAD = 12

interface SharePosterProps {
  recap: Recap
  link: string
  ref?: Ref<HTMLDivElement>
  qrRef?: Ref<ShareCardQrHandle>
  onQrError?: () => void
  bare?: boolean
}

const display: CSSProperties = { fontFamily: 'var(--font-display)', fontWeight: 600 }

/** The sheet that a person sends: the days in a row as the large number, the rate and the completions at the foot, and a code that opens the site of Orbit. */
export function SharePoster({ recap, link, ref, qrRef, onQrError, bare = false }: Readonly<SharePosterProps>) {
  const t = useTranslations()
  const { metrics } = recap
  const poster = buildSharePoster(metrics)
  const streak = poster.kind === 'streak'
  const figure = poster.figure
  const weekday = buildShareCardWeekday(metrics.weeklyConsistency)
  const facts = [
    t(recapPeriodLabelKey(recap.period)),
    poster.activeDays === null ? null : `${t('shareCard.stats.activeDays')} ${poster.activeDays}`,
    `${t('shareCard.stats.bestStreak')} ${poster.bestStreak}`,
  ].filter(Boolean)
  return (
    <div
      ref={bare ? undefined : ref}
      data-testid={bare ? 'share-card-preview' : 'share-card'}
      data-poster={streak ? 'streak' : 'active-days'}
      style={{ width: '100%', maxWidth: POSTER_WIDTH, minHeight: 400, flex: '0 0 auto', display: 'flex', flexDirection: 'column', padding: '24px 24px 16px', background: 'var(--primary)', color: '#fff', fontFamily: 'var(--font-sans)' }}
    >
      <strong data-testid="share-card-figure" style={{ ...display, display: 'block', fontSize: String(figure).length > 3 ? 100 : 124, lineHeight: 0.84, letterSpacing: '-0.07em', fontVariantNumeric: 'tabular-nums' }}>{figure}</strong>
      <h3 data-testid="share-card-unit" style={{ ...display, flex: 1, marginTop: 12, fontSize: 22, lineHeight: 1.1, letterSpacing: '-0.03em' }}>
        {streak ? t('shareCard.daysInARow', { count: figure }) : t('shareCard.stats.activeDays')}
      </h3>
      <p data-testid="share-card-facts" style={{ margin: '0 0 4px', fontSize: 12, lineHeight: 1.4, color: 'rgba(255,255,255,.86)' }}>{facts.join(' · ')}</p>
      <p data-testid="share-card-weekday" style={{ margin: '0 0 16px', fontSize: 12, lineHeight: 1.4, color: 'rgba(255,255,255,.86)' }}>
        {t('shareCard.weeklyBarLabel', { day: t(weekday.labelKey), percent: weekday.percentage })}
      </p>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, fontSize: 12 }}>
        <span><b data-testid="share-card-figure" style={{ ...display, display: 'block', fontSize: 18, lineHeight: 1.2 }}>{poster.completionRate}</b>{t('shareCard.stats.completionRate')}</span>
        <span><b data-testid="share-card-figure" style={{ ...display, display: 'block', fontSize: 18, lineHeight: 1.2 }}>{poster.completions}</b>{t('shareCard.stats.completions')}</span>
        <div data-testid="share-card-qr-tile" style={{ marginLeft: 'auto', padding: QR_PAD, background: '#ffffff', lineHeight: 0, borderRadius: 8 }}>
          <ShareCardQr ref={qrRef} onError={onQrError} value={link} size={POSTER_QR_SIZE} />
        </div>
      </div>
    </div>
  )
}
