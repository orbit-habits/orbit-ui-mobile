'use client'

import type { ReactNode, Ref } from 'react'
import { useTranslations } from 'next-intl'
import type { Recap } from '@orbit/shared/types/gamification'
import { formatCompletionRate, getWrappedWeekdayValues, type RecapSharePeriod, type WrappedSlide as WrappedSlideModel } from '@orbit/shared/utils'
import { wrappedMoment, wrappedWaitsForProfile } from '@orbit/shared/utils/wrapped-moment'
import { MomentScreen } from '@/components/kit/screens'
import { Caption, ErrorText } from '@/components/kit/words'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { ShareCard } from '@/components/share/share-card'
import { useProfile } from '@/hooks/use-profile'

interface WrappedSlideProps {
  slide: WrappedSlideModel
  index: number
  recap: Recap
  period: RecapSharePeriod
  captureRef: Ref<HTMLDivElement>
  shareError: boolean
  savedFileName: string | null
  top: ReactNode
  ways?: ReactNode
  windowLabel?: string
}

/** One page of Wrapped. The last page holds the card that the person shares, drawn out of sight so that the share and the download keep their picture. */
export function WrappedSlide({ slide, index, recap, period, captureRef, shareError, savedFileName, top, ways, windowLabel }: Readonly<WrappedSlideProps>) {
  const t = useTranslations()
  const { profile, isError: profileFailed, refetch: refetchProfile } = useProfile()
  const waitingForProfile = wrappedWaitsForProfile(slide, period, Boolean(profile))
  const values = slide.id === 'consistency' ? getWrappedWeekdayValues(slide.weeklyConsistency, period, recap.metrics.periodDays, profile?.weekStartDay) : []
  const moment = wrappedMoment(slide, index, { period, values, formatRate: formatCompletionRate, waiting: waitingForProfile }, t)
  return (
    <MomentScreen
      top={top}
      paper={moment.orange ? 'moment' : 'page'}
      figure={moment.figure}
      title={moment.title}
      line={moment.line}
      scene={{ act: moment.scene.act, options: moment.scene.options }}
      ways={ways}
    >
      <div data-testid={`wrapped-slide-${slide.id}`} />
      {windowLabel ? <Caption>{windowLabel}</Caption> : null}
      {waitingForProfile ? (
        profileFailed
          ? <div role="alert" className="grid gap-2"><ErrorText>{t('wrapped.error')}</ErrorText><IconButton label={t('wrapped.retry')} onClick={() => void refetchProfile()}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton></div>
          : <p role="status" className="k-cap">{t('wrapped.loading')}</p>
      ) : null}
      {moment.weekdays && !waitingForProfile ? (
        <div className="k-tallest" role="list" aria-label={t('wrapped.slides.consistency.title')}>
          <div className="k-seven">
            {moment.weekdays.map((day, at) => (
              <span key={day.id} role="listitem" aria-label={`${t(`dates.daysLong.${day.id}`)}: ${day.value === null ? t('calendar.dayCell.future') : formatCompletionRate(day.value)}`} className={day.hot ? 'k-hot' : undefined}><i data-scene="seven" aria-hidden="true" style={{ '--v': day.value ?? 0, '--k': at } as React.CSSProperties} /><small aria-hidden="true">{day.label}</small></span>
            ))}
          </div>
        </div>
      ) : null}
      {slide.id === 'share' ? (
        <div aria-hidden={!shareError && !savedFileName ? 'true' : undefined} style={{ position: 'absolute', left: '-200vw', top: 0 }}>
          <ShareCard ref={captureRef} recap={recap} />
        </div>
      ) : null}
      {shareError ? <p role="alert" className="k-err">{t('shareCard.shareError')}</p> : null}
      {savedFileName ? <p role="status" className="k-cap">{t('shareCard.saved', { file: savedFileName })}</p> : null}
    </MomentScreen>
  )
}
