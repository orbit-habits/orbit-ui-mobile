'use client'

import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import {
  buildUpgradeHref,
  getDateTimeFormat,
  buildProtectedDayLabels,
  buildStreakWeekDays,
  deriveStreakRepairState,
  formatStreakDate,
  getStreakTierLabelKey,
  resolveStreakOrbitLine,
} from '@orbit/shared/utils'
import { STREAK_FROZEN_SCENE } from '@orbit/shared/utils/streak-scenes'
import { BigTitle } from '@/components/kit/big-title'
import { Fact, Facts } from '@/components/kit/facts'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { Paper } from '@/components/kit/paper'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, Lead } from '@/components/kit/words'
import { pageParts, useWide } from '@/components/progress/split'
import { ShareCardButton } from '@/components/share/share-card-button'
import { ListRow } from '@/components/ui/list-row'
import { PillButton, PillLink } from '@/components/ui/pill-button'
import { Sheet } from '@/components/ui/sheet'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useRepairStreak, useStreakFreeze } from '@/hooks/use-gamification'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { RetryWay } from '@/components/kit/ways'
import type { GamificationAccess } from './progress-gamification-content'
import { StreakMend } from './streak-mend'

const STATUS_CLASS = { active: 'k-on', frozen: 'k-ice', today: '', missed: '', 'not-scheduled': '' } as const

function useStreakScreen({ account, available, gamification }: GamificationAccess) {
  const timeZone = account.profile?.timeZone ?? null
  const freeze = useStreakFreeze(account.profile, timeZone, available)
  const repair = useRepairStreak(timeZone)
  const current = freeze.streakInfo?.currentStreak ?? gamification.profile?.currentStreak ?? account.profile?.currentStreak ?? 0
  const longest = freeze.streakInfo?.longestStreak ?? gamification.profile?.longestStreak ?? account.profile?.longestStreak ?? 0
  return { timeZone, freeze, repair, current, longest, loading: available && !freeze.streakInfo && !freeze.streakQuery.isError }
}

type StreakScreen = ReturnType<typeof useStreakScreen>

function DayStrip({ streak }: Readonly<{ streak: StreakScreen }>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const locale = useLocale()
  const { freeze, current, timeZone } = streak
  const days = buildStreakWeekDays(freeze.streakInfo, current, freeze.isFrozenToday, new Date(), 14, timeZone ?? undefined, freeze.streakInfo?.firstEligibleDate)
  const words = { active: t('progressScreen.streak.active'), frozen: t('progressScreen.streak.frozen'), missed: t('progressScreen.streak.missed'), today: t('progressScreen.streak.today'), 'not-scheduled': t('calendar.dayCell.notScheduled') }
  return (
    <fieldset className="min-w-0 k-strip" aria-label={t('progressScreen.streak.stripWindow', { count: days.length })}>
      {days.map((day, index) => {
        const date = getDateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(day.date)
        const last = index === days.length - 1
        return <i key={day.dateStr} data-scene="strip" role="img" aria-label={`${date}, ${words[day.status]}`} className={`${STATUS_CLASS[day.status]}${last ? ' k-last' : ''}`.trim() || undefined} />
      })}
    </fieldset>
  )
}

