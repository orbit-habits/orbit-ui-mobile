'use client'

import { createAstraAllowanceTranslator, type AstraAllowance } from '@orbit/shared/utils'

import { OrbitMascot } from '@/components/ui/orbit-mascot'

import { useLocale, useTranslations } from 'next-intl'
import { MAX_HABIT_INTERVAL_WEEKS, type FrequencyUnit } from '@orbit/shared/types/habit'
import { formatWeekdaySchedule, toTime24, canRepeatOnboardingScheduleWeeks, clampOnboardingRepeatWeeks, getOnboardingScheduleMode, type OnboardingSchedule, type OnboardingScheduleMode } from '@orbit/shared/utils'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { WeekdayPicker } from '@/components/ui/weekday-picker'
import { Minus, Plus } from '@/components/ui/icons'
import { Proposed } from '@/components/ui/proposed'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TimeField } from '@/components/ui/time-field'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
interface OnboardingCreateHabitProps {
  title: string
  emoji: string
  schedule: OnboardingSchedule
  proposed: boolean
  correcting: boolean
  canSaveRepeatWeeks: boolean
  atLimit: boolean
  allowancePeriod?: AstraAllowance['aiMessagesPeriod']
  allowance: number
  onCorrect: () => void
  onToggleDay: (day: string) => void
  onTimeChange: (value: string) => void
  onModeChange: (mode: OnboardingScheduleMode) => void
  onFrequencyUnitChange: (unit: FrequencyUnit) => void
  onQuantityChange: (quantity: number) => void
  onIntervalWeeksChange: (intervalWeeks: number) => void
}

function EmphasizedCadence({ text, emphasis }: Readonly<{ text: string; emphasis: string }>) {
  const start = emphasis ? text.indexOf(emphasis) : -1
  if (start < 0) return <p className="text-[17px] leading-[1.4] text-[var(--fg-2)]">{text}</p>
  return <p className="text-[17px] leading-[1.4] text-[var(--fg-2)]">{text.slice(0, start)}<strong className="font-medium text-[var(--fg-1)]">{emphasis}</strong>{text.slice(start + emphasis.length)}</p>
}

type CadenceTranslate = ReturnType<typeof useTranslations>
interface CadencePresentation { text: string; emphasis: string }

function cadenceKey(base: 'once' | 'daily' | 'fixed', time: string): string {
  return `cadence.${time ? `${base}At` : base}`
}

function getIntervalCadence(schedule: OnboardingSchedule, days: string, t: CadenceTranslate): CadencePresentation {
  const time = schedule.dueTime
  const count = days ? schedule.intervalWeeks : (schedule.frequencyQuantity ?? 1)
  const unit = days ? 'week' : (schedule.frequencyUnit ?? 'Day').toLowerCase()
  const key = days ? (time ? 'cadence.intervalDaysAt' : 'cadence.intervalDays') : `cadence.${time ? 'intervalUnitAt' : 'intervalUnit'}.${unit}`
  return { text: t(key, { count, days, time }), emphasis: time || String(count) }
}

function getCadencePresentation(schedule: OnboardingSchedule, t: CadenceTranslate, locale: string, translateDays: (key: string) => string): CadencePresentation {
  const time = schedule.dueTime
  if (schedule.isFlexible) {
    const count = schedule.frequencyQuantity ?? 1
    const unit = (schedule.frequencyUnit ?? 'Week').toLowerCase()
    return { text: t(`cadence.${time ? 'flexibleAt' : 'flexible'}.${unit}`, { count, time }), emphasis: String(count) }
  }
  if (schedule.frequencyUnit === null && !schedule.isGeneral) return { text: t(cadenceKey('once', time), { time }), emphasis: time }
  if (schedule.days.length === DAYS.length && schedule.intervalWeeks === 1) return { text: t(cadenceKey('daily', time), { time }), emphasis: time }
  const days = formatWeekdaySchedule(schedule.days, locale, translateDays, schedule.days.length > 1 || schedule.intervalWeeks > 1)
  if (days && schedule.intervalWeeks === 1) return { text: t(cadenceKey('fixed', time), { days, time }), emphasis: time }
  return getIntervalCadence(schedule, days, t)
}

function CadenceSentence({ schedule }: Readonly<{ schedule: OnboardingSchedule }>) {
  const t = useTranslations('onboarding.flow.when')
  const locale = useLocale()
  const translateDays = useTranslations()
  const presentation = getCadencePresentation(schedule, t, locale, translateDays)
  return <EmphasizedCadence {...presentation} />
}

