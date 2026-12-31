'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { buildUpgradeHref, getBestRetrospectiveWeekdayKey, getHabitsToAvoid, buildSunRays, resolveProgressOrbitLine, sunRayShape, resolveProgressWindowStatus } from '@orbit/shared/utils'
import { PROGRESS_SUBMENUS } from '@orbit/shared/utils/progress-navigation'
import { BigTitle } from '@/components/kit/big-title'
import { Band } from '@/components/kit/band'
import { Fact, Facts } from '@/components/kit/facts'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { pageParts, useWide } from '@/components/progress/split'
import { LeadRow } from '@/components/progress/lead-row'
import { SunChart, type SunReading } from '@/components/progress/sun'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { ListRow } from '@/components/ui/list-row'
import { PillLink } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useGoals } from '@/hooks/use-goals'
import { useHabits } from '@/hooks/use-habit-queries'
import { useProfile } from '@/hooks/use-profile'
import { useChangedProgressFigures } from '@/hooks/use-changed-progress-figures'
import { useProgressRetrospective } from '@/hooks/use-retrospective'
import { RetryWay } from '@/components/kit/ways'
import { ProgressLoading, ProgressTop } from './progress-top'

const SUN = { size: 270, hole: 62 }
const SUN_WIDE = { size: 460, hole: 112 }
const sunScene = (wide: boolean) => ({ act: 'center', options: { query: 'hub', size: wide ? 1.8 : 1.05, looks: [[0.9, 0.5], [0.3, -0.9], [-0.8, 0.2]] } }) as const
const QUIET_SCENE = { act: 'beside', options: { target: 'sky', name: 'plant', thing: 1.9, tall: 1.12, size: 1.2 } } as const
const OFF_RATES = Array.from({ length: 30 }, (_, index) => 30 + ((index * 13) % 20))

function useSun(size: number, hole: number) {
  const t = useTranslations()
  const locale = useLocale()
  const retrospective = useProgressRetrospective()
  const series = retrospective.data?.metrics.completionSeries
  const reading = (startDate: string) => {
    const line = resolveProgressOrbitLine('ready', { activeDays: 0, completionSeries: series }, startDate, locale)
    return line ? t(line.key, line.values) : startDate
  }
  const rays: SunReading[] = buildSunRays(series, size, hole).map((ray) => ({ ...ray, reading: reading(ray.startDate) }))
  return { retrospective, rays, reading }
}

function AvoidRows() {
  const t = useTranslations()
  const habits = useHabits({})
  const entries = habits.data ? getHabitsToAvoid(habits.data.habitsById) : []
  return entries.map((habit) => {
    const value = t('habits.cleanDays', { count: habit.cleanDays })
    return <ListRow key={habit.id} placement="column" textMode="personal" title={habit.title} description={t('progressScreen.sections.avoid')} value={value} accessibilityLabel={`${habit.title}, ${value}`} href={`/habits/${habit.id}`} />
  })
}

function AvoidError() {
  const t = useTranslations()
  const habits = useHabits({})
  return habits.isError && !habits.data ? <InlineLoadError message={t('goals.form.habitsError')} onRetry={() => void habits.refetch()} /> : null
}

function AvoidGroup() {
  return <><div className="k-s28" /><SettingsGroup><AvoidRows /></SettingsGroup><AvoidError /></>
}

function SectionRows() {
  const t = useTranslations()
  const account = useProfile()
  const canView = account.profile?.canViewGamification ?? false
  const gamification = useGamificationProfile(canView)
  const goals = useGoals()
  const streak = gamification.profile?.currentStreak ?? account.profile?.currentStreak
  const active = goals.data?.allGoals.filter((goal) => goal.status === 'Active').length
  const level = gamification.profile?.level
  const values: Record<string, string | undefined> = {
    streak: streak === undefined ? undefined : t('progressSun.streakValue', { count: streak }),
    goals: active === undefined ? undefined : t('progressSun.goalsValue', { count: active }),
    achievements: level === undefined ? undefined : t('progressSun.levelValue', { level }),
  }
  const goalsFailed = goals.isError && !goals.data
  const achievementsFailed = canView && gamification.isError && !gamification.data
  const retry = () => {
    if (goalsFailed) void goals.refetch()
    if (achievementsFailed) void gamification.refetch()
  }
  return <>
    <SettingsGroup>{PROGRESS_SUBMENUS.map((entry) => <LeadRow key={entry.id} href={entry.route} title={t(entry.labelKey)} value={values[entry.id]} />)}</SettingsGroup>
    {goalsFailed || achievementsFailed ? <InlineLoadError message={t('progressSun.someFailed')} onRetry={retry} /> : null}
  </>
}

function SectionPills() {
  const t = useTranslations()
  return <div className="flex flex-wrap gap-2">{PROGRESS_SUBMENUS.map((entry) => <Link key={entry.id} href={entry.route} className="k-tool">{t(entry.labelKey)}</Link>)}</div>
}

