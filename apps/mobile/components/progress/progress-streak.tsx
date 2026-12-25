import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import {
  buildProtectedDayLabels, buildStreakWeekDays, deriveStreakRepairState, extractBackendStatus, formatStreakDate, formatStreakRepairDates,
  getDateTimeFormat, getStreakRepairErrorMessageKey, getStreakTierLabelKey, resolveStreakOrbitLine,
} from '@orbit/shared/utils'
import { STREAK_FROZEN_SCENE } from '@orbit/shared/utils/streak-scenes'
import { BigTitle } from '@/components/kit/big-title'
import { Fact, Facts } from '@/components/kit/facts'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { Space } from '@/components/kit/space'
import { Paper, usePaperTokens } from '@/components/kit/paper'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, ErrorText, Lead } from '@/components/kit/words'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import { Sheet } from '@/components/ui/sheet'
import { useRepairStreak, useStreakFreeze } from '@/hooks/use-gamification'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { kitType } from '@/lib/theme'
import { RetryWay } from '@/components/kit/ways'
import type { GamificationAccess } from './progress-gamification-content'

function useStreakScreen({ account, available, gamification }: GamificationAccess) {
  const timeZone = account.profile?.timeZone ?? null
  const freeze = useStreakFreeze(account.profile, timeZone, available)
  const repair = useRepairStreak(timeZone)
  const current = freeze.streakInfo?.currentStreak ?? gamification.profile?.currentStreak ?? account.profile?.currentStreak ?? 0
  const longest = freeze.streakInfo?.longestStreak ?? gamification.profile?.longestStreak ?? account.profile?.longestStreak ?? 0
  return { timeZone, freeze, repair, current, longest, loading: available && !freeze.streakInfo && !freeze.streakQuery.isError }
}

type StreakScreen = ReturnType<typeof useStreakScreen>

function DayDot({ status, last = false }: Readonly<{ status: string; last?: boolean }>) {
  const tokens = usePaperTokens()
  const size = last ? 18 : 14
  const base = { width: size, height: size, borderRadius: size / 2 }
  if (last) return <View style={[base, { backgroundColor: '#33150A' }]} />
  if (status === 'frozen') return <View style={[base, { backgroundColor: '#CFE6FA', borderWidth: 4, borderColor: '#4F86C6' }]} />
  return <View style={[base, status === 'active' ? { backgroundColor: tokens.fg1 } : { borderWidth: 2, borderColor: tokens.trackEmpty }]} />
}

function DayStrip({ streak }: Readonly<{ streak: StreakScreen }>) {
  'use no memo' // WHY: React Compiler would cache the clock, so the strip would not move at midnight. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t, i18n } = useTranslation()
  const { freeze, current, timeZone } = streak
  const days = buildStreakWeekDays(freeze.streakInfo, current, freeze.isFrozenToday, new Date(), 14, timeZone ?? undefined, freeze.streakInfo?.firstEligibleDate)
  const words = { active: t('progressScreen.streak.active'), frozen: t('progressScreen.streak.frozen'), missed: t('progressScreen.streak.missed'), today: t('progressScreen.streak.today'), 'not-scheduled': t('calendar.dayCell.notScheduled') }
  return (
    <View accessible={false} accessibilityLabel={t('progressScreen.streak.stripWindow', { count: days.length })} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      {days.map((day, index) => {
        const date = getDateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(day.date)
        return <View key={day.dateStr} accessible accessibilityRole="image" accessibilityLabel={`${date}, ${words[day.status]}`}><DayDot status={day.status} last={index === days.length - 1} /></View>
      })}
    </View>
  )
}

function LegendKeys() {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  return (
    <View accessibilityLabel={t('progressScreen.streak.legend')} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 }}>
      {(['active', 'frozen', 'missed'] as const).map((name) => (
        <View key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}>
          <DayDot status={name} />
          <Text style={[kitType.lead, { color: tokens.fg1 }]}>{t(`progressScreen.streak.${name}`)}</Text>
        </View>
      ))}
    </View>
  )
}

