import { useEffect, useMemo } from 'react'
import { BackHandler, Pressable, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { scheduleOnRN } from 'react-native-worklets'
import { useTranslation } from 'react-i18next'
import type { Recap } from '@orbit/shared/types/gamification'
import { wrappedWaitsForProfile } from '@orbit/shared/utils/wrapped-moment'
import { formatClosedWrappedMonth, type ClosedRecapMonth, type RecapSharePeriod } from '@orbit/shared/utils'
import { useWrappedStory, type WrappedSlide as WrappedSlideModel } from '@/hooks/use-wrapped'
import { useProfile } from '@/hooks/use-profile'
import { useShareCard } from '@/hooks/use-share-card'
import { useReferralInvitation } from '@/hooks/use-referral-invitation'
import { ArrowLeft, ArrowRight, X } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'
import { IconButton } from '@/components/ui/icon-button'
import { usePaperTokens } from '@/components/kit/paper'
import { WrappedSlide } from './wrapped-slide'

interface WrappedPlayerProps {
  slides: WrappedSlideModel[]
  recap: Recap
  period: RecapSharePeriod
  closedMonth?: ClosedRecapMonth
  onClose: () => void
}

type PageDirection = 'back' | 'forward'

function StoryHeader({ slides, index, turnsByTap, onPage, onClose }: Readonly<{ slides: WrappedSlideModel[]; index: number; turnsByTap: boolean; onPage: (direction: PageDirection) => void; onClose: () => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const isFirst = index === 0
  const isLast = index === slides.length - 1
  return (
    <View testID="wrapped-header" style={styles.story}>
      <View accessibilityRole="progressbar" accessibilityLabel={t('wrapped.progressLabel', { current: index + 1, total: slides.length })} accessibilityValue={{ min: 1, max: slides.length, now: index + 1 }} style={styles.steps}>
        {slides.map((item, at) => <View key={item.id} style={[styles.step, { backgroundColor: tokens.fg1, opacity: at <= index ? 1 : 0.4 }]} />)}
      </View>
      {!turnsByTap && !isFirst ? <IconButton label={t('wrapped.previous')} onClick={() => onPage('back')}><ArrowLeft size={20} color={tokens.fg1} strokeWidth={2} accessible={false} /></IconButton> : null}
      {!turnsByTap && !isLast ? <IconButton label={t('wrapped.next')} onClick={() => onPage('forward')}><ArrowRight size={20} color={tokens.fg1} strokeWidth={2} accessible={false} /></IconButton> : null}
      <IconButton label={t('wrapped.close')} onClick={onClose}><X size={20} color={tokens.fg1} strokeWidth={2} accessible={false} /></IconButton>
    </View>
  )
}

/** The story: a tap on the right goes on, a tap on the left goes back, a swipe down or the back key leaves. */
export function WrappedPlayer({ slides, recap, period, closedMonth, onClose }: Readonly<WrappedPlayerProps>) {
  const { t, i18n } = useTranslation()
  const windowLabel = closedMonth && period === 'month' ? formatClosedWrappedMonth(closedMonth, i18n.language) : t(`wrapped.player.window.${period}`)
  const invitation = useReferralInvitation()
  const { index, isFirst, isLast, next, prev } = useWrappedStory(slides.length)
  const { shareRef, isSharing, hasError, savedFileName, canShareFiles, share, download } = useShareCard()
  const current = slides[index]
  const { profile, isError: profileFailed } = useProfile()
  const showsRetry = profileFailed && wrappedWaitsForProfile(current, period, Boolean(profile))
  const turnsByTap = !isLast && !showsRetry
  function page(direction: PageDirection) {
    if (direction === 'forward') next()
    else prev()
  }
  const swipeDown = useMemo(
    () => Gesture.Pan().activeOffsetY(20).failOffsetY(-20).onEnd((event) => {
      'worklet'
      if (event.translationY > 120) scheduleOnRN(onClose)
    }),
    [onClose],
  )
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true })
    return () => subscription.remove()
  }, [onClose])
  if (!current) return null
  const closing = isLast ? (
    <>
      {canShareFiles ? <PillButton loading={isSharing} disabled={isSharing} onClick={() => void share({ shareTitle: t('shareCard.shareTitle'), shareText: invitation, url: recap.shareDeepLink })}>{t('shareCard.share')}</PillButton> : null}
      <PillButton variant={canShareFiles ? 'ghost' : 'primary'} loading={isSharing} disabled={isSharing} onClick={() => void download()}>{t('shareCard.download')}</PillButton>
      <PillButton variant="ghost" onClick={onClose}>{t('wrapped.close')}</PillButton>
    </>
  ) : undefined
  return (
    <GestureDetector gesture={swipeDown}>
      <View style={styles.player}>
        <WrappedSlide key={current.id} slide={current} index={index} recap={recap} period={period} shareRef={shareRef} shareError={hasError} savedFileName={savedFileName} top={<StoryHeader slides={slides} index={index} turnsByTap={turnsByTap} onPage={page} onClose={onClose} />} ways={closing} windowLabel={windowLabel} touch={turnsByTap ? <TapZones isFirst={isFirst} onPage={page} /> : undefined} />
        {turnsByTap ? <View style={styles.reader} pointerEvents="box-none">
          <Pressable accessibilityRole="button" accessibilityLabel={t('wrapped.previous')} accessibilityState={{ disabled: isFirst }} disabled={isFirst} onPress={() => page('back')} style={styles.readerButton} />
          <Pressable accessibilityRole="button" accessibilityLabel={t('wrapped.next')} onPress={() => page('forward')} style={styles.readerButton} />
        </View> : null}
      </View>
    </GestureDetector>
  )
}

function TapZones({ isFirst, onPage }: Readonly<{ isFirst: boolean; onPage: (direction: PageDirection) => void }>) {
  return (
    <View style={styles.tapZones} pointerEvents="box-none" accessible={false} importantForAccessibility="no-hide-descendants">
      <Pressable testID="wrapped-previous-zone" accessible={false} focusable={false} disabled={isFirst} onPress={() => onPage('back')} style={styles.prevZone} />
      <Pressable testID="wrapped-next-zone" accessible={false} focusable={false} onPress={() => onPage('forward')} style={styles.nextZone} />
    </View>
  )
}

const styles = StyleSheet.create({
  player: { flex: 1 },
  story: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingLeft: 24, paddingRight: 12, gap: 8 },
  steps: { flex: 1, flexDirection: 'row', gap: 4 },
  step: { flex: 1, height: 2, borderRadius: 1 },
  // WHY: a person with a screen reader cannot reach the page zones, so two one point buttons with no paint, as the web has, page the story. A parent with opacity 0 hides them from the reader too: https://developer.android.com/guide/topics/ui/accessibility/principles
  reader: { position: 'absolute', top: 0, left: 0, width: 1, height: 1 },
  readerButton: { width: 1, height: 1 },
  tapZones: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  prevZone: { flex: 1 },
  nextZone: { flex: 2 },
})
