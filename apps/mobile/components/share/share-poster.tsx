import { forwardRef } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import QRCode from 'react-native-qrcode-svg'
import type { Recap } from '@orbit/shared/types/gamification'
import { buildShareCardWeekday, buildSharePoster, recapPeriodLabelKey } from '@orbit/shared/utils'
import { Paper } from '@/components/kit/paper'

export const POSTER_WIDTH = 360
/** The code of the poster is drawn at this size. A white pad of 12 gives it more than 4 modules of quiet zone. */
export const POSTER_QR_SIZE = 72
const QR_PAD = 12

interface SharePosterProps {
  recap: Recap
  link: string
}

/** The sheet that a person sends: the days in a row as the large number, the rate and the completions at the foot, and a code that opens the site of Orbit. */
export const SharePoster = forwardRef<View, SharePosterProps>(function SharePoster({ recap, link }, ref) {
  const { t } = useTranslation()
  const { metrics } = recap
  const poster = buildSharePoster(metrics)
  const streak = poster.kind === 'streak'
  const weekday = buildShareCardWeekday(metrics.weeklyConsistency)
  const facts = [
    t(recapPeriodLabelKey(recap.period)),
    poster.activeDays === null ? null : `${t('shareCard.stats.activeDays')} ${poster.activeDays}`,
    `${t('shareCard.stats.bestStreak')} ${poster.bestStreak}`,
  ].filter(Boolean).join(' · ')
  return (
    <View ref={ref} testID="share-card" collapsable={false} style={styles.frame}>
      <Paper tone="moment" style={styles.sheet} data-poster={poster.kind}>
        <Text testID="share-card-figure" numberOfLines={1} adjustsFontSizeToFit style={[styles.figure, String(poster.figure).length > 3 ? styles.figureLong : null]}>{poster.figure}</Text>
        <Text testID="share-card-unit" style={styles.unit}>{streak ? t('shareCard.daysInARow', { count: poster.figure }) : t('shareCard.stats.activeDays')}</Text>
        <Text testID="share-card-facts" style={styles.small}>{facts}</Text>
        <Text testID="share-card-weekday" style={[styles.small, styles.weekday]}>{t('shareCard.weeklyBarLabel', { day: t(weekday.labelKey), percent: weekday.percentage })}</Text>
        <View style={styles.foot}>
          <View>
            <Text testID="share-card-figure" style={styles.value}>{poster.completionRate}</Text>
            <Text style={styles.label}>{t('shareCard.stats.completionRate')}</Text>
          </View>
          <View>
            <Text testID="share-card-figure" style={styles.value}>{poster.completions}</Text>
            <Text style={styles.label}>{t('shareCard.stats.completions')}</Text>
          </View>
          <View style={styles.spacer} />
          <View testID="share-card-qr-tile" style={styles.qr}>
            <QRCode value={link} size={POSTER_QR_SIZE} color="#020618" backgroundColor="#ffffff" quietZone={0} />
          </View>
        </View>
      </Paper>
    </View>
  )
})

const styles = StyleSheet.create({
  frame: { width: '100%', maxWidth: POSTER_WIDTH },
  sheet: { minHeight: 400, paddingTop: 24, paddingHorizontal: 24, paddingBottom: 16 },
  figure: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 124, lineHeight: 112, letterSpacing: -8.7, color: '#ffffff', fontVariant: ['tabular-nums'] },
  figureLong: { fontSize: 100, lineHeight: 92, letterSpacing: -7 },
  unit: { flex: 1, marginTop: 12, fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 22, lineHeight: 24, letterSpacing: -0.66, color: '#ffffff' },
  small: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 17, color: 'rgba(255,255,255,0.86)' },
  weekday: { marginTop: 4, marginBottom: 16 },
  foot: { flexDirection: 'row', alignItems: 'flex-end', gap: 16 },
  value: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 18, lineHeight: 22, color: '#ffffff' },
  label: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 17, color: 'rgba(255,255,255,0.86)' },
  spacer: { flex: 1 },
  qr: { flexShrink: 0, padding: QR_PAD, borderRadius: 8, backgroundColor: '#ffffff' },
})
