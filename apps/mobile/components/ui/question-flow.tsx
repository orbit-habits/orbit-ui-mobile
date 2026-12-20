import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, Keyboard, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Reanimated, { Easing as ReanimatedEasing, Keyframe, ReduceMotion } from 'react-native-reanimated'
import type { QuestionFlowProps } from '@orbit/shared/contracts/flow'
import { createQuestionFlowHooks } from '@orbit/shared/hooks/question-flow-core'
import { createUseStepChange } from '@orbit/shared/hooks/step-change-core'
import { motionDurations, motionEasings, motionLayerTiming, SHORT_PHONE_HEIGHT, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { ArrowLeft, X } from '@/components/ui/icons'
import { FlowLookProvider, useFlowLookState } from '@/components/ui/flow-look'
import { KeyboardAwareScrollView } from '@/components/ui/keyboard-aware-scroll-view'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { OptionGroup } from '@/components/ui/option-card'
import { PagerSegments } from '@/components/ui/pager'
import { PillButton } from '@/components/ui/pill-button'
import { useFocusAfterMount } from '@/lib/focus-after-mount'
import { createTokensV2 } from '@/lib/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useAppTheme } from '@/lib/use-app-theme'
import { captureGuidedFlowEvent } from '@/lib/posthog'

const COMPACT_HEADER_CONTROL = 40
const WIDE_WIDTH = 1024
const KEYBOARD_LOOK = { x: 0, y: 1 } as const
const useStepChange = createUseStepChange({ useEffect, useRef })
const { useFlowAnnouncement, useLineAfterArrival, useGuidedFlowTracking } = createQuestionFlowHooks({ useState, useEffect, useRef, capture: (event) => captureGuidedFlowEvent(event) })

export { useFlowAnnouncement, useLineAfterArrival }

type FlowHeaderProps = Pick<QuestionFlowProps, 'position' | 'total' | 'progressLabel' | 'backLabel' | 'closeLabel' | 'onBack' | 'onClose'>

function FlowHeader({ props, wide }: Readonly<{ props: FlowHeaderProps; wide: boolean }>) {
  const { position, total, progressLabel, backLabel, closeLabel, onBack, onClose } = props
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const control = wide ? COMPACT_HEADER_CONTROL : TOUCH_TARGET_MIN
  const slot = [styles.slot, wide ? styles.slotWide : null]
  return (
    <View style={styles.header}>
      <View testID="question-flow-column" style={styles.headerColumn}>
        <View style={slot}>
          {onBack ? <PillButton variant="ghost" iconOnly label={backLabel} minimumHeight={control} onClick={onBack}><ArrowLeft color={tokens.fg1} size={24} /></PillButton> : null}
        </View>
        <View style={styles.progress}><PagerSegments count={total} index={position - 1} label={progressLabel} /></View>
        <View style={slot}>
          {onClose && closeLabel ? <PillButton variant="ghost" iconOnly label={closeLabel} minimumHeight={control} onClick={onClose}><X color={tokens.fg1} size={24} /></PillButton> : null}
        </View>
      </View>
    </View>
  )
}

/** The header of a flow before its first question mounts, so the first frame of a screen already has its close control. */
export function QuestionFlowPlaceholder({ closeLabel, onClose }: Readonly<{ closeLabel: string; onClose: () => void }>) {
  const { width } = useWindowDimensions()
  return <FlowHeader wide={width >= WIDE_WIDTH} props={{ position: 0, total: 0, progressLabel: '', backLabel: '', closeLabel, onClose }} />
}

function useKeyboardOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setOpen(true))
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOpen(false))
    return () => { shown.remove(); hidden.remove() }
  }, [])
  return open
}

function scrollContentStyle(keyboardOpen: boolean, short: boolean) {
  return [styles.scrollContent, short ? styles.scrollContentShort : null, keyboardOpen ? styles.underHeader : null]
}