function Legend({ streak, bankFull, onClose }: Readonly<{ streak: StreakScreen; bankFull: boolean; onClose: () => void }>) {
  const { t, i18n } = useTranslation()
  const { freeze } = streak
  const covered = freeze.streakInfo?.lastFreezeCoveredDate
  return (
    <Sheet open title={t('progressScreen.streak.freezes')} scene={STREAK_FROZEN_SCENE} onClose={onClose}>
      <View style={{ gap: 12 }}>
        <Lead>{t('progressScreen.streak.freezeSummary', { ceiling: freeze.maxStreakFreezesAccumulated })}</Lead>
        {freeze.isFrozenToday ? <Lead>{t('progressScreen.streak.frozenToday')}</Lead> : null}
        {covered && freeze.streakInfo?.freezeBankRemaining != null ? <Lead>{t(freeze.streakInfo.lastFreezeCoveredOrigin === 'automatic' ? 'progressScreen.streak.automaticCovered' : 'progressScreen.streak.covered', { date: formatStreakDate(covered, i18n.language), count: freeze.streakInfo.freezeBankRemaining })}</Lead> : null}
        {bankFull ? <Lead>{t('progressScreen.streak.bankFull', { count: freeze.maxStreakFreezesAccumulated })}</Lead> : null}
        <LegendKeys />
      </View>
    </Sheet>
  )
}

function Figures({ streak, available }: Readonly<{ streak: StreakScreen; available: boolean }>) {
  const { t } = useTranslation()
  const { freeze, longest, current } = streak
  if (!available) return <Facts><Fact value={String(longest)} label={t('progressScreen.streak.longest')} /><Fact value={t(getStreakTierLabelKey(current))} label={t('streakDisplay.detail.tierTileLabel')} /></Facts>
  return (
    <Facts>
      <Fact value={String(longest)} label={t('progressScreen.streak.longest')} />
      <Fact value={String(freeze.streakFreezesAccumulated)} label={t('progressScreen.streak.freezes')} />
      <Fact value={String(freeze.freezesUsedThisMonth)} label={t('progressScreen.streak.used')} />
    </Facts>
  )
}

function Rows({ streak, countsNext, onLegend }: Readonly<{ streak: StreakScreen; countsNext: boolean; onLegend: () => void }>) {
  const { t, i18n } = useTranslation()
  const { freeze, timeZone } = streak
  const protectedDays = buildProtectedDayLabels(freeze.streakInfo?.recentFreezeDates ?? [], i18n.language, freeze.isFrozenToday, timeZone ?? undefined)
  return (
    <>
      <SettingsGroup>
        <ListRow placement="column" textMode="label" readOnly title={t('progressScreen.streak.tier')} value={t(getStreakTierLabelKey(streak.current))} />
        <ListRow placement="column" textMode="label" readOnly title={t('progressScreen.streak.protectedDays')} value={protectedDays.length ? protectedDays.map((day) => day.dateLabel).join(', ') : t('progressScreen.streak.protectedEmpty')} />
        <ListRow placement="column" textMode="label" title={t('progressScreen.streak.legendTitle')} accessibilityLabel={t('progressScreen.streak.freezesCount', { banked: freeze.streakFreezesAccumulated, ceiling: freeze.maxStreakFreezesAccumulated })} onClick={onLegend} />
      </SettingsGroup>
      {countsNext ? <Caption>{t('progressScreen.streak.nextOf', { current: Math.max(0, 7 - freeze.daysUntilNextFreeze), total: 7 })}</Caption> : null}
    </>
  )
}

