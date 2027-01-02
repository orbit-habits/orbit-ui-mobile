'use client'

import { useDateSwipe } from '@/hooks/use-date-swipe'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { getAllDoneOnDate, getOpenReturn, getTodayBoundary, hasOpenHabitOnDate, isHabitDoneForRange, resolveHabitDetailRouteDate, type ReturningInterval } from '@orbit/shared/utils'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import type { TodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { Profile } from '@orbit/shared/types/profile'
import { profileKeys } from '@orbit/shared/query'
import { PillButton } from '@/components/ui/pill-button'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { useHabitCountLoaded } from '@/hooks/use-habit-queries'
import { useUIPreferencesReadiness, useUIStore } from '@/stores/ui-store'
import type { ActiveView, TodayLayout } from '@orbit/shared/stores'
import { PageSkeleton, PICK_SKY_HEIGHT } from '@/components/kit/page-skeleton'
import { createDayScene, DayScene } from '@/components/today/day-scene'
import { TodayAi } from '@/components/today/today-ai'
import { FirstSteps } from '@/components/today/first-steps'
import { TodayDone } from '@/components/today/today-done'
import { ListFilter, ListFilterLoading, SelectTop, TodayDayRow, TodayDayRowLoading, TodayTop } from '@/components/today/today-top'
import { PreloadedProfileContext, useProfile } from '@/hooks/use-profile'
import { useShowGeneralOnToday } from '@/hooks/use-show-general-on-today'
import { useHeldAccountSeed, useRevalidateRouterSeed } from '@/hooks/use-router-seed'
import { RetryWay } from '@/components/kit/ways'
import { useOffline } from '@/hooks/use-offline'
import { onDemand } from '@/lib/on-demand'
import type { TodayInitialHabits } from './today-initial-data'
import { useTodayPage, type TodayView } from './use-today-page'
import { boundaryKey, TodayHabitsPanel, TodayOrganizeTasks, TodayOverlays } from './today-page-view'

const { useModule: useReturnModule } = onDemand(() => import('@/components/today/today-returning'))

interface TodayPageClientProps {
  initialToday: string
  initialHabits: TodayInitialHabits | null
  initialProfile?: Profile | null
  seedAccountId?: string | null
}

export function TodayLoading() {
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  const day = resolveHabitDetailRouteDate(useSearchParams().get('date'))
  return <TodayWaiting view={activeView} day={day} dayRow={activeView === 'today'} select={false} top={<TodayTop value={activeView} onChange={setActiveView} />} />
}

function TodayLoadFailure({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  return <MomentScreen announce="alert" name={t('nav.today')} top={<TodayTop value={activeView} onChange={setActiveView} />} title={t('today.failTitle')} line={t(isOnline ? 'today.loadError' : 'offline.description')} scene={{ act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }} ways={<RetryWay label={t('common.retry')} onRetry={onRetry} />} />
}

function waitingShape(view: ActiveView, layout: TodayLayout, select: boolean) {
  if (select || (view === 'today' && layout === 'list')) return 'pick'
  return view === 'today' ? 'day' : 'list'
}

function TodayWaiting({ view, day, dayRow, select, top }: Readonly<{ view: ActiveView; day: string | null; dayRow: boolean; select: boolean; top: ReactNode }>) {
  const t = useTranslations()
  const layout = useUIStore((state) => state.todayLayout)
  const shape = waitingShape(view, layout, select)
  return <PageSkeleton name={t('nav.today')} shape={shape} label={t('common.loading')} scene={shape === 'list' ? { act: 'home' } : undefined} top={<>{top}{dayRow ? <TodayDayRowLoading day={day} /> : null}<ListFilterLoading layout={view === 'today' && !select ? layout : undefined} /></>} />
}

/** The props of the list menu, from the view of the page. */
export function todayMenuProps(view: TodayView, t: ReturnType<typeof useTranslations>): TodayDateControlProps {
  return {
    ...view.nav.dateNav,
    moreLabel: t('habits.listOptions'),
    menuHeading: t('common.options'),
    searchLabel: t('nav.search'),
    onSearch: () => {},
    selectLabel: view.isSelectMode ? t('common.cancel') : t('common.select'),
    collapseLabel: view.habitListAllCollapsed ? t('habits.expandAll') : t('habits.collapseAll'),
    allCollapsed: view.habitListAllCollapsed,
    refreshLabel: t('habits.refresh'),
    completedLabel: t('habits.showCompletedMenu'),
    showCompleted: view.showCompleted,
    isFetching: view.data.isFetching,
    nothingToSelect: view.activeView === 'today' ? !hasOpenHabitOnDate(view.data.habitsById, view.data.childrenByParent, view.nav.dateStr) : view.data.habitsById.size === 0,
    onToggleSelect: view.toggleSelectMode,
    onToggleCollapse: () => {
      if (view.habitListAllCollapsed) view.habitListRef.current?.expandAll()
      else view.habitListRef.current?.collapseAll()
    },
    onRefresh: () => void view.data.refetch(),
    onToggleCompleted: () => view.setShowCompleted(!view.showCompleted),
  }
}

export function TodayPageClient({
  initialToday,
  initialHabits,
  initialProfile,
  seedAccountId = null,
}: Readonly<TodayPageClientProps>) {
  const t = useTranslations()
  const seed = useHeldAccountSeed({ initialHabits, initialProfile }, seedAccountId)
  const preloadedProfile = seed?.initialProfile ?? undefined
  const accountHeldInitialHabits = seed?.initialHabits ?? null
  useRevalidateRouterSeed(profileKeys.detail(), preloadedProfile !== undefined)
  const { profile, isError, isFetching, refetch } = useProfile({
    initialData: preloadedProfile,
  })
  if (!profile) {
    return isError && !isFetching
      ? <><h1 className="sr-only" tabIndex={-1}>{t('nav.today')}</h1><TodayLoadFailure onRetry={() => void refetch()} /></>
      : <TodayLoading />
  }
  return <TodayPageContent initialToday={initialToday} initialHabits={accountHeldInitialHabits} preloadedProfile={preloadedProfile} />
}

function findReturning(view: TodayView, profile: Profile | undefined, state: Readonly<{ completedDay: boolean; answeredOn: string; hasHabits: boolean }>) {
  const onToday = view.activeView === 'today' && view.nav.dateStr === view.nav.today && !view.data.filters.frequencyUnit
  if (!onToday || view.isSelectMode || view.search.filtering || state.completedDay || !state.hasHabits) return null
  return getOpenReturn(profile, state.answeredOn)
}

function TodayReturning({ view, returning, profile, roots, top }: Readonly<{ view: TodayView; returning: ReturningInterval; profile: Profile | undefined; roots: readonly NormalizedHabit[]; top: ReactNode }>) {
  const ready = useUIPreferencesReadiness((state) => state.ready)
  const { module } = useReturnModule(true)
  if (!ready || !module) return <TodayWaiting view={view.activeView} day={view.nav.dateStr} dayRow={showsDayRow(view)} select={false} top={top} />
  return <module.TodayReturning nav={view.nav} habits={view.data.habitsById} returning={returning} profile={profile} roots={roots} top={top} />
}

/** The body of the page. The list keeps its place in the tree when a selection opens, so its rows are not built again. A selection and the list of Today have Orbit above the rows, in the same room. The room keeps one height, so the rows stay in place when the bar below changes to the tray of a selection. */
export function TodayBody({ pick, children }: Readonly<{ pick: boolean; children: ReactNode }>) {
  return <>{pick ? <div data-scene="sky" data-page-viewport="" data-today-pick-sky="" className="k-sky" style={{ height: PICK_SKY_HEIGHT }} /> : null}{children}</>
}

/** Today shows its habits as a list, with Orbit above them, when the person chose the list on this device. */
export function showsTodayList(view: Readonly<{ activeView: ActiveView }>, layout: TodayLayout) {
  return view.activeView === 'today' && layout === 'list'
}

/** The day row belongs to the Today view when no selection is open. */
export function showsDayRow(view: Readonly<{ activeView: ActiveView; isSelectMode: boolean }>) {
  return view.activeView === 'today' && !view.isSelectMode
}

/** The top line of the page: the views, or the selection. */
export function todayTopOf(view: ReturnType<typeof useTodayPage>, menu: TodayDateControlProps) {
  if (view.isSelectMode) return <SelectTop count={view.selectedHabitIds.size} allSelected={view.selection.allSelected} onClose={view.toggleSelectMode} onSelectAll={view.selection.selectAll} onDeselectAll={view.selection.deselectAll} />
  return <TodayTop value={view.activeView} onChange={view.changeView} menu={view.activeView === 'today' ? undefined : menu} />
}

function emptyWords(account: Readonly<{ isLoaded: boolean; count: number }>, view: TodayView): Readonly<{ title: string; line: string }> | null {
  if (view.isSelectMode || view.search.filtering || view.data.showLoadError || view.data.habitsById.size > 0) return null
  if (account.isLoaded && account.count === 0) return { title: 'habits.emptyState', line: 'habits.noHabitsBody' }
  return view.activeView === 'general' && !view.data.filters.frequencyUnit ? { title: 'habits.emptyGeneral', line: 'habits.emptyGeneralBody' } : null
}

function mayHaveNoHabitYet(countPending: boolean, profile: Profile | undefined) {
  return !profile || (countPending && !profile.hasCreatedFirstHabit)
}

function waitsForHabitsOrAccount({ data, isSelectMode, search }: TodayView, accountUnknown: boolean) {
  if (data.showLoadError || search.filtering) return false
  return !data.hasFetched || (accountUnknown && data.habitsById.size === 0 && !isSelectMode)
}

function TodayEmpty({ view, hasHabits, top, words, children }: Readonly<{ view: TodayView; hasHabits: boolean; top: ReactNode; words: Readonly<{ title: string; line: string }>; children: ReactNode }>) {
  const t = useTranslations()
  const create = () => view.setShowCreateModal(true)
  return (
    <MomentScreen name={t('nav.today')} top={top} title={t(words.title)} line={t(words.line)} talk scene={{ act: 'search', options: { size: 1.7 } }}
      ways={<><PillButton onClick={create}>{t('habits.createHabit')}</PillButton><PillButton variant="ghost" onClick={() => useUIStore.getState().setAiConversationOpen(true)}>{t('habits.askAi')}</PillButton></>}>
      <FirstSteps onCreate={create} onLog={hasHabits ? () => view.changeView('today') : create} />
      <div className="k-hidden-panel" hidden>{children}</div>
    </MomentScreen>
  )
}

function TodayHead({ view, roots, menu, hasProAccess, layout }: Readonly<{ view: TodayView; roots: readonly NormalizedHabit[]; menu: TodayDateControlProps; hasProAccess: boolean; layout: TodayLayout }>) {
  const t = useTranslations()
  const boundary = view.activeView === 'today' ? boundaryKey(getTodayBoundary(view.nav.dateStr, view.nav.today)) : null
  return (
    <>
      {showsDayRow(view) ? <TodayDayRow nav={view.nav.dateNav} done={roots.filter((habit) => isHabitDoneForRange(habit)).length} total={roots.length} menu={menu} /> : null}
      {boundary ? <p className="k-where k-note">{t(boundary)}</p> : null}
      <ListFilter field={view.search.field} layout={view.activeView === 'today' && !view.isSelectMode ? layout : undefined} />
      <TodayOrganizeTasks view={view} hasProAccess={hasProAccess} />
    </>
  )
}

function TodayDock({ view, completedDay, preloadedProfile }: Readonly<{ view: ReturnType<typeof useTodayPage>; completedDay: boolean; preloadedProfile?: Profile }>) {
  if (view.isSelectMode) return null
  return (
    <PreloadedProfileContext.Provider value={preloadedProfile}>
      <TodayAi
        today={view.nav.today}
        isTodaySelected={view.activeView === 'today' && view.nav.dateStr === view.nav.today}
        suppressed={completedDay || view.showCreateModal || view.listSurfaceOpen || !view.data.hasFetched || view.data.showLoadError}
      />
    </PreloadedProfileContext.Provider>
  )
}

function useDoneSeen(completedDay: boolean) {
  const [seen, setSeen] = useState(false)
  if (seen && !completedDay) setSeen(false)
  return [seen, () => setSeen(true)] as const
}

function TodayPageContent({ initialToday, initialHabits, preloadedProfile }: Readonly<{
  initialToday: string
  initialHabits: TodayInitialHabits | null
  preloadedProfile?: Profile
}>) {
  'use memo'
  const t = useTranslations()
  const layout = useUIStore((state) => state.todayLayout)
  const { profile: loadedProfile } = useProfile()
  const profile = loadedProfile ?? preloadedProfile
  const showGeneralOnToday = useShowGeneralOnToday(profile?.showGeneralOnToday)
  const view = useTodayPage(initialToday, initialHabits, showGeneralOnToday)
  const pick = view.isSelectMode || showsTodayList(view, layout)
  const accountCount = useHabitCountLoaded()
  const answeredOn = useUIStore((state) => state.returnAnsweredOn)
  const [dayScene] = useState(createDayScene)
  const [showDayScene] = useState(() => (scene: SceneSpec | null) => { dayScene.setState({ scene }) })
  const filtering = view.search.filtering
  const completedDay = !filtering && view.activeView === 'today' && !view.data.filters.frequencyUnit && view.nav.dateStr === view.nav.today &&
    getAllDoneOnDate(view.data.habitsById, view.data.childrenByParent, view.nav.dateStr).allDone
  const [doneSeen, seeDone] = useDoneSeen(completedDay || filtering)
  const roots = Array.from(view.data.habitsById.values()).filter((habit) => !habit.parentId)
  const menu = todayMenuProps(view, t)
  const top = todayTopOf(view, menu)

  const swipe = useDateSwipe({
    enabled: showsDayRow(view) && !view.listSurfaceOpen && !view.showCreateModal,
    onPrevious: view.nav.dateNav.onGoToPreviousDay,
    onNext: view.nav.dateNav.nextDisabled ? undefined : view.nav.goToNextDay,
  })
  const withSwipe = (screen: ReactNode) => <div className="contents" data-date-swipe="" {...swipe}>{screen}</div>
  if (waitsForHabitsOrAccount(view, mayHaveNoHabitYet(accountCount.isPending, profile))) return withSwipe(<TodayWaiting view={view.activeView} day={view.nav.dateStr} dayRow={showsDayRow(view)} select={view.isSelectMode} top={top} />)
  const empty = emptyWords(accountCount, view)
  const body = (
    <>
      <TodayHabitsPanel view={view} steps={!empty} layout={layout} onDialScene={showDayScene} />
      <TodayOverlays view={view} />
    </>
  )
  const returning = findReturning(view, profile, { completedDay, answeredOn, hasHabits: roots.length > 0 })
  if (returning) return <TodayReturning view={view} returning={returning} profile={profile} roots={roots} top={top} />
  if (empty) return withSwipe(<TodayEmpty view={view} hasHabits={accountCount.count > 0} top={top} words={empty}>{body}</TodayEmpty>)
  if (completedDay && !doneSeen && !view.isSelectMode) {
    return withSwipe(<TodayDone top={top} onTomorrow={view.nav.dateNav.nextDisabled ? undefined : view.nav.goToNextDay} onDay={() => { view.seeDay(); seeDone() }}>{body}</TodayDone>)
  }
  return withSwipe(
    <PageScreen name={t('nav.today')} fill top={top} sceneSlot={<DayScene store={dayScene} pick={pick} />}
      dock={<TodayDock view={view} completedDay={completedDay} preloadedProfile={preloadedProfile} />}
      head={<TodayHead view={view} roots={roots} menu={menu} hasProAccess={Boolean(profile?.hasProAccess)} layout={layout} />}>
      <TodayBody pick={pick}>{body}</TodayBody>
    </PageScreen>
  )
}
