import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { PressScale } from '@/components/motion/press-scale'
import { usePressValue } from '@/components/motion/press-value'
import { useTranslation } from 'react-i18next'
import { MAX_HABIT_INTERVAL_WEEKS, type FrequencyUnit } from '@orbit/shared/types/habit'
import { createAstraAllowanceTranslator, type AstraAllowance, formatWeekdaySchedule, toTime24, canRepeatOnboardingScheduleWeeks, clampOnboardingRepeatWeeks, getOnboardingScheduleMode, type OnboardingSchedule, type OnboardingScheduleMode } from '@orbit/shared/utils'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { WeekdayPicker } from '@/components/ui/weekday-picker'
import { Minus, Plus } from '@/components/ui/icons'
import { Proposed } from '@/components/ui/proposed'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TimeField } from '@/components/ui/time-field'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
interface Props { title: string; emoji: string; schedule: OnboardingSchedule; proposed: boolean; correcting: boolean; canSaveRepeatWeeks: boolean; atLimit: boolean; allowance: number; allowancePeriod?: AstraAllowance['aiMessagesPeriod']; onCorrect: () => void; onToggleDay: (day: string) => void; onTimeChange: (value: string) => void; onModeChange: (mode: OnboardingScheduleMode) => void; onFrequencyUnitChange: (unit: FrequencyUnit) => void; onQuantityChange: (quantity: number) => void; onIntervalWeeksChange: (intervalWeeks: number) => void }

function EmphasizedCadence({ text, emphasis, color, strongColor }: Readonly<{ text: string; emphasis: string; color: string; strongColor: string }>) {
  const start = emphasis ? text.indexOf(emphasis) : -1
  if (start < 0) return <Text style={[styles.sentence, { color }]}>{text}</Text>
  return <Text style={[styles.sentence, { color }]}>{text.slice(0, start)}<Text style={[styles.emphasis, { color: strongColor }]}>{emphasis}</Text>{text.slice(start + emphasis.length)}</Text>
}

type CadenceTranslate = ReturnType<typeof useTranslation>['t']
interface CadencePresentation { text: string; emphasis: string }

function cadenceKey(base: 'once' | 'daily' | 'fixed', time: string): string {
  return time ? `${base}At` : base
}

function getIntervalCadence(schedule: OnboardingSchedule, days: string, t: CadenceTranslate): CadencePresentation {
  const time = schedule.dueTime
  const count = days ? schedule.intervalWeeks : (schedule.frequencyQuantity ?? 1)
  const unit = days ? 'week' : (schedule.frequencyUnit ?? 'Day').toLowerCase()
  const key = days ? (time ? 'intervalDaysAt' : 'intervalDays') : `${time ? 'intervalUnitAt' : 'intervalUnit'}.${unit}`
  return { text: t(`onboarding.flow.when.cadence.${key}`, { count, days, time }), emphasis: time || String(count) }
}

function getCadencePresentation(schedule: OnboardingSchedule, t: CadenceTranslate, locale: string): CadencePresentation {
  const time = schedule.dueTime
  if (schedule.isFlexible) {
    const count = schedule.frequencyQuantity ?? 1
    const unit = (schedule.frequencyUnit ?? 'Week').toLowerCase()
    return { text: t(`onboarding.flow.when.cadence.${time ? 'flexibleAt' : 'flexible'}.${unit}`, { count, time }), emphasis: String(count) }
  }
  if (schedule.frequencyUnit === null && !schedule.isGeneral) return { text: t(`onboarding.flow.when.cadence.${cadenceKey('once', time)}`, { time }), emphasis: time }
  if (schedule.days.length === DAYS.length && schedule.intervalWeeks === 1) return { text: t(`onboarding.flow.when.cadence.${cadenceKey('daily', time)}`, { time }), emphasis: time }
  const days = formatWeekdaySchedule(schedule.days, locale, t, schedule.days.length > 1 || schedule.intervalWeeks > 1)
  if (days && schedule.intervalWeeks === 1) return { text: t(`onboarding.flow.when.cadence.${cadenceKey('fixed', time)}`, { days, time }), emphasis: time }
  return getIntervalCadence(schedule, days, t)
}

