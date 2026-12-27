import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  // react-doctor-disable-next-line rn-prefer-reanimated -- WHY: RN Animated with useNativeDriver drives the celebration enter and exit transform and opacity https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  Animated,
  Pressable,
  StyleSheet, Text, View, findNodeHandle, type HostInstance,
} from 'react-native'
import { useTranslation } from 'react-i18next'
import { motionDurations, motionEasings, zLayers } from '@orbit/shared/theme'
import { isStreakCelebrationMilestone, type CelebrationQueueItem } from '@orbit/shared/stores'
import { Button } from '@/components/ui/pill-button'
import { celebrationMoment } from '@orbit/shared/utils/celebration-moment'
import { MomentScreen } from '@/components/kit/screens'
import { SceneLayerContext } from '@/components/scene'
import { Share2 } from '@/components/ui/icons'
import { ShareCardSheet } from '@/components/share/share-card-sheet'
import { toAnimatedEasing, usePrefersReducedMotion } from '@/lib/motion'
import { plural } from '@orbit/shared/utils/plural'
import { useShellFocusTarget } from '@/components/shell/shell-focus-target'
import { useAccountGeneration, useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useUIStore } from '@/stores/ui-store'
import { useCelebrationPresentation } from './use-celebration-presentation'

export function CelebrationPanel() {
  const [sharing, setSharing] = useAccountScopedState(false)
  return <>
    <ActiveCelebration onShare={() => setSharing(true)} />
    {sharing ? <ShareCardSheet onClose={() => setSharing(false)} /> : null}
  </>
}

function ActiveCelebration({ onShare }: Readonly<{ onShare: () => void }>) {
  const active = useUIStore((state) => state.activeCelebration)
  const generation = useAccountGeneration()
  const [observed, setObserved] = useState({ id: active?.id, generation })
  if (observed.id !== active?.id) setObserved({ id: active?.id, generation })
  const reduced = usePrefersReducedMotion()
  const focusHost = useShellFocusTarget()
  const closeRef = useRef<View>(null)
  const originRef = useRef<HostInstance | null>(null)
  const focused = useRef(false)
  const transferFocus = useRef(false)
  const pendingFocus = useRef(false)
  const complete = () => {
    const stillOwnsFocus = focusHost ? focusHost.currentTarget() === findNodeHandle(closeRef.current) : focused.current
    const shouldTransfer = pendingFocus.current && stillOwnsFocus && generation === getAccountGeneration()
    transferFocus.current = false
    pendingFocus.current = false
    if (!active) return
    useUIStore.getState().completeActiveCelebration(active.id)
    if (!shouldTransfer) return
    if (useUIStore.getState().activeCelebration) transferFocus.current = true
    else if (originRef.current?.isConnected) originRef.current.focus()
    else focusHost?.focusMain()
  }
  useLayoutEffect(() => {
    if (generation !== observed.generation) { pendingFocus.current = false; transferFocus.current = false; focused.current = false; originRef.current = null; return }
    if (transferFocus.current) { transferFocus.current = false; closeRef.current?.focus(); return }
    pendingFocus.current = false
    originRef.current = focusHost?.currentHost() ?? null
  }, [active?.id, focusHost, generation, observed.generation])
  if (!active || observed.generation !== generation) return null
  if (active.kind === 'streak' && !isStreakCelebrationMilestone(active.payload.streak)) return null
  return <CelebrationItem key={active.id} active={active} reduced={reduced} closeRef={closeRef} complete={complete} onShare={onShare}
    onFocus={(value) => { focused.current = value }} beforeDismiss={() => { pendingFocus.current = focused.current }} />
}