function Mend({ state, streak, onDone, onLater }: Readonly<{ state: ReturnType<typeof deriveStreakRepairState>; streak: StreakScreen; onDone: (count: number) => void; onLater: () => void }>) {
  const { t, i18n } = useTranslation()
  const router = useRouter()
  const { repair } = streak
  const status = extractBackendStatus(repair.error)
  const repairNow = () => {
    if (repair.isPending) return
    repair.mutate(state.dates, { onSuccess: (info) => { captureGuidedFlowCompleted('streak_repair', 1, false); onDone(info.currentStreak) } })
  }
  return (
    <MomentScreen
      bar={false}
      top={<TopBar onBack={() => router.back()} backLabel={t('progressScreen.back')} />}
      scene={{ act: 'frost', options: { target: 'sky', thaw: true } }}
      title={t('progressScreen.streak.repairFlow.question', { count: state.count })}
      line={t('progressScreen.streak.repairFlow.line', { count: state.count, dates: formatStreakRepairDates(state.dates, i18n.language) })}
      ways={<><PillButton loading={repair.isPending} onClick={repairNow}>{t('progressScreen.streak.repairFlow.repair')}</PillButton><PillButton variant="ghost" onClick={onLater}>{t('progressScreen.streak.repairFlow.notNow')}</PillButton></>}
    >
      {repair.isError && status !== 409 ? <ErrorText>{t(getStreakRepairErrorMessageKey(status))}</ErrorText> : null}
    </MomentScreen>
  )
}

function RepairAgain({ state, onOpen }: Readonly<{ state: ReturnType<typeof deriveStreakRepairState>; onOpen: () => void }>) {
  const { t } = useTranslation()
  if (!state.showGap || !state.canRepair) return null
  return <><View style={{ alignItems: 'flex-start' }}><PillButton onPress={onOpen}>{t('progressScreen.streak.repairFlow.repair')}</PillButton></View><Space size="small" /></>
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
  const { t } = useTranslation()
  const router = useRouter()
  const { access, streak, state, back, later, repaired } = input
  const { freeze } = streak
  if (access.available && freeze.streakQuery.isError && !freeze.streakQuery.data) {
    return <MomentScreen announce="alert" top={back} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }} title={t('progressSun.errorTitle')} line={t('progressScreen.error')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={() => void freeze.streakQuery.refetch()} />} />
  }
  if (repaired !== null) {
    return <Paper tone="moment" style={{ flex: 1 }}><MomentScreen bar={false} scene={{ act: 'frost', options: { target: 'sky', thaw: true } }} paper="moment" title={t('progressSun.backTitle')} line={t('result.streak.repaired', { count: repaired })} ways={<PillButton onClick={() => input.onRepaired(null)}>{t('progressSun.seeStreak')}</PillButton>} /></Paper>
  }
  if (access.available && state.gapUnavailable && !later) {
    // eslint-disable-next-line local/max-button-words -- the drawing words this action "View today's habits"
    return <MomentScreen bar={false} top={back} scene={{ act: 'beside', options: { target: 'sky', name: 'plant', thing: 1.9, tall: 1.12, size: 1.2 } }} title={t('progressSun.newTitle')} max={42} line={t('progressScreen.streak.gapUnavailable')} ways={<><PillButton onClick={() => router.navigate('/(tabs)')}>{t('result.seeToday')}</PillButton><PillButton variant="ghost" onClick={input.onLater}>{t('progressSun.seeStreak')}</PillButton></>} />
  }
  if (access.available && state.showGap && state.canRepair && !later) return <Mend state={state} streak={streak} onDone={input.onRepaired} onLater={input.onLater} />
  return null
}

function streakGate(input: GateInput) {
  const { access, streak, state, later, repaired } = input
  const open = (access.available && ((streak.freeze.streakQuery.isError && !streak.freeze.streakQuery.data) || (!later && (state.gapUnavailable || (state.showGap && state.canRepair))))) || repaired !== null
  return open ? <StreakGateMoment input={input} /> : null
}

function DayCount({ value }: Readonly<{ value: number }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('huge')
  return <View ref={anchor} collapsable={false}><Text accessibilityRole="header" style={[kitType.huge, { color: tokens.fg1 }]}>{value}</Text></View>
}

