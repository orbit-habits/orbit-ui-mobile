import { SPACING } from '@orbit/shared/theme'
import { forwardRef, useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import { useTranslation } from 'react-i18next'
import { achievementEmoji } from '@orbit/shared/utils'
import { createTokensV2, radius } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { InsetHairlineRingOverlay } from '@/components/ui/inset-hairline-ring'
import { OrbitMascot } from '@/components/ui/orbit-mascot'

/** The logical width of the card and of its image. A preview scales the card and never changes this width. */
export const MILESTONE_SHARE_CARD_WIDTH = 360

export type MilestoneShareVariant =
  | { kind: 'streak'; streak: number }
  | { kind: 'achievement'; achievementId: string; iconKey: string; rarity: string }

interface MilestoneShareCardProps {
  variant: MilestoneShareVariant
  referralUrl: string
}

/** Flat token-native milestone card and the react-native-view-shot capture target. */
export const MilestoneShareCard = forwardRef<View, MilestoneShareCardProps>(
  function MilestoneShareCard({ variant, referralUrl }, ref) {
    const { t } = useTranslation()
    const { currentScheme, currentTheme } = useAppTheme()
    const tokens = createTokensV2(currentScheme, currentTheme)
    const styles = useMemo(() => createStyles(tokens), [tokens])

    const shortLink = referralUrl.replace(/^https?:\/\//, '')
    const eyebrow =
      variant.kind === 'streak'
        ? t('milestoneShare.streakEyebrow')
        : t('milestoneShare.achievementEyebrow')

    return (
      <View ref={ref} testID="milestone-share-card" style={styles.card}>
        <View testID="milestone-share-band" style={styles.band}>
          <View style={styles.brandRow}>
            <OrbitMascot size={24} />
            <Text style={styles.wordmark}>Orbit</Text>
          </View>

          <Text style={styles.eyebrow}>{eyebrow}</Text>

          {variant.kind === 'streak' ? (
            <>
              <Text style={styles.streakNumber}>
                {`${variant.streak} 🔥`}
              </Text>
              <Text style={styles.streakTitle}>
                {t('milestoneShare.streakTitle', { count: variant.streak })}
              </Text>
            </>
          ) : (
            <View style={styles.achievementRow}>
              <Text style={styles.achievementEmoji}>{achievementEmoji(variant.iconKey)}</Text>
              <View style={styles.achievementText}>
                <Text style={styles.achievementName} numberOfLines={2}>
                  {t(`gamification.achievements.${variant.achievementId}.name`)}
                </Text>
                <View style={styles.rarityPill}>
                  <Text style={styles.rarityText}>
                    {t(`milestoneShare.rarity.${variant.rarity}`)}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </View>

        {referralUrl ? (
          <View testID="milestone-share-footer" style={styles.footer}>
            <View style={styles.qrTile}>
              <QRCode value={referralUrl} size={56} color="#020618" backgroundColor="#ffffff" />
            </View>
            <View style={styles.footerText}>
              <Text style={styles.scanText}>{t('shareCard.scanToJoin')}</Text>
              <Text style={styles.shortLink} numberOfLines={1}>
                {shortLink}
              </Text>
            </View>
          </View>
        ) : null}
        <InsetHairlineRingOverlay testID="milestone-share-card-ring" color={tokens.hairline} radius={radius.xl} />
      </View>
    )
  },
)

function createStyles(tokens: ReturnType<typeof createTokensV2>) {
  return StyleSheet.create({
    card: {
      width: MILESTONE_SHARE_CARD_WIDTH,
      borderRadius: radius.xl,
      overflow: 'hidden',
      backgroundColor: tokens.bg,
    },
    band: {
      backgroundColor: tokens.bgCard,
      padding: SPACING.s24,
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    wordmark: {
      fontFamily: 'SpaceGrotesk_600SemiBold',
      fontSize: 20,
      letterSpacing: -0.18,
      color: tokens.fg1,
    },
    eyebrow: {
      marginTop: SPACING.s16,
      fontFamily: 'Geist_500Medium',
      fontSize: 12,
      letterSpacing: 0.96,
      color: tokens.fg3,
    },
    streakNumber: {
      marginTop: SPACING.s8,
      fontFamily: 'SpaceGrotesk_600SemiBold',
      fontSize: 60,
      lineHeight: 60,
      letterSpacing: -1.5,
      fontVariant: ['tabular-nums'],
      color: tokens.fg1,
    },
    streakTitle: {
      marginTop: SPACING.s8,
      fontFamily: 'Geist_500Medium',
      fontSize: 16,
      color: tokens.fg2,
    },
    achievementRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      marginTop: SPACING.s12,
    },
    achievementEmoji: {
      fontSize: 44,
    },
    achievementText: {
      flex: 1,
    },
    achievementName: {
      fontFamily: 'SpaceGrotesk_600SemiBold',
      fontSize: 22,
      letterSpacing: -0.22,
      color: tokens.fg1,
    },
    rarityPill: {
      alignSelf: 'flex-start',
      marginTop: SPACING.s8,
      paddingHorizontal: SPACING.s8,
      paddingVertical: SPACING.s4,
      borderRadius: 8,
      backgroundColor: tokens.bgField,
    },
    rarityText: {
      fontFamily: 'Geist_500Medium',
      fontSize: 12,
      letterSpacing: 0.6,
      color: tokens.fg1,
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: SPACING.s16,
      paddingVertical: SPACING.s16,
      borderTopWidth: 1,
      borderTopColor: tokens.hairline,
    },
    qrTile: {
      padding: SPACING.s4,
      borderRadius: 12,
      backgroundColor: '#ffffff',
    },
    footerText: {
      flex: 1,
    },
    scanText: {
      fontFamily: 'Geist_500Medium',
      fontSize: 14,
      color: tokens.fg1,
    },
    shortLink: {
      marginTop: SPACING.s4,
      fontFamily: 'Geist_400Regular',
      fontSize: 12,
      letterSpacing: 0.24,
      color: tokens.fg3,
    },
  })
}
