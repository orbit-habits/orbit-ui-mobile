'use client'

import { SPACING } from '@orbit/shared/theme'


import type { CSSProperties, Ref } from 'react'
import { useTranslations } from 'next-intl'
import { achievementEmoji } from '@orbit/shared/utils'
import { ShareCardQr, type ShareCardQrHandle } from '@/components/share/share-card-qr'
import { OrbitMascot } from '@/components/ui/orbit-mascot'

const rarityBadgeStyle: CSSProperties = {
  display: 'inline-block',
  marginTop: SPACING.s8,
  padding: "var(--orbit-space-4) var(--orbit-space-8)",
  borderRadius: 8,
  fontSize: 12,
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  color: 'var(--fg-1)',
  background: 'var(--bg-field)',
}

/** The logical width of the card and of its image. A preview scales the card and never changes this width. */
export const MILESTONE_SHARE_CARD_WIDTH = 360

export type MilestoneShareVariant =
  | { kind: 'streak'; streak: number }
  | { kind: 'achievement'; achievementId: string; iconKey: string; rarity: string }

interface MilestoneShareCardProps {
  variant: MilestoneShareVariant
  referralUrl: string
  ref?: Ref<HTMLDivElement>
  qrRef?: Ref<ShareCardQrHandle>
  onQrError?: () => void
}

/** Flat token-native milestone card and the html-to-image capture target. */
export function MilestoneShareCard({
  variant,
  referralUrl,
  ref,
  qrRef,
  onQrError,
}: Readonly<MilestoneShareCardProps>) {
    const t = useTranslations()
    const shortLink = referralUrl.replace(/^https?:\/\//, '')

    const eyebrow =
      variant.kind === 'streak'
        ? t('milestoneShare.streakEyebrow')
        : t('milestoneShare.achievementEyebrow')

    return (
      <div
        ref={ref}
        data-testid="milestone-share-card"
        className="relative after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:[box-shadow:inset_0_0_0_1px_var(--hairline)]"
        style={{
          width: MILESTONE_SHARE_CARD_WIDTH,
          background: 'var(--bg)',
          borderRadius: 20,
          overflow: 'hidden',
          fontFamily: 'var(--font-sans)',
          color: 'var(--fg-1)',
        }}
      >
        <div style={{ position: 'relative', padding: SPACING.s24, background: 'var(--bg-card)' }}>
          <div className="flex items-center" style={{ gap: 8 }}>
            <OrbitMascot size={24} />
            <span style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em' }}>
              Orbit
            </span>
          </div>

          <p style={{ marginTop: SPACING.s16, fontSize: 12, fontWeight: 500, color: 'var(--fg-3)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            {eyebrow}
          </p>

          {variant.kind === 'streak' ? (
            <>
              <p
                style={{ marginTop: SPACING.s8, fontFamily: 'var(--font-display)', fontSize: 60, fontWeight: 700, lineHeight: 1, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}
              >
                {variant.streak} 🔥
              </p>
              <p style={{ marginTop: SPACING.s8, fontSize: 16, fontWeight: 500, color: 'var(--fg-2)' }}>
                {t('milestoneShare.streakTitle', { count: variant.streak })}
              </p>
            </>
          ) : (
            <div className="flex items-center" style={{ gap: 16, marginTop: SPACING.s12 }}>
              <span aria-hidden="true" style={{ fontSize: 44, lineHeight: 1 }}>
                {achievementEmoji(variant.iconKey)}
              </span>
              <div style={{ minWidth: 0 }}>
                <p style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 700, letterSpacing: '-0.01em' }}>
                  {t(`gamification.achievements.${variant.achievementId}.name`)}
                </p>
                <span style={rarityBadgeStyle}>
                  {t(`milestoneShare.rarity.${variant.rarity}`)}
                </span>
              </div>
            </div>
          )}
        </div>

        {referralUrl && (
          <div
            className="flex items-center"
            style={{ gap: 12, padding: SPACING.s16, borderTop: '1px solid var(--hairline)' }}
          >
            <div style={{ padding: SPACING.s4, borderRadius: 12, background: '#ffffff', lineHeight: 0 }}>
              <ShareCardQr ref={qrRef} onError={onQrError} value={referralUrl} size={56} />
            </div>
            <div style={{ minWidth: 0 }}>
              <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--fg-1)' }}>{t('shareCard.scanToJoin')}</p>
              <p
                className="truncate"
                style={{ fontFamily: 'var(--font-sans)', fontSize: 12, letterSpacing: '0.02em', color: 'var(--fg-3)' }}
              >
                {shortLink}
              </p>
            </div>
          </div>
        )}
      </div>
    )
}
