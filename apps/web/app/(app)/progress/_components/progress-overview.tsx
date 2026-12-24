'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { getBestRetrospectiveWeekdayKey, getHabitsToAvoid, buildSunRays, resolveProgressOrbitLine, sunRayShape, resolveProgressWindowStatus } from '@orbit/shared/utils'
import { PROGRESS_SUBMENUS } from '@orbit/shared/utils/progress-navigation'
import { BigTitle } from '@/components/kit/big-title'
import { Band } from '@/components/kit/band'
import { Fact, Facts } from '@/components/kit/facts'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { pageParts, useWide } from '@/components/progress/split'
import { LeadRow } from '@/components/progress/lead-row'
import { SunChart, type SunReading } from '@/components/progress/sun'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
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

const SUN = { size: 270, hole: 62 }
const SUN_WIDE = { size: 460, hole: 112 }
const sunScene = (wide: boolean) => ({ act: 'center', options: { query: 'hub', size: wide ? 1.8 : 1.05, looks: [[0.9, 0.5], [0.3, -0.9], [-0.8, 0.2]] } }) as const
const QUIET_SCENE = { act: 'beside', options: { target: 'sky', name: 'plant', thing: 1.9, tall: 1.12, size: 1.2 } } as const
const OFF_RATES = Array.from({ length: 30 }, (_, index) => 30 + ((index * 13) % 20))

function ProgressTop({ share = true }: Readonly<{ share?: boolean }>) {
  const t = useTranslations()
  return <TopBar views={<b className="k-place lg:sr-only">{t('nav.progress')}</b>} tools={<>{share ? <ShareCardEntryButton variant="button" /> : null}<span className="lg:hidden"><NotificationBell /></span></>} />
}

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
  return habits.isError ? <InlineLoadError message={t('goals.form.habitsError')} onRetry={() => void habits.refetch()} /> : null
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
  return <SettingsGroup>{PROGRESS_SUBMENUS.map((entry) => <LeadRow key={entry.id} href={entry.route} title={t(entry.labelKey)} value={values[entry.id]} />)}</SettingsGroup>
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
      <p className="k-lead" aria-live="polite" data-reading="">{selected ? reading(selected) : null}</p>
      <div className="k-s16" />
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
      <div data-scene="ways" className="flex"><PillLink href="/upgrade?from=%2Fprogress">{t('progressScreen.window.lockedAction')}</PillLink></div>
      <div className="k-s28" />
      <SectionRows />
    </div>
  )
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
  if (status === 'loading') return <PageSkeleton name={name} shape="sun" label={t('progressScreen.loading')} />
  if (status === 'empty' || status === 'quiet') {
    const key = status === 'empty' ? 'empty' : 'quiet'
    return <MomentScreen name={name} top={<ProgressTop />} scene={QUIET_SCENE} title={t(`progressScreen.window.${key}`)} line={t(`progressScreen.orbit.${status === 'empty' ? 'empty' : 'quietWindow'}`)} ways={<PillLink href="/">{t(`progressScreen.window.${key}Action`)}</PillLink>}><div className="k-s16" /><SectionRows /></MomentScreen>
  }
  if (status === 'error') {
    return <MomentScreen name={name} top={<ProgressTop share={false} />} scene={{ act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }} title={t('progressSun.errorTitle')} line={t('progressScreen.error')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={() => void retrospective.refetch()} />}><SectionPills /></MomentScreen>
  }
  if (status === 'locked') {
    const off = OFF_RATES.map((rate, index) => ({ key: String(index), startDate: String(index), rate: rate / 100, last: false, reading: '', ...sunRayShape(index, OFF_RATES.length, rate / 100, size, hole) }))
    return (
      <PageScreen name={name} top={<ProgressTop />} scene={sunScene(wide)} talk {...pageParts(wide,
        <SunChart rays={off} label="" size={size} hole={hole} wide={wide} off />,
        wide ? <LockWords /> : <><Band note="Orbit Pro" title={t('progressScreen.window.lockedTitle')} ways={<PillLink href="/upgrade?from=%2Fprogress">{t('progressScreen.window.lockedAction')}</PillLink>}><p>{t('progressScreen.window.lockedBody')}</p></Band><div className="k-s28" /><SectionRows /></>)} />
    )
  }
  const metrics = retrospective.data!.metrics
  return (
    <PageScreen name={name} top={<ProgressTop />} scene={sunScene(wide)} talk {...pageParts(wide,
      <SunChart rays={rays} label={t('progressScreen.window.chartLabel')} size={size} hole={hole} selected={selected} wide={wide} onSelect={(date) => setSelected((current) => (current === date ? null : date))} />,
      <ReadyWords metrics={metrics} selected={selected} reading={reading} />)} />
  )
}