function CadenceSentence({ schedule, color, emphasis }: Readonly<{ schedule: OnboardingSchedule; color: string; emphasis: string }>) {
  const { t, i18n } = useTranslation()
  const presentation = getCadencePresentation(schedule, t, i18n.language)
  return <EmphasizedCadence {...presentation} color={color} strongColor={emphasis} />
}

interface StepperProps { value: number; minimum: number; maximum?: number; lessLabel: string; moreLabel: string; description: string; colors: { fg1: string; fg2: string; fg3: string; bgWell: string; bgHover: string; hairline: string }; onChange: (value: number) => void }
/** A count control: minus, the value and plus, with what the count means beside it. */
export function Stepper({ value, minimum, maximum, lessLabel, moreLabel, description, colors, onChange }: Readonly<StepperProps>) {
  return <View style={styles.stepper}>
    <MotionPressable accessibilityRole="button" accessibilityLabel={lessLabel} disabled={value <= minimum} style={({ pressed }) => [styles.stepButton, { backgroundColor: pressed ? colors.bgHover : colors.bgWell, borderColor: colors.hairline }, value <= minimum ? styles.disabled : null]} onPress={() => onChange(Math.max(minimum, value - 1))}><Minus size={20} strokeWidth={2} color={colors.fg2} /></MotionPressable>
    <Text style={[styles.quantity, { color: colors.fg1 }]}>{value}</Text>
    <MotionPressable accessibilityRole="button" accessibilityLabel={moreLabel} disabled={maximum !== undefined && value >= maximum} style={({ pressed }) => [styles.stepButton, { backgroundColor: pressed ? colors.bgHover : colors.bgWell, borderColor: colors.hairline }, maximum !== undefined && value >= maximum ? styles.disabled : null]} onPress={() => onChange(maximum === undefined ? value + 1 : Math.min(maximum, value + 1))}><Plus size={20} strokeWidth={2} color={colors.fg2} /></MotionPressable>
    <Text style={[styles.description, { color: colors.fg3 }]}>{description}</Text>
  </View>
}

/** The unit of a count or an interval: day, week, month or year. The current onboarding and the guided onboarding both render it. */
export function FrequencyUnitControl({ value, onChange }: Readonly<{ value: FrequencyUnit; onChange: (unit: FrequencyUnit) => void }>) {
  const { t } = useTranslation()
  return <SegmentedControl fullWidth label={t('onboarding.flow.when.frequencyUnitLabel')} value={value} options={[{ value: 'Day', label: t('onboarding.flow.when.units.day') }, { value: 'Week', label: t('onboarding.flow.when.units.week') }, { value: 'Month', label: t('onboarding.flow.when.units.month') }, { value: 'Year', label: t('onboarding.flow.when.units.year') }]} onChange={onChange} />
}