function Legend({ streak, bankFull, onClose }: Readonly<{ streak: StreakScreen; bankFull: boolean; onClose: () => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { freeze } = streak
  const covered = freeze.streakInfo?.lastFreezeCoveredDate
  return (
    <Sheet open title={t('progressScreen.streak.freezes')} scene={STREAK_FROZEN_SCENE} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <Lead>{t('progressScreen.streak.freezeSummary', { ceiling: freeze.maxStreakFreezesAccumulated })}</Lead>
        {freeze.isFrozenToday ? <p role="status" className="k-lead">{t('progressScreen.streak.frozenToday')}</p> : null}
        {covered && freeze.streakInfo?.freezeBankRemaining != null
          ? <p role="status" className="k-lead">{t(freeze.streakInfo.lastFreezeCoveredOrigin === 'automatic' ? 'progressScreen.streak.automaticCovered' : 'progressScreen.streak.covered', { date: formatStreakDate(covered, locale), count: freeze.streakInfo.freezeBankRemaining })}</p>
          : null}
        {bankFull ? <p className="k-lead">{t('progressScreen.streak.bankFull', { count: freeze.maxStreakFreezesAccumulated })}</p> : null}
        <fieldset aria-label={t('progressScreen.streak.legend')} className="min-w-0 flex flex-wrap gap-x-6">
          {([['k-on', 'active'], ['k-ice', 'frozen'], ['', 'missed']] as const).map(([cls, name]) => (
            <span key={name} className="k-keyed"><span className="k-strip"><i className={cls || undefined} /></span>{t(`progressScreen.streak.${name}`)}</span>
          ))}
        </fieldset>
      </div>
    </Sheet>
  )
}

function Figures({ streak, available }: Readonly<{ streak: StreakScreen; available: boolean }>) {
  const t = useTranslations()
  const { freeze, longest, current } = streak
  if (!available) {
    return <Facts><Fact value={String(longest)} label={t('progressScreen.streak.longest')} /><Fact value={t(getStreakTierLabelKey(current))} label={t('streakDisplay.detail.tierTileLabel')} /></Facts>
  }
  return (
    <Facts>
      <Fact value={String(longest)} label={t('progressScreen.streak.longest')} />
      <Fact value={String(freeze.streakFreezesAccumulated)} label={t('progressScreen.streak.freezes')} />
      <Fact value={String(freeze.freezesUsedThisMonth)} label={t('progressScreen.streak.used')} />
    </Facts>
  )
}

function Rows({ streak, countsNext, onLegend }: Readonly<{ streak: StreakScreen; countsNext: boolean; onLegend: () => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { freeze, timeZone } = streak
  const protectedDays = buildProtectedDayLabels(freeze.streakInfo?.recentFreezeDates ?? [], locale, freeze.isFrozenToday, timeZone ?? undefined)
  const next = Math.max(0, 7 - freeze.daysUntilNextFreeze)
  return (
    <>
    <SettingsGroup>
      <ListRow placement="column" textMode="label" readOnly title={t('progressScreen.streak.tier')} value={t(getStreakTierLabelKey(streak.current))} />
      <ListRow placement="column" textMode="label" readOnly title={t('progressScreen.streak.protectedDays')} value={protectedDays.length ? protectedDays.map((day) => day.dateLabel).join(', ') : t('progressScreen.streak.protectedEmpty')} />
      <ListRow placement="column" textMode="label" title={t('progressScreen.streak.legendTitle')} accessibilityLabel={t('progressScreen.streak.freezesCount', { banked: freeze.streakFreezesAccumulated, ceiling: freeze.maxStreakFreezesAccumulated })} onClick={onLegend} />
    </SettingsGroup>
    {countsNext ? <Caption>{t('progressScreen.streak.nextOf', { current: next, total: 7 })}</Caption> : null}
    </>
  )
}

function RepairAgain({ state, onOpen }: Readonly<{ state: ReturnType<typeof deriveStreakRepairState>; onOpen: () => void }>) {
  const t = useTranslations()
  if (!state.showGap || !state.canRepair) return null
  return <><div><PillButton onClick={onOpen}>{t('progressScreen.streak.repairFlow.repair')}</PillButton></div><div className="k-s16" /></>
}

interface GateInput {
  access: GamificationAccess
  streak: StreakScreen
  state: ReturnType<typeof deriveStreakRepairState>
  back: React.ReactNode
  later: boolean
  repaired: number | null
  onRepaired: (count: number | null) => void
  onLater: () => void
}

function StreakGateMoment({ input }: Readonly<{ input: GateInput }>) {
  const t = useTranslations()
  const { access, streak, state, back, later, repaired } = input
  const { freeze } = streak
  if (access.available && freeze.streakQuery.isError && !freeze.streakQuery.data) {
    return <MomentScreen announce="alert" top={back} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }} title={t('progressSun.errorTitle')} line={t('progressScreen.error')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={() => void freeze.streakQuery.refetch()} />} />
  }
  if (repaired !== null) {
    return <Paper tone="moment" className="flex min-h-0 flex-1 flex-col"><MomentScreen bar={false} scene={{ act: 'frost', options: { target: 'sky', thaw: true } }} paper="moment" title={t('progressSun.backTitle')} line={t('result.streak.repaired', { count: repaired })} ways={<PillButton onClick={() => input.onRepaired(null)}>{t('progressSun.seeStreak')}</PillButton>} /></Paper>
  }
  if (access.available && state.gapUnavailable && !later) {
    return <MomentScreen bar={false} top={back} scene={{ act: 'beside', options: { target: 'sky', name: 'plant', thing: 1.9, tall: 1.12, size: 1.2 } }} title={t('progressSun.newTitle')} max={42} line={t('progressScreen.streak.gapUnavailable')} ways={<><PillLink href="/">{t('result.seeToday')}</PillLink><PillButton variant="ghost" onClick={input.onLater}>{t('progressSun.seeStreak')}</PillButton></>} />
  }
  if (access.available && state.showGap && state.canRepair && !later) return <StreakMend state={state} repair={streak.repair} onDone={input.onRepaired} onLater={input.onLater} />
  return null
}

