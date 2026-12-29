import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { ICE, neutralColors } from '@orbit/shared/theme'
import { getDateTimeFormat, type buildStreakWeekDays } from '@orbit/shared/utils'
import { usePaperTokens } from '@/components/kit/paper'
import { kitType } from '@/lib/theme'

type StreakDay = ReturnType<typeof buildStreakWeekDays>[number]
type Paper = 'moment' | 'plain'

/**
 * One day of the strip: filled for an active day, ice for a frozen one, an open ring for the others. The last day is larger.
 * On the orange paper of Sequência the last day is ink. On plain paper it keeps the look of its state, because that ink is too dark on dark paper.
 */
export function DayDot({ status, last = false, paper = 'plain' }: Readonly<{ status: string; last?: boolean; paper?: Paper }>) {
  const tokens = usePaperTokens()
  const size = last ? 18 : 14
  const base = { width: size, height: size, borderRadius: size / 2 }
  if (last && paper === 'moment') return <View style={[base, { backgroundColor: neutralColors.orange.title }]} />
  if (status === 'frozen') return <View style={[base, { backgroundColor: ICE.fill, borderWidth: 4, borderColor: ICE.ring }]} />
  return <View style={[base, status === 'active' ? { backgroundColor: tokens.fg1 } : { borderWidth: 2, borderColor: tokens.trackEmpty }]} />
}

/** The last days as circles in one line. */
export function DayStrip({ days, label, words, paper = 'plain' }: Readonly<{
  days: readonly StreakDay[]
  label: string
  words: Readonly<Record<StreakDay['status'], string>>
  paper?: Paper
}>) {
  const { i18n } = useTranslation()
  return (
    <View accessible={false} accessibilityLabel={label} testID="streak-strip" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      {days.map((day, index) => {
        const date = getDateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(day.date)
        return <View key={day.dateStr} accessible accessibilityRole="image" accessibilityLabel={`${date}, ${words[day.status]}`} testID={`streak-day-${day.status}`}><DayDot status={day.status} last={index === days.length - 1} paper={paper} /></View>
      })}
    </View>
  )
}

/** The keys of the strip in one line, with the same circles. It wraps when the line is full. */
export function LegendKeys() {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  return (
    <View accessibilityLabel={t('progressScreen.streak.legend')} testID="streak-legend" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 }}>
      {(['active', 'frozen', 'missed'] as const).map((name) => (
        <View key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}>
          <DayDot status={name} />
          <Text style={[kitType.lead, { color: tokens.fg1 }]}>{t(`progressScreen.streak.${name}`)}</Text>
        </View>
      ))}
    </View>
  )
}