export function OnboardingCreateHabit(props: Readonly<Props>) {
  const { t, i18n } = useTranslation()
  const translate = createAstraAllowanceTranslator(t, { aiMessagesPeriod: props.allowancePeriod }, i18n.language)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  // WHY: the press state lives here, not in a Pressable render function, so the proposal stays plain children of its labelled control. https://github.com/thomasluizon/orbit-tickets/issues/2096
  const proposalPress = usePressValue()
  const schedule = clampOnboardingRepeatWeeks(props.schedule, props.canSaveRepeatWeeks)
  const mode = getOnboardingScheduleMode(schedule)
  const intervalCount = schedule.frequencyQuantity ?? 1
  const intervalUnit = (schedule.frequencyUnit ?? 'Week').toLowerCase()
  const proposalCadence = getCadencePresentation(schedule, t, i18n.language)
  const controls = <View testID="onboarding-questions" style={styles.controls}>
    <View style={styles.question}><Text style={[styles.label, { color: tokens.fg2 }]}>{t('onboarding.flow.when.scheduleMode')}</Text><SegmentedControl fullWidth label={t('onboarding.flow.when.scheduleMode')} value={mode} options={[{ value: 'fixed', label: t('onboarding.flow.when.fixedMode') }, { value: 'flexible', label: t('onboarding.flow.when.flexibleMode') }, { value: 'interval', label: t('onboarding.flow.when.intervalMode') }, { value: 'oneTime', label: t('onboarding.flow.when.oneTimeMode') }]} onChange={props.onModeChange} /></View>
    {mode === 'flexible' ? <View style={styles.question}><Text style={[styles.label, { color: tokens.fg2 }]}>{t('onboarding.flow.when.frequencyUnitLabel')}</Text><FrequencyUnitControl value={schedule.frequencyUnit ?? 'Week'} onChange={props.onFrequencyUnitChange} /><Stepper value={schedule.frequencyQuantity ?? 1} minimum={1} lessLabel={t('onboarding.flow.when.quantityLess')} moreLabel={t('onboarding.flow.when.quantityMore')} description={t(`onboarding.flow.when.quantityUnit.${intervalUnit}`, { count: schedule.frequencyQuantity ?? 1 })} colors={tokens} onChange={props.onQuantityChange} /></View> : null}
    {mode === 'fixed' ? <View style={styles.question}><Text style={[styles.label, { color: tokens.fg2 }]}>{t('onboarding.flow.when.daysLabel')}</Text><WeekdayPicker label={t('onboarding.flow.when.daysLabel')} days={schedule.days} dayOptions={DAYS.map(day => ({ value: day, label: t(`onboarding.flow.when.days.${day.toLowerCase()}`), accessibleLabel: t(`onboarding.flow.when.daysLong.${day.toLowerCase()}`) }))} onToggleDay={props.onToggleDay} /></View> : null}
    {mode === 'interval' ? <View style={styles.question}><Text style={[styles.label, { color: tokens.fg2 }]}>{t('onboarding.flow.when.frequencyUnitLabel')}</Text><FrequencyUnitControl value={schedule.frequencyUnit ?? 'Week'} onChange={props.onFrequencyUnitChange} /><Stepper value={schedule.frequencyQuantity ?? 1} minimum={1} lessLabel={t('onboarding.flow.when.frequencyLess')} moreLabel={t('onboarding.flow.when.frequencyMore')} description={t(`onboarding.flow.when.cadence.intervalUnit.${intervalUnit}`, { count: intervalCount })} colors={tokens} onChange={props.onQuantityChange} /></View> : null}
    {canRepeatOnboardingScheduleWeeks(schedule, props.canSaveRepeatWeeks) ? <Stepper value={schedule.intervalWeeks} minimum={1} maximum={MAX_HABIT_INTERVAL_WEEKS} lessLabel={t('onboarding.flow.when.intervalLess')} moreLabel={t('onboarding.flow.when.intervalMore')} description={t('onboarding.flow.when.interval', { count: schedule.intervalWeeks })} colors={tokens} onChange={props.onIntervalWeeksChange} /> : null}
    <TimeField label={t('onboarding.flow.when.timeLabel')} value={toTime24(schedule.dueTime)} onChange={props.onTimeChange} onClear={() => props.onTimeChange('')} hint={t('onboarding.flow.when.timeHint')} />
  </View>
  const correctScheduleLabel = props.emoji
    ? `${t('onboarding.flow.when.correctSchedule')}. ${t('onboarding.flow.when.emojiLabel')}`
    : t('onboarding.flow.when.correctSchedule')
  return <View style={styles.root}>
    <View style={props.proposed ? styles.astraIntro : styles.intro}>{props.proposed ? <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden><OrbitMascot size={24} color={tokens.fg1} /></View> : null}<Text accessibilityRole="header" style={[styles.title, { color: tokens.fg1 }]}>{t(props.proposed ? 'onboarding.flow.when.astraRead' : 'onboarding.flow.when.direct')}</Text></View>
    {props.atLimit ? <CapacityNotice message={translate('onboarding.flow.when.limit', { allowance: props.allowance })} /> : null}
    {props.proposed && !props.correcting ? <Pressable accessibilityRole="button" accessibilityLabel={correctScheduleLabel} accessibilityHint={t('onboarding.flow.when.scheduleDetails', { title: props.title, cadence: proposalCadence.text, time: schedule.dueTime || t('onboarding.flow.when.anyTime') })} onPressIn={proposalPress.onPressIn} onPressOut={proposalPress.onPressOut} onPress={props.onCorrect}><PressScale pressed={proposalPress.pressed} disabled={false}><Proposed proposed scope="block" label={t('onboarding.flow.when.proposedBy')}><View style={[styles.proposal, { backgroundColor: tokens.bgCard }]}><View style={styles.proposalTitle}>{props.emoji ? <View importantForAccessibility="no-hide-descendants" style={[styles.proposalEmojiWell, { backgroundColor: tokens.bgWell }]}><Text style={styles.proposalEmoji}>{props.emoji}</Text></View> : null}<Text style={[styles.proposalHabit, { color: tokens.fg1 }]}>{props.title}</Text></View><CadenceSentence schedule={schedule} color={tokens.fg2} emphasis={tokens.fg1} />{schedule.days.length ? <View accessibilityLabel={t('onboarding.flow.when.daysLabel')} style={styles.previewDays}>{DAYS.map((day) => <View key={day} testID={`weekday-preview-${day}`} style={[styles.previewDay, schedule.days.includes(day) ? { backgroundColor: tokens.bgWell } : null]}><Text style={[styles.previewDayText, { color: schedule.days.includes(day) ? tokens.fg1 : tokens.fg3 }]}>{t(`onboarding.flow.when.days.${day.toLowerCase()}`)}</Text></View>)}</View> : null}<View style={styles.previewTime}><Text style={[styles.label, { color: tokens.fg2 }]}>{t('onboarding.flow.when.timeLabel')}</Text><View style={[styles.previewTimeWell, { backgroundColor: tokens.bgField }]}><Text style={[styles.previewTimeText, { color: tokens.fg1 }]}>{schedule.dueTime || '--:--'}</Text></View><Text style={[styles.previewHint, { color: tokens.fg2 }]}>{t('onboarding.flow.when.timeHint')}</Text></View></View></Proposed></PressScale></Pressable> : controls}
  </View>
}