function streakGate(input: GateInput) {
  const { access, streak, state, later, repaired } = input
  const open = (access.available && ((streak.freeze.streakQuery.isError && !streak.freeze.streakQuery.data) || (!later && (state.gapUnavailable || (state.showGap && state.canRepair))))) || repaired !== null
  return open ? <StreakGateMoment input={input} /> : null
}

/** The streak: one large number, fourteen days and the freezes. A gap with a freeze to spend opens the repair first. */
export function StreakPage({ access }: Readonly<{ access: GamificationAccess }>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const router = useRouter()
  const wide = useWide()
  const streak = useStreakScreen(access)
  const [legend, setLegend] = useAccountScopedState(false)
  const [later, setLater] = useAccountScopedState(false)
  const [repaired, setRepaired] = useAccountScopedState<number | null>(null)
  const { freeze, current } = streak
  const back = <TopBar onBack={() => router.replace('/progress')} backLabel={t('progressScreen.back')} tools={<ShareCardButton />} />
  const plain = <TopBar onBack={() => router.replace('/progress')} backLabel={t('progressScreen.back')} />
  if (streak.loading) return <PageSkeleton shape="streak" top={plain} label={t('progressScreen.loading')} />
  const state = deriveStreakRepairState({ streak: freeze.streakInfo, freezesAvailable: freeze.freezesAvailable, banked: freeze.streakFreezesAccumulated, ceiling: freeze.maxStreakFreezesAccumulated, now: new Date(), accountTimeZone: streak.timeZone })
  const gate = streakGate({ access, streak, state, back: plain, later, repaired, onRepaired: setRepaired, onLater: () => { if (streak.repair.isError) streak.repair.reset(); setLater(true) } })
  if (gate) return gate
  if (!access.available) {
    return <MomentScreen bar={false} top={plain} scene={{ act: 'frost', options: { target: 'sky' } }} title={t('progressSun.lockTitle')} line={t('progressScreen.streak.lockedBody')} ways={<PillLink href={buildUpgradeHref('/progress')}>{t('progressScreen.streak.lockedAction')}</PillLink>}><Figures streak={streak} available={false} /></MomentScreen>
  }
  const line = freeze.streakInfo ? resolveStreakOrbitLine({ repair: state, banked: freeze.streakFreezesAccumulated, ceiling: freeze.maxStreakFreezesAccumulated, daysUntilNextFreeze: freeze.daysUntilNextFreeze }) : null
  const main = (
    <>
      <div data-scene="sky" style={{ height: 96 }} />
      <strong className="k-huge" data-scene="huge">{current}</strong>
      <div className="k-s8" />
      <BigTitle level={2} max={26}>{t('progressScreen.streak.currentLabel', { count: current }).replace(' ', '|')}</BigTitle>
      <div className="k-s28" />
      <DayStrip streak={streak} />
    </>
  )
  const unavailable = state.showGap && !state.canRepair && !state.gapUnavailable
  const rest = (
    <>
      <div className="k-s28" />
      <Figures streak={streak} available={access.available} />
      <div className="k-s28" />
      {line ? <Lead>{t(line.key, line.values)}</Lead> : null}
      {unavailable ? <Lead>{state.banked === 0 ? t('progressScreen.streak.repairEmpty') : state.bankFull ? t('progressScreen.streak.repairCapped', { needed: state.count, banked: state.banked }) : t('progressScreen.streak.repairPartial', { needed: state.count, banked: state.banked })}</Lead> : null}
      {line || unavailable ? <div className="k-s16" /> : null}
      <RepairAgain state={state} onOpen={() => setLater(false)} />
      <Rows streak={streak} countsNext={line?.key !== 'progressScreen.orbit.streak'} onLegend={() => setLegend(true)} />
      {legend ? <Legend streak={streak} bankFull={state.bankFull} onClose={() => setLegend(false)} /> : null}
    </>
  )
  return (
    <Paper tone="moment" className="flex min-h-0 flex-1 flex-col">
      <PageScreen top={back} talk scene={{ act: 'perch', options: { target: 'huge', x: 0.18, size: 1.05, dy: -0.1, room: 'sky', looks: [['strip', 0.5, 0.5, 13], ['huge', 0.2, 0.6], [0.2, 0.1]] } }} {...pageParts(wide, main, rest)} />
    </Paper>
  )
}