function stepKeyframe(direction: 1 | -1) {
  return new Keyframe({
    0: { opacity: 0, transform: [{ translateX: direction * motionLayerTiming.routeShift }] },
    100: { opacity: 1, transform: [{ translateX: 0 }], easing: ReanimatedEasing.bezier(...motionEasings.standard) },
  }).duration(motionDurations.slow).reduceMotion(ReduceMotion.System)
}

const STEP_FORWARD = stepKeyframe(1)
const STEP_BACK = stepKeyframe(-1)

// WHY: A layout entrance starts natively with the mount of the step. A start from an effect leaves the step unseen until every effect of the commit ran. https://docs.swmansion.com/react-native-reanimated/docs/layout-animations/entering-exiting-animations/
function useStepEntrance(stepKey: string, direction: 1 | -1) {
  const reducedMotion = usePrefersReducedMotion()
  const [step, setStep] = useState({ stepKey, changed: false })
  if (step.stepKey !== stepKey) setStep({ stepKey, changed: true })
  if (reducedMotion || (!step.changed && step.stepKey === stepKey)) return undefined
  return direction === 1 ? STEP_FORWARD : STEP_BACK
}

function useQuestionFocus(stepKey: string, onStepChange: () => void) {
  const headingRef = useRef<Text>(null)
  const focusAfterMount = useFocusAfterMount()
  const focusQuestion = useCallback(() => {
    focusAfterMount(headingRef.current)
    onStepChange()
  }, [focusAfterMount, onStepChange])
  useStepChange(stepKey, focusQuestion)
  return headingRef
}

function FlowLine({ line, lineKey, color }: Readonly<{ line: string; lineKey: string | undefined; color: string }>) {
  const reducedMotion = usePrefersReducedMotion()
  const [opacity] = useState(() => new Animated.Value(1))
  const shownKey = useRef(lineKey)
  useEffect(() => {
    if (shownKey.current === lineKey) return
    shownKey.current = lineKey
    opacity.setValue(reducedMotion ? 1 : 0)
    if (reducedMotion) return
    const animation = Animated.timing(opacity, { toValue: 1, duration: motionDurations.micro, useNativeDriver: true, easing: Easing.bezier(...motionEasings.standard) })
    animation.start()
    return () => animation.stop()
  }, [lineKey, opacity, reducedMotion])
  if (lineKey === undefined) return <Text style={[styles.line, { color }]}>{line}</Text>
  return <Animated.Text testID="question-flow-line" style={[styles.line, { color, opacity }]}>{line}</Animated.Text>
}

function FlowOrbitGroup({ props, mascotRef, look, color }: Readonly<{ props: QuestionFlowProps; mascotRef: React.Ref<View>; look: React.ComponentProps<typeof OrbitMascot>['lookAt']; color: string }>) {
  const { line, lineKey, stepKey, orbitState = 'parado', showOrbit = true } = props
  if (!showOrbit && !line) return null
  return (
    <View testID="question-flow-orbit-group" style={styles.orbitGroup}>
      {showOrbit ? (
        <View ref={mascotRef} collapsable={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <OrbitMascot size={48} state={orbitState} lookAt={look} turnKey={stepKey} />
        </View>
      ) : null}
      {line ? <FlowLine line={line} lineKey={lineKey} color={color} /> : null}
    </View>
  )
}

function FlowPrimaryRow({ primary, secondary, wide }: Readonly<{ primary: NonNullable<QuestionFlowProps['primary']>; secondary: QuestionFlowProps['secondary']; wide: boolean }>) {
  const button = <PillButton variant={primary.variant} loading={primary.loading} disabled={primary.disabled} focusable={!primary.reserved} focusableWhenLoading hint={primary.hint} onClick={primary.onPress}>{primary.label}</PillButton>
  if (primary.reserved) return <View testID="question-flow-reserved-action" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.reserved, wide ? styles.primaryWide : null]}>{button}</View>
  if (!secondary) return wide ? <View style={styles.primaryWide}>{button}</View> : button
  return (
    <View testID="question-flow-action-row" style={wide ? styles.actionRowWide : styles.actionRow}>
      <PillButton variant="ghost" onClick={secondary.onPress}>{secondary.label}</PillButton>
      <View style={wide ? styles.primaryWide : styles.primaryBeside}>{button}</View>
    </View>
  )
}