interface StepperProps {
  value: number
  minimum: number
  maximum?: number
  lessLabel: string
  moreLabel: string
  description: string
  onChange: (value: number) => void
}

/** A count control: minus, the value and plus, with what the count means beside it. */
export function Stepper({ value, minimum, maximum, lessLabel, moreLabel, description, onChange }: Readonly<StepperProps>) {
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" aria-label={lessLabel} disabled={value <= minimum} className="habit-control-motion press-hit-layer grid size-[var(--touch-min)] place-items-center rounded-full border-0 bg-[var(--bg-well)] text-[var(--fg-2)] shadow-[inset_0_0_0_1px_var(--hairline)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--fg-1)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] disabled:opacity-40" onClick={() => onChange(Math.max(minimum, value - 1))}><Minus size={20} strokeWidth={2} aria-hidden="true" /></button>
    <span className="min-w-7 text-center font-mono text-xl tabular-nums">{value}</span>
    <button type="button" aria-label={moreLabel} disabled={maximum !== undefined && value >= maximum} className="habit-control-motion press-hit-layer grid size-[var(--touch-min)] place-items-center rounded-full border-0 bg-[var(--bg-well)] text-[var(--fg-2)] shadow-[inset_0_0_0_1px_var(--hairline)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--fg-1)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] disabled:opacity-40" onClick={() => onChange(maximum === undefined ? value + 1 : Math.min(maximum, value + 1))}><Plus size={20} strokeWidth={2} aria-hidden="true" /></button>
    <span className="text-sm text-[var(--fg-3)]">{description}</span>
  </div>
}

/** The unit of a count or an interval: day, week, month or year. The current onboarding and the guided onboarding both render it. */
export function FrequencyUnitControl({ value, onChange }: Readonly<{ value: FrequencyUnit; onChange: (unit: FrequencyUnit) => void }>) {
  const t = useTranslations('onboarding.flow')
  return <SegmentedControl fullWidth label={t('when.frequencyUnitLabel')} value={value} options={[{ value: 'Day', label: t('when.units.day') }, { value: 'Week', label: t('when.units.week') }, { value: 'Month', label: t('when.units.month') }, { value: 'Year', label: t('when.units.year') }]} onChange={onChange} />
}