const styles = StyleSheet.create({ root: { gap: 24 }, astraIntro: { gap: 8, alignItems: 'flex-start' }, intro: { alignItems: 'flex-start', flexDirection: 'row', gap: 12 }, title: { flex: 1, fontFamily: 'Geist_400Regular', fontSize: 17, lineHeight: 26 }, controls: { gap: 24 }, question: { gap: 12 }, label: { fontFamily: 'Geist_500Medium', fontSize: 14 }, proposal: { borderRadius: 20, gap: 16, padding: SPACING.s24 }, proposalTitle: { alignItems: 'center', flexDirection: 'row', gap: 12 }, proposalEmojiWell: { alignItems: 'center', borderRadius: 12, height: 44, justifyContent: 'center', width: 44 }, proposalEmoji: { fontSize: 22 }, proposalHabit: { flex: 1, fontFamily: 'Geist_500Medium', fontSize: 17 }, previewDays: { flexDirection: 'row', flexWrap: 'nowrap', gap: 4 }, previewDay: { flexGrow: 1, flexShrink: 1, flexBasis: 0, alignItems: 'center', borderRadius: 8, minHeight: 36, justifyContent: 'center', maxWidth: 36 }, previewDayText: { fontFamily: 'Geist_400Regular', fontSize: 14 }, previewTime: { gap: 8 }, previewTimeWell: { borderRadius: 12, paddingHorizontal: SPACING.s16, paddingVertical: SPACING.s12 }, previewTimeText: { fontFamily: 'Geist_400Regular', fontSize: 16 }, previewHint: { fontFamily: 'Geist_400Regular', fontSize: 12 }, sentence: { fontFamily: 'Geist_400Regular', fontSize: 17, lineHeight: 24 }, emphasis: { fontFamily: 'Geist_500Medium' }, stepper: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, stepButton: { alignItems: 'center', borderRadius: 999, borderWidth: 1, minHeight: TOUCH_TARGET_MIN, justifyContent: 'center', overflow: 'hidden', width: TOUCH_TARGET_MIN }, quantity: { fontFamily: 'GeistMono_500Medium', fontSize: 20, minWidth: 28, textAlign: 'center', fontVariant: ['tabular-nums'] }, description: { fontFamily: 'Geist_400Regular', fontSize: 14 }, disabled: { opacity: 0.4 } })