function ReadyWords({ metrics, selected, reading }: Readonly<{ metrics: NonNullable<ReturnType<typeof useProgressRetrospective>['data']>['metrics']; selected: string | null; reading: (startDate: string) => string }>) {
  const t = useTranslations()
  const wide = useWide()
  const best = getBestRetrospectiveWeekdayKey(metrics.weeklyConsistency)
  const top = metrics.topHabits[0]
  const before = useChangedProgressFigures(metrics)
  const rate = before.get('completionRate')
  const weekday = before.get('bestWeekday')
  return (
    <div className="flex min-h-full flex-col justify-center">
      <BigTitle level={2} max={wide ? 56 : undefined}>{t('progressSun.title', { active: metrics.activeDays, days: metrics.periodDays })}</BigTitle>
      <p className="k-lead min-h-[1lh]" aria-live="polite" data-reading="">{selected ? reading(selected) : null}</p>
      <div className="k-s8" />
      <Facts>
        <Fact value={`${Math.round(metrics.completionRate)}%`} from={rate === undefined ? undefined : `${rate ?? 0}%`} label={t('progressScreen.window.completionRate')} />
        <Fact value={best ? t(`dates.daysAbbreviated.${best}`) : '-'} from={weekday === undefined ? undefined : typeof weekday === 'string' ? t(`dates.daysAbbreviated.${weekday}`) : '-'} label={best ? t('progressScreen.window.bestWeekday') : t('progressScreen.window.bestWeekdayEmpty')} />
      </Facts>
      <div className="k-s28" />
      <SectionRows />
      <div className="k-s28" />
      <SettingsGroup>
        {top ? <ListRow placement="column" textMode="personal" title={top.name} description={t('progressScreen.window.topHabit')} value={`${Math.round(top.completionRate)}%`} accessibilityLabel={`${t('progressScreen.window.topHabit')}, ${top.name}`} href={top.habitId ? `/habits/${top.habitId}` : undefined} /> : null}
        <AvoidRows />
      </SettingsGroup>
      <AvoidError />
    </div>
  )
}

function LockWords() {
  const t = useTranslations()
  return (
    <div className="flex min-h-full flex-col justify-center">
      <BigTitle level={2} max={56}>{t('progressScreen.window.lockedTitle')}</BigTitle>
      <p className="k-lead">{t('progressScreen.window.lockedBody')}</p>
      <div className="k-s16" />
      <div data-scene="ways" className="flex"><PillLink href={buildUpgradeHref('/progress')}>{t('progressScreen.window.lockedAction')}</PillLink></div>
      <div className="k-s28" />
      <SectionRows />
      <AvoidGroup />
    </div>
  )
}

function ProgressFailed({ name, onRetry }: Readonly<{ name: string; onRetry: () => void }>) {
  const t = useTranslations()
  const habits = useHabits({})
  const retry = () => {
    onRetry()
    if (habits.isError) void habits.refetch()
  }
  return <MomentScreen announce="alert" name={name} top={<ProgressTop share={false} />} scene={{ act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }} title={t('progressSun.errorTitle')} line={t('progressScreen.error')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={retry} />}><SectionPills /><SettingsGroup><AvoidRows /></SettingsGroup></MomentScreen>
}

/** Progress: the last thirty days as a sun, and the three places that open from it, in every state. */
export function ProgressOverviewRoute() {
  const t = useTranslations()
  const name = t('progressScreen.title')
  const [selected, setSelected] = useState<string | null>(null)
  const wide = useWide()
  const { size, hole } = wide ? SUN_WIDE : SUN
  const { retrospective, rays, reading } = useSun(size, hole)
  const status = resolveProgressWindowStatus(retrospective)
  if (status === 'loading') return <ProgressLoading />
  if (status === 'empty' || status === 'quiet') {
    const key = status === 'empty' ? 'empty' : 'quiet'
    return <MomentScreen name={name} top={<ProgressTop />} talk scene={QUIET_SCENE} title={t(`progressScreen.window.${key}`)} line={t(`progressScreen.orbit.${status === 'empty' ? 'empty' : 'quietWindow'}`)} ways={<PillLink href="/">{t(`progressScreen.window.${key}Action`)}</PillLink>}><div className="k-s16" /><SectionRows /><AvoidGroup /></MomentScreen>
  }
  if (status === 'error') return <ProgressFailed name={name} onRetry={() => void retrospective.refetch()} />
  if (status === 'locked') {
    const off = OFF_RATES.map((rate, index) => ({ key: String(index), startDate: String(index), rate: rate / 100, last: false, reading: '', ...sunRayShape(index, OFF_RATES.length, rate / 100, size, hole) }))
    return (
      <PageScreen name={name} top={<ProgressTop />} scene={sunScene(wide)} talk {...pageParts(wide,
        <SunChart rays={off} label="" size={size} hole={hole} wide={wide} off />,
        wide ? <LockWords /> : <><Band note="Orbit Pro" title={t('progressScreen.window.lockedTitle')} ways={<PillLink href={buildUpgradeHref('/progress')}>{t('progressScreen.window.lockedAction')}</PillLink>}><p>{t('progressScreen.window.lockedBody')}</p></Band><div className="k-s28" /><SectionRows /><AvoidGroup /></>)} />
    )
  }
  const metrics = retrospective.data!.metrics
  return (
    <PageScreen name={name} top={<ProgressTop />} scene={sunScene(wide)} talk {...pageParts(wide,
      <SunChart rays={rays} label={t('progressScreen.window.chartLabel')} size={size} hole={hole} selected={selected} wide={wide} onSelect={(date) => setSelected((current) => (current === date ? null : date))} />,
      <ReadyWords metrics={metrics} selected={selected} reading={reading} />)} />
  )
}