export function OnboardingCreateHabit(props: Readonly<OnboardingCreateHabitProps>) {
  const t = useTranslations('onboarding.flow')
  const locale = useLocale()
  const translateDays = useTranslations()
  const translate = createAstraAllowanceTranslator(translateDays, { aiMessagesPeriod: props.allowancePeriod }, locale)
  const schedule = clampOnboardingRepeatWeeks(props.schedule, props.canSaveRepeatWeeks)
  const mode = getOnboardingScheduleMode(schedule)
  const intervalCount = schedule.frequencyQuantity ?? 1
  const intervalUnit = (schedule.frequencyUnit ?? 'Week').toLowerCase()
  const proposalCadence = getCadencePresentation(schedule, useTranslations('onboarding.flow.when'), locale, translateDays)
  const controls = (
    <div data-onboarding-questions="" className="flex flex-col gap-6">
      <div className="flex min-w-0 flex-col gap-3"><span className="text-sm font-medium text-[var(--fg-2)]">{t('when.scheduleMode')}</span><SegmentedControl fullWidth label={t('when.scheduleMode')} value={mode} options={[{ value: 'fixed', label: t('when.fixedMode') }, { value: 'flexible', label: t('when.flexibleMode') }, { value: 'interval', label: t('when.intervalMode') }, { value: 'oneTime', label: t('when.oneTimeMode') }]} onChange={props.onModeChange} /></div>
      {mode === 'flexible' ? (
        <div className="flex min-w-0 flex-col gap-3"><span className="text-sm font-medium text-[var(--fg-2)]">{t('when.frequencyUnitLabel')}</span><FrequencyUnitControl value={schedule.frequencyUnit ?? 'Week'} onChange={props.onFrequencyUnitChange} /><Stepper value={schedule.frequencyQuantity ?? 1} minimum={1} lessLabel={t('when.quantityLess')} moreLabel={t('when.quantityMore')} description={t(`when.quantityUnit.${intervalUnit}`, { count: schedule.frequencyQuantity ?? 1 })} onChange={props.onQuantityChange} /></div>
      ) : null}
      {mode === 'fixed' ? (
        <div className="flex min-w-0 flex-col gap-3">
          <span className="text-sm font-medium text-[var(--fg-2)]">{t('when.daysLabel')}</span>
          <WeekdayPicker label={t('when.daysLabel')} days={schedule.days} dayOptions={DAYS.map(day => ({ value: day, label: t(`when.days.${day.toLowerCase()}`), accessibleLabel: t(`when.daysLong.${day.toLowerCase()}`) }))} onToggleDay={props.onToggleDay} />
        </div>
      ) : null}
      {mode === 'interval' ? <div className="flex min-w-0 flex-col gap-3"><span className="text-sm font-medium text-[var(--fg-2)]">{t('when.frequencyUnitLabel')}</span><FrequencyUnitControl value={schedule.frequencyUnit ?? 'Week'} onChange={props.onFrequencyUnitChange} /><Stepper value={schedule.frequencyQuantity ?? 1} minimum={1} lessLabel={t('when.frequencyLess')} moreLabel={t('when.frequencyMore')} description={t(`when.cadence.intervalUnit.${intervalUnit}`, { count: intervalCount })} onChange={props.onQuantityChange} /></div> : null}
      {canRepeatOnboardingScheduleWeeks(schedule, props.canSaveRepeatWeeks) ? <Stepper value={schedule.intervalWeeks} minimum={1} maximum={MAX_HABIT_INTERVAL_WEEKS} lessLabel={t('when.intervalLess')} moreLabel={t('when.intervalMore')} description={t('when.interval', { count: schedule.intervalWeeks })} onChange={props.onIntervalWeeksChange} /> : null}
      <TimeField label={t('when.timeLabel')} value={toTime24(schedule.dueTime)} onChange={props.onTimeChange} onClear={() => props.onTimeChange('')} hint={t('when.timeHint')} />
    </div>
  )
  const correctScheduleLabel = props.emoji
    ? `${t('when.correctSchedule')}. ${t('when.emojiLabel')}`
    : t('when.correctSchedule')
  return <section className="flex flex-col gap-6">
    <div className={props.proposed ? "flex flex-col items-start gap-2" : "flex items-start gap-3"}>{props.proposed ? <span aria-hidden="true" className="text-[var(--fg-1)]"><OrbitMascot size={24} /></span> : null}<h1 id="onboarding-title" className="m-0 min-w-0 flex-1 text-pretty text-[17px] font-normal leading-[1.5] text-[var(--fg-1)]">{props.proposed ? t('when.astraRead') : t('when.direct')}</h1></div>
    {props.atLimit ? <CapacityNotice message={translate('onboarding.flow.when.limit', { allowance: props.allowance })} /> : null}
    {props.proposed && !props.correcting ? <><button type="button" aria-label={correctScheduleLabel} aria-describedby="onboarding-proposal-details" className="group group/proposal w-full rounded-[20px] text-left outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)]" onClick={props.onCorrect}><span data-slot="proposal-surface" className="block transition-[scale] duration-[var(--dur-press)] ease-[var(--ease-out)] motion-safe:group-active/proposal:scale-[0.96]"><Proposed proposed scope="block" label={t('when.proposedBy')}><div className="flex flex-col gap-4 rounded-[20px] p-6 transition-colors duration-[var(--dur-hover)] ease-[var(--ease-standard)] group-hover:bg-[var(--bg-hover)]"><div className="flex items-center gap-3">{props.emoji ? <span role="img" aria-label={t('when.emojiLabel')} className="grid size-11 place-items-center rounded-[12px] bg-[var(--bg-well)] text-[22px]">{props.emoji}</span> : null}<strong className="text-[17px] font-medium text-[var(--fg-1)]">{props.title}</strong></div><CadenceSentence schedule={schedule} />{schedule.days.length ? <div className="grid grid-cols-7 gap-1" aria-label={t('when.daysLabel')}>{DAYS.map((day) => <span key={day} className={`grid min-h-9 w-full max-w-9 place-items-center justify-self-center rounded-[8px] text-sm break-all ${schedule.days.includes(day) ? 'bg-[var(--bg-well)] text-[var(--fg-1)]' : 'text-[var(--fg-2)]'}`}>{t(`when.days.${day.toLowerCase()}`)}</span>)}</div> : null}<div className="flex flex-col gap-2"><span className="text-sm font-medium text-[var(--fg-2)]">{t('when.timeLabel')}</span><span className="rounded-[12px] bg-[var(--bg-field)] px-4 py-3 text-base text-[var(--fg-1)]">{schedule.dueTime || '--:--'}</span><span className="text-xs text-[var(--fg-2)]">{t('when.timeHint')}</span></div></div></Proposed></span></button><span id="onboarding-proposal-details" className="sr-only">{t('when.scheduleDetails', { title: props.title, cadence: proposalCadence.text, time: schedule.dueTime || t('when.anyTime') })}</span></> : controls}
  </section>
}