function CelebrationItem({ active, reduced, closeRef, complete, beforeDismiss, onFocus, onShare }: {
  active: CelebrationQueueItem
  reduced: boolean
  closeRef: React.RefObject<View | null>
  complete: () => void
  beforeDismiss: () => void
  onFocus: (focused: boolean) => void
  onShare: () => void
}) {
  const { t } = useTranslation()
  const overlayId = useId()
  useEffect(() => {
    useUIStore.getState().registerOpenOverlay(overlayId)
    return () => useUIStore.getState().unregisterOpenOverlay(overlayId)
  }, [overlayId])
  const daily = active.kind === 'daily-streak'
  const moment = celebrationMoment(active, t)
  const label = daily ? plural(t('streakDisplay.badge.tooltip', { count: active.payload.streak }), active.payload.streak) : moment.line
  const [announcement, setAnnouncement] = useState('')
  const announced = useRef(false)
  const { presentation, snapshot } = useCelebrationPresentation(active.id, daily, reduced, complete)
  const { phase, revision, hidden } = snapshot
  const exiting = phase === 'manual-exit' || phase === 'automatic-exit'
  const [y] = useState(() => new Animated.Value(0, { useNativeDriver: true }))
  const [opacity] = useState(() => new Animated.Value(1, { useNativeDriver: true }))
  useEffect(() => {
    if (announced.current) return
    const timeout = setTimeout(() => { announced.current = true; setAnnouncement(label) }, 0)
    return () => clearTimeout(timeout)
  }, [label])
  useLayoutEffect(() => {
    let cancelled = false
    y.stopAnimation((current) => {
      if (cancelled) return
      y.setValue(current)
      if (reduced || hidden || phase === 'hold') { y.setValue(0); opacity.setValue(1); return }
      if (phase === 'enter') y.setValue(12)
      const timing = { duration: exiting ? motionDurations.base : motionDurations.slow,
        easing: toAnimatedEasing(exiting ? motionEasings.exit : motionEasings.enter), useNativeDriver: true }
      Animated.timing(y, { ...timing, toValue: exiting ? 12 : 0 }).start()
      if (exiting) Animated.timing(opacity, { ...timing, toValue: 0 }).start(({ finished }) => {
        if (finished && !cancelled) presentation.finishExit(revision)
      })
    })
    return () => { cancelled = true; y.stopAnimation(); opacity.stopAnimation() }
  }, [exiting, hidden, opacity, phase, presentation, reduced, revision, y])
  const dismiss = () => { if (phase === 'manual-exit') return; beforeDismiss(); presentation.dismiss() }
  return (
    <Animated.View testID={daily ? 'daily-streak-moment' : 'celebration-panel'} data-phase={phase}
      data-motion={reduced ? 'static' : 'animated'}
      onPointerEnter={(event) => { if (event.nativeEvent.pointerType === 'mouse') presentation.pause('hover', true) }} onPointerLeave={() => presentation.pause('hover', false)}
      style={[styles.panel, { opacity, transform: [{ translateY: y }] }]}>
      <Pressable accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onPress={dismiss} style={StyleSheet.absoluteFill} />
      <Text testID={daily ? 'daily-streak-announcement' : 'celebration-announcement'} accessibilityLiveRegion="polite"
        style={styles.announcement}>{announcement}</Text>
      <SceneLayerContext.Provider value="over"><MomentScreen
        paper="moment"
        figure={moment.figure ?? undefined}
        figureHidden
        title={moment.title}
        max={46}
        line={moment.line}
        scene={{ act: moment.scene.act, options: moment.scene.options }}
        ways={<>{moment.shares ? <Button leadingIcon={<Share2 size={20} strokeWidth={2} />} onClick={() => { onShare(); dismiss() }}>{t('milestoneShare.share')}</Button> : null}<Button buttonRef={closeRef} variant={moment.shares ? 'ghost' : 'primary'} accessibleName={t('celebration.close')} disabled={phase === 'manual-exit'} onClick={dismiss}
          onFocus={() => { onFocus(true); presentation.pause('focus', true) }}
          onBlur={() => { onFocus(false); presentation.pause('focus', false) }}>{t('celebration.close')}</Button></>}
      /></SceneLayerContext.Provider>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: zLayers.celebration },
  announcement: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', fontFamily: 'Geist_400Regular', fontSize: 14 },
})