/** The one-question flow frame. It holds no habit-specific code: a second consumer mounts it with its own content. */
export function QuestionFlow(props: Readonly<QuestionFlowProps>) {
  const { flow, question, line, stepKey, direction, orbitState = 'parado', statusText, options, children, primary, secondary, footer } = props
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  const { width, height } = useWindowDimensions()
  const wide = width >= WIDE_WIDTH
  const short = !wide && height <= SHORT_PHONE_HEIGHT
  const { lookAt, mascotRef, lookAtControl, lookAway } = useFlowLookState()
  const lookControls = useMemo(() => ({ lookAtControl, lookAway, wide }), [lookAtControl, lookAway, wide])
  const keyboardOpen = useKeyboardOpen()
  const headingRef = useQuestionFocus(stepKey, lookAway)
  const announcement = useFlowAnnouncement(line, stepKey)
  useGuidedFlowTracking(flow, stepKey, props.total)
  const entering = useStepEntrance(stepKey, direction)
  const shownLook = orbitState === 'parado' ? lookAt ?? (keyboardOpen ? KEYBOARD_LOOK : null) : null
  const primaryRow = primary ? <FlowPrimaryRow primary={primary} secondary={secondary} wide={wide} /> : null

  return (
    <FlowLookProvider look={lookControls}>
      <View testID="question-flow" style={styles.root} accessibilityElementsHidden={false}>
        <FlowHeader props={props} wide={wide} />
        <KeyboardAwareScrollView testID="question-flow-scroll" avoidKeyboard={false} keyboardShouldPersistTaps="handled" contentContainerStyle={scrollContentStyle(keyboardOpen, short)} showsVerticalScrollIndicator={false}>
          <Reanimated.View key={stepKey} testID={`question-flow-step-${stepKey}`} entering={entering} style={[styles.block, short ? styles.blockShort : null]}>
            <FlowOrbitGroup props={props} mascotRef={mascotRef} look={shownLook} color={tokens.fg2} />
            <Text ref={headingRef} accessibilityRole="header" accessibilityHint={line ?? undefined} style={[styles.question, { color: tokens.fg1 }]} textBreakStrategy="balanced">{question}</Text>
            {options ? <OptionGroup>{options}</OptionGroup> : null}
            {children ? <View style={styles.freePath}>{children}</View> : null}
            {wide ? primaryRow : null}
            {footer}
          </Reanimated.View>
        </KeyboardAwareScrollView>
        <Text accessibilityLiveRegion="polite" style={styles.status}>{announcement || statusText || ''}</Text>
        {wide || !primaryRow ? null : <View style={styles.primaryCompact}><View style={styles.primaryColumn}>{primaryRow}</View></View>}
      </View>
    </FlowLookProvider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { minHeight: 56, alignItems: 'center', paddingHorizontal: 16 },
  headerColumn: { width: '100%', maxWidth: 592, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8 },
  slot: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  slotWide: { width: COMPACT_HEADER_CONTROL, height: COMPACT_HEADER_CONTROL },
  progress: { flex: 1, minWidth: 0 },
  scrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16 },
  scrollContentShort: { paddingVertical: 8 },
  underHeader: { justifyContent: 'flex-start' },
  block: { width: '100%', maxWidth: 592, alignItems: 'center', gap: 16 },
  blockShort: { gap: 8 },
  line: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  question: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 22, lineHeight: 28, textAlign: 'center' },
  orbitGroup: { width: '100%', alignItems: 'center', gap: 8 },
  freePath: { width: '100%', gap: 12 },
  status: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', color: 'transparent' },
  primaryCompact: { paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8, alignItems: 'center' },
  primaryColumn: { width: '100%', maxWidth: 592 },
  primaryWide: { maxWidth: 360 },
  reserved: { opacity: 0 },
  actionRow: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12 },
  actionRowWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  primaryBeside: { flex: 1, minWidth: 0 },
})
