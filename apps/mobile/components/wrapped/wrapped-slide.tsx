import type { ReactNode, Ref } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { Recap } from '@orbit/shared/types/gamification'
import { formatCompletionRate, getWrappedWeekdayValues, type RecapSharePeriod, type WrappedSlide as WrappedSlideModel } from '@orbit/shared/utils'
import { wrappedMoment, wrappedWaitsForProfile } from '@orbit/shared/utils/wrapped-moment'
import { BigTitle } from '@/components/kit/big-title'
import { MomentScreen } from '@/components/kit/screens'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { usePaperTokens } from '@/components/kit/paper'
import { Caption, ErrorText, Lead } from '@/components/kit/words'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { ShareCard } from '@/components/share/share-card'
import { useProfile } from '@/hooks/use-profile'
import { kitType } from '@/lib/theme'

interface WrappedSlideProps {
  slide: WrappedSlideModel
  index: number
  recap: Recap
  period: RecapSharePeriod
  shareRef: Ref<View>
  shareError: boolean
  savedFileName: string | null
  top: ReactNode
  ways?: ReactNode
  windowLabel?: string
  touch?: ReactNode
}

type Weekday = NonNullable<ReturnType<typeof wrappedMoment>['weekdays']>[number]

function WeekdayBar({ day, index }: Readonly<{ day: Weekday; index: number }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('seven', index)
  const { t } = useTranslation()
  const name = `${t(`dates.daysLong.${day.id}`)}: ${day.value === null ? t('calendar.dayCell.future') : formatCompletionRate(day.value)}`
  return (
    <View accessible accessibilityLabel={name} style={styles.day}>
      <View ref={anchor} collapsable={false} style={[styles.bar, { height: `${Math.max(2, (day.value ?? 0) * 0.72)}%`, backgroundColor: day.hot ? tokens.primaryText : tokens.fg1 }]} />
      <Text importantForAccessibility="no" style={[kitType.note, { color: tokens.fg3 }]}>{day.label}</Text>
    </View>
  )
}

function Weekdays({ days, label }: Readonly<{ days: Weekday[]; label: string }>) {
  return (
    <View accessibilityRole="list" accessibilityLabel={label} style={styles.seven}>
      {days.map((day, index) => <WeekdayBar key={day.id} day={day} index={index} />)}
    </View>
  )
}

function ProfileWait({ failed, onRetry }: Readonly<{ failed: boolean; onRetry: () => void }>) {
  const { t } = useTranslation()
  if (!failed) return <Caption>{t('wrapped.loading')}</Caption>
  return (
    <View accessibilityRole="alert" style={{ gap: 8 }}>
      <ErrorText>{t('wrapped.error')}</ErrorText>
      <IconButton label={t('wrapped.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>
    </View>
  )
}

function ShareNotes({ shareError, savedFileName }: Readonly<Pick<WrappedSlideProps, 'shareError' | 'savedFileName'>>) {
  const { t } = useTranslation()
  return (
    <>
      {shareError ? <ErrorText>{t('shareCard.shareError')}</ErrorText> : null}
      {savedFileName ? <Caption>{t('shareCard.saved', { file: savedFileName })}</Caption> : null}
    </>
  )
}

/** One page of Wrapped. The last page holds the card that the person shares, drawn out of sight so that the share and the download keep their picture. */
export function WrappedSlide({ slide, index, recap, period, shareRef, shareError, savedFileName, top, ways, windowLabel, touch }: Readonly<WrappedSlideProps>) {
  const { t } = useTranslation()
  const { profile, isError: profileFailed, refetch: refetchProfile } = useProfile()
  const waitingForProfile = wrappedWaitsForProfile(slide, period, Boolean(profile))
  const values = slide.id === 'consistency' ? getWrappedWeekdayValues(slide.weeklyConsistency, period, recap.metrics.periodDays, profile?.weekStartDay) : []
  const moment = wrappedMoment(slide, index, { period, values, formatRate: formatCompletionRate, waiting: waitingForProfile }, t)
  const figure = moment.figure !== undefined
  return (
    <MomentScreen
      top={top}
      paper={moment.orange ? 'moment' : 'page'}
      title={figure ? moment.figure! : moment.title}
      max={figure ? 132 : 46}
      line={figure ? undefined : moment.line}
      scene={{ act: moment.scene.act, options: moment.scene.options }}
      ways={ways}
      touch={touch}
    >
      {figure ? <><BigTitle max={30}>{moment.title}</BigTitle>{moment.line ? <Lead>{moment.line}</Lead> : null}</> : null}
      {windowLabel ? <Caption>{windowLabel}</Caption> : null}
      {waitingForProfile ? <ProfileWait failed={profileFailed} onRetry={() => void refetchProfile()} /> : null}
      {moment.weekdays && !waitingForProfile ? <Weekdays days={moment.weekdays} label={t('wrapped.slides.consistency.title')} /> : null}
      {slide.id === 'share' ? <View pointerEvents="none" collapsable={false} style={styles.hidden}><ShareCard ref={shareRef} recap={recap} /></View> : null}
      <ShareNotes shareError={shareError} savedFileName={savedFileName} />
    </MomentScreen>
  )
}

const styles = StyleSheet.create({
  seven: { flexDirection: 'row', height: 260, gap: 8 },
  day: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  bar: { width: 14, borderRadius: 7 },
  hidden: { position: 'absolute', left: 0, top: 0, transform: [{ translateX: -4000 }] },
})
