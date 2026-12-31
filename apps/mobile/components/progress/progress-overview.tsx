import { useCallback, useMemo, useState } from 'react'
import { Text, View, type ListRenderItemInfo } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { buildSunRays, getBestRetrospectiveWeekdayKey, getHabitsToAvoid, resolveProgressOrbitLine, resolveProgressWindowStatus, sunRayShape } from '@orbit/shared/utils'
import { PROGRESS_SUBMENUS } from '@orbit/shared/utils/progress-navigation'
import { Band } from '@/components/kit/band'
import { BigTitle } from '@/components/kit/big-title'
import { Fact, Facts } from '@/components/kit/facts'
import { LongRows } from '@/components/kit/long-rows'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { Space } from '@/components/kit/space'
import { usePaperTokens } from '@/components/kit/paper'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { ToolPill } from '@/components/kit/tool-pill'
import { TopBar } from '@/components/kit/top-bar'
import { useScreen } from '@/components/kit/use-screen'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useGoals } from '@/hooks/use-goals'
import { useHabits } from '@/hooks/use-habit-queries'
import { useProfile } from '@/hooks/use-profile'
import { useChangedProgressFigures } from '@/hooks/use-changed-progress-figures'
import { useProgressRetrospective } from '@/hooks/use-retrospective'
import { kitType } from '@/lib/theme'
import { RetryWay } from '@/components/kit/ways'
import { LeadRow } from './lead-row'
import { SunChart, type SunReading } from './sun'

const BOX = 270
const HOLE = 62
const OFF_RATES = Array.from({ length: 30 }, (_, index) => (30 + ((index * 13) % 20)) / 100)
const SUN_SCENE = { act: 'center', options: { query: 'hub', size: 1.05, looks: [[0.9, 0.5], [0.3, -0.9], [-0.8, 0.2]] } } as const

function ProgressTop({ share = true }: Readonly<{ share?: boolean }>) {
  const { t, i18n } = useTranslation()
  const tokens = usePaperTokens()
  return <TopBar views={<Text accessibilityRole="header" style={[kitType.view, { color: tokens.fg1 }]}>{t('nav.progress')}</Text>} tools={<>{share ? <ShareCardEntryButton variant="button" /> : null}<NotificationBell /></>} key={i18n.language} />
}

function SectionRows({ onOpen }: Readonly<{ onOpen: (route: string) => void }>) {
  const { t } = useTranslation()
  const account = useProfile()
  const canView = account.profile?.canViewGamification ?? false
  const gamification = useGamificationProfile(canView)
  const goals = useGoals()
  const streak = gamification.profile?.currentStreak ?? account.profile?.currentStreak
  const active = goals.data?.allGoals.filter((goal) => goal.status === 'Active').length
  const values: Record<string, string | undefined> = {
    streak: streak === undefined ? undefined : t('progressSun.streakValue', { count: streak }),
    goals: active === undefined ? undefined : t('progressSun.goalsValue', { count: active }),
    achievements: gamification.profile ? t('progressSun.levelValue', { level: gamification.profile.level }) : undefined,
  }
  const goalsFailed = goals.isError && !goals.data
  const achievementsFailed = canView && gamification.isError && !gamification.data
  const retry = () => {
    if (goalsFailed) void goals.refetch()
    if (achievementsFailed) void gamification.refetch()
  }
  return <>
    {PROGRESS_SUBMENUS.map((entry, index) => <LeadRow key={entry.id} index={index} title={t(entry.labelKey)} value={values[entry.id]} onPress={() => onOpen(entry.route)} />)}
    {goalsFailed || achievementsFailed ? <InlineLoadError message={t('progressSun.someFailed')} onRetry={retry} /> : null}
  </>
}

function SectionPills({ onOpen }: Readonly<{ onOpen: (route: string) => void }>) {
  const { t } = useTranslation()
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{PROGRESS_SUBMENUS.map((entry) => <ToolPill key={entry.id} onPress={() => onOpen(entry.route)}>{t(entry.labelKey)}</ToolPill>)}</View>
}

type HabitToAvoid = ReturnType<typeof getHabitsToAvoid>[number]
const habitKey = (habit: HabitToAvoid) => habit.id

function AvoidRows({ onOpen }: Readonly<{ onOpen: (route: string) => void }>) {
  const { t } = useTranslation()
  const habits = useHabits({})
  const habitsById = habits.data?.habitsById
  const entries = useMemo(() => (habitsById ? getHabitsToAvoid(habitsById) : []), [habitsById])
  const renderHabit = useCallback(({ item: habit }: ListRenderItemInfo<HabitToAvoid>) => {
    const value = t('habits.cleanDays', { count: habit.cleanDays })
    return <ListRow placement="column" textMode="personal" title={habit.title} description={t('progressScreen.sections.avoid')} value={value} accessibilityLabel={`${habit.title}, ${value}`} onClick={() => onOpen(`/habits/${habit.id}`)} />
  }, [onOpen, t])
  return entries.length > 0 ? <LongRows testID="progress-avoid-rows" rows={entries} keyOf={habitKey} renderRow={renderHabit} /> : null
}

function AvoidError() {
  const { t } = useTranslation()
  const habits = useHabits({})
  return habits.isError && !habits.data ? <InlineLoadError message={t('goals.form.habitsError')} onRetry={() => void habits.refetch()} /> : null
}

function AvoidGroup({ onOpen }: Readonly<{ onOpen: (route: string) => void }>) {
  return <><Space size="medium" /><SettingsGroup><AvoidRows onOpen={onOpen} /></SettingsGroup><AvoidError /></>
}

