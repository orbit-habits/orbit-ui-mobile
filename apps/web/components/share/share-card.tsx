'use client'

import { SPACING } from '@orbit/shared/theme'
import type { Ref } from 'react'
import { useTranslations } from 'next-intl'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import type { ShareCardQrHandle } from './share-card-qr'
import { SharePoster } from './share-poster'
import type { Recap } from '@orbit/shared/types/gamification'
import {
  buildShareCardStats,
  buildShareCardWeekday,
  recapPeriodLabelKey,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
} from '@orbit/shared/utils'

interface ShareCardProps {
  recap: Recap
  variant?: 'progress' | 'wrapped'
  ref?: Ref<HTMLDivElement>
  bare?: boolean
  link?: string
  qrRef?: Ref<ShareCardQrHandle>
  onQrError?: () => void
}

/** The progress poster, or the 9 by 16 composed Wrapped image. Html-to-image captures both. */
export function ShareCard({ recap, ref, variant = 'wrapped', bare = false, link = '', qrRef, onQrError }: Readonly<ShareCardProps>) {
  if (variant === 'progress') return <SharePoster recap={recap} link={link} ref={ref} qrRef={qrRef} onQrError={onQrError} bare={bare} />
  return <WrappedShareCard recap={recap} ref={ref} bare={bare} />
}

function WrappedShareCard({ recap, ref, bare = false }: Readonly<Pick<ShareCardProps, 'recap' | 'ref' | 'bare'>>) {
  const t = useTranslations()
  const stats = buildShareCardStats(recap.metrics, recap.goalCompletions)
  const weekday = buildShareCardWeekday(recap.metrics.weeklyConsistency)

  return (
    <div
      ref={bare ? undefined : ref}
      data-testid={bare ? 'share-card-preview' : 'share-card'}
      style={{
        width: SHARE_CARD_WIDTH,
        maxWidth: SHARE_CARD_WIDTH,
        height: SHARE_CARD_HEIGHT,
        minHeight: SHARE_CARD_HEIGHT,
        flex: '0 0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
        overflow: 'hidden',
        padding: SPACING.s32,
        borderRadius: 20,
        background: 'var(--primary)',
        color: '#fff',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <div className="flex items-center" style={{ gap: 8 }}>
        {bare ? null : <OrbitMascot size={24} />}
        <span
          translate="no"
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 20,
            fontWeight: 600,
            letterSpacing: '-0.02em',
          }}
        >
          Orbit
        </span>
        <span style={{ flex: 1 }} />
        <span
          style={{
            color: 'rgba(255,255,255,.78)',
            fontSize: 13,
          }}
        >
          {t(recapPeriodLabelKey(recap.period))}
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          flex: 1,
          minHeight: 0,
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 24,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span
            data-testid="share-card-figure"
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: stats[0]!.value.length > 3 ? 104 : 132,
              lineHeight: 0.92,
              color: '#fff',
              fontWeight: 600,
              letterSpacing: '-0.04em',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {stats[0]!.value}
          </span>
          <span style={{ color: 'rgba(255,255,255,.86)', fontSize: 20 }}>{t(stats[0]!.labelKey)}</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {stats.slice(1).map((stat) => (
            <div key={stat.labelKey} className="flex flex-wrap items-baseline" style={{ gap: 8 }}>
              <span
                data-testid="share-card-figure"
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 34,
                  lineHeight: 1,
                  fontWeight: 600,
                  letterSpacing: '-0.02em',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {stat.value}
              </span>
              <span style={{ color: 'rgba(255,255,255,.86)', fontSize: 16 }}>{t(stat.labelKey)}</span>
            </div>
          ))}
        </div>
      </div>

      <p
        data-testid="share-card-weekday"
        style={{ color: 'rgba(255,255,255,.78)', fontSize: 16, lineHeight: 1.5, textWrap: 'pretty' }}
      >
        {t('shareCard.weeklyBarLabel', {
          day: t(weekday.labelKey),
          percent: weekday.percentage,
        })}
      </p>
    </div>
  )
}