/** The streak: one large number, fourteen days and the freezes. A gap with a freeze to spend opens the repair first. */
export function StreakPage({ access }: Readonly<{ access: GamificationAccess }>) {
  'use no memo' // WHY: React Compiler would cache the clock, so the repair state would not change when time passes. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const router = useRouter()
  const sky = useSceneAnchor('sky')
  const streak = useStreakScreen(access)
  const [legend, setLegend] = useAccountScopedState(false)
  const [later, setLater] = useAccountScopedState(false)
  const [repaired, setRepaired] = useAccountScopedState<number | null>(null)
  const { freeze, current } = streak
  const back = <TopBar onBack={() => router.back()} backLabel={t('progressScreen.back')} tools={<ShareCardEntryButton variant="button" />} />
  const plain = <TopBar onBack={() => router.back()} backLabel={t('progressScreen.back')} />
  if (streak.loading) return <PageSkeleton shape="streak" top={plain} label={t('progressScreen.loading')} />
  const state = deriveStreakRepairState({ streak: freeze.streakInfo, freezesAvailable: freeze.freezesAvailable, banked: freeze.streakFreezesAccumulated, ceiling: freeze.maxStreakFreezesAccumulated, now: new Date(), accountTimeZone: streak.timeZone })
  const gate = streakGate({ access, streak, state, back: plain, later, repaired, onRepaired: setRepaired, onLater: () => { if (streak.repair.isError) streak.repair.reset(); setLater(true) } })
  if (gate) return gate
  if (!access.available) {
    return <MomentScreen bar={false} top={plain} scene={{ act: 'frost', options: { target: 'sky' } }} title={t('progressSun.lockTitle')} line={t('progressScreen.streak.lockedBody')} ways={<PillButton onClick={() => router.push('/upgrade')}>{t('progressScreen.streak.lockedAction')}</PillButton>}><Figures streak={streak} available={false} /></MomentScreen>
  }
  const line = freeze.streakInfo ? resolveStreakOrbitLine({ repair: state, banked: freeze.streakFreezesAccumulated, ceiling: freeze.maxStreakFreezesAccumulated, daysUntilNextFreeze: freeze.daysUntilNextFreeze }) : null
  const unavailable = state.showGap && !state.canRepair && !state.gapUnavailable
  const repairWords = state.banked === 0 ? t('progressScreen.streak.repairEmpty') : state.bankFull ? t('progressScreen.streak.repairCapped', { needed: state.count, banked: state.banked }) : t('progressScreen.streak.repairPartial', { needed: state.count, banked: state.banked })
  return (
    <Paper tone="moment" style={{ flex: 1 }}>
      <PageScreen paper="moment" top={back} talk scene={{ act: 'perch', options: { target: 'huge', x: 0.18, size: 1.05, dy: -0.1, room: 'sky', looks: [['huge', 0.2, 0.6], [0.2, 0.1]] } }}>
        <View ref={sky} collapsable={false} style={{ height: 96 }} />
        <DayCount value={current} />
        <Space size="near" />
        <BigTitle level={2} max={26}>{t('progressScreen.streak.currentLabel', { count: current }).replace(' ', '|')}</BigTitle>
        <Space size="medium" />
        <DayStrip streak={streak} />
        <Space size="medium" />
        <Figures streak={streak} available={access.available} />
        <Space size="medium" />
        {line ? <Lead>{t(line.key, line.values)}</Lead> : null}
        {unavailable ? <Lead>{repairWords}</Lead> : null}
        {line || unavailable ? <Space size="small" /> : null}
        <RepairAgain state={state} onOpen={() => setLater(false)} />
        <Rows streak={streak} countsNext={line?.key !== 'progressScreen.orbit.streak'} onLegend={() => setLegend(true)} />
        {legend ? <Legend streak={streak} bankFull={state.bankFull} onClose={() => setLegend(false)} /> : null}
      </PageScreen>
    </Paper>
  )
}