function ReadyWords({ metrics, selected, reading, onOpen }: Readonly<{ metrics: NonNullable<ReturnType<typeof useProgressRetrospective>['data']>['metrics']; selected: string | null; reading: (date: string) => string; onOpen: (route: string) => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const best = getBestRetrospectiveWeekdayKey(metrics.weeklyConsistency)
  const top = metrics.topHabits[0]
  const before = useChangedProgressFigures(metrics)
  const rate = before.get('completionRate')
  const weekday = before.get('bestWeekday')
  return (
    <>
      <BigTitle level={2}>{t('progressSun.title', { active: metrics.activeDays, days: metrics.periodDays })}</BigTitle>
      <Text accessibilityLiveRegion="polite" accessible={selected !== null} style={[kitType.lead, { color: tokens.fg2 }]}>{selected ? reading(selected) : ' '}</Text>
      <Space size="small" />
      <Facts>
        <Fact value={`${Math.round(metrics.completionRate)}%`} from={rate === undefined ? undefined : `${rate ?? 0}%`} label={t('progressScreen.window.completionRate')} />
        <Fact value={best ? t(`dates.daysAbbreviated.${best}`) : '-'} from={weekday === undefined ? undefined : typeof weekday === 'string' ? t(`dates.daysAbbreviated.${weekday}`) : '-'} label={best ? t('progressScreen.window.bestWeekday') : t('progressScreen.window.bestWeekdayEmpty')} />
      </Facts>
      <Space size="medium" />
      <SectionRows onOpen={onOpen} />
      <Space size="medium" />
      <SettingsGroup>
        {top ? <ListRow placement="column" textMode="personal" title={top.name} description={t('progressScreen.window.topHabit')} value={`${Math.round(top.completionRate)}%`} accessibilityLabel={`${t('progressScreen.window.topHabit')}, ${top.name}`} onClick={top.habitId ? () => onOpen(`/habits/${top.habitId}`) : undefined} /> : null}
        <AvoidRows onOpen={onOpen} />
      </SettingsGroup>
      <AvoidError />
    </>
  )
}

function ProgressFailed({ onOpen, onRetry }: Readonly<{ onOpen: (route: string) => void; onRetry: () => void }>) {
  const { t } = useTranslation()
  const habits = useHabits({})
  const retry = () => {
    onRetry()
    if (habits.isError) void habits.refetch()
  }
  return <MomentScreen announce="alert" long top={<ProgressTop share={false} />} scene={{ act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }} title={t('progressSun.errorTitle')} line={t('progressScreen.error')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={retry} />}><SectionPills onOpen={onOpen} /><SettingsGroup><AvoidRows onOpen={onOpen} /></SettingsGroup></MomentScreen>
}

/** Progress: the last thirty days as a sun, and the three places that open from it. */
export function ProgressOverviewRoute() {
  const { t, i18n } = useTranslation()
  const router = useRouter()
  const { small, width } = useScreen()
  const [selected, setSelected] = useState<string | null>(null)
  const retrospective = useProgressRetrospective()
  const status = resolveProgressWindowStatus(retrospective)
  const size = Math.min(small ? 226 : BOX, width - 52)
  const series = retrospective.data?.metrics.completionSeries
  const reading = (date: string) => {
    const line = resolveProgressOrbitLine('ready', { activeDays: 0, completionSeries: series }, date, i18n.language)
    return line ? t(line.key, line.values) : date
  }
  const rays: SunReading[] = buildSunRays(series, BOX, HOLE).map((ray) => ({ ...ray, reading: reading(ray.startDate) }))
  const open = useCallback((route: string) => router.push(route), [router])
  const top = <ProgressTop />
  if (status === 'loading') return <PageSkeleton shape="sun" label={t('progressScreen.loading')} top={top} />
  if (status === 'empty' || status === 'quiet') {
    return <MomentScreen long top={top} talk scene={{ act: 'beside', options: { target: 'sky', name: 'plant', thing: 1.9, tall: 1.12, size: 1.2 } }} title={t(`progressScreen.window.${status}`)} line={t(`progressScreen.orbit.${status === 'empty' ? 'empty' : 'quietWindow'}`)} ways={<PillButton onClick={() => router.navigate('/(tabs)')}>{t(`progressScreen.window.${status}Action`)}</PillButton>}><SectionRows onOpen={open} /><AvoidGroup onOpen={open} /></MomentScreen>
  }
  if (status === 'error') return <ProgressFailed onOpen={open} onRetry={() => void retrospective.refetch()} />
  if (status === 'locked') {
    const off = OFF_RATES.map((rate, index) => ({ key: String(index), startDate: String(index), rate, last: false, reading: '', ...sunRayShape(index, OFF_RATES.length, rate, BOX, HOLE) }))
    return (
      <PageScreen long top={top} scene={SUN_SCENE} talk rootId="progresso">
        <SunChart rays={off} label="" size={size} box={BOX} hole={HOLE} off />
        <Band note="Orbit Pro" title={t('progressScreen.window.lockedTitle')} ways={<PillButton onClick={() => router.push('/upgrade')}>{t('progressScreen.window.lockedAction')}</PillButton>}><Text>{t('progressScreen.window.lockedBody')}</Text></Band>
        <Space size="medium" />
        <SectionRows onOpen={open} />
        <AvoidGroup onOpen={open} />
      </PageScreen>
    )
  }
  return (
    <PageScreen long top={top} scene={SUN_SCENE} talk rootId="progresso">
      <SunChart rays={rays} label={t('progressScreen.window.chartLabel')} size={size} box={BOX} hole={HOLE} selected={selected} onSelect={(date) => setSelected((current) => (current === date ? null : date))} />
      <ReadyWords metrics={retrospective.data!.metrics} selected={selected} reading={reading} onOpen={open} />
    </PageScreen>
  )
}
