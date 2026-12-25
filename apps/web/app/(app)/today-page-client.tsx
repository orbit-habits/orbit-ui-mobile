'use client'

import type { ReactNode } from 'react'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getAllDoneOnDate, getReturningInterval, getTodayBoundary, hasOpenHabitOnDate, isHabitDoneForRange } from '@orbit/shared/utils'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import type { TodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { Profile } from '@orbit/shared/types/profile'
import { profileKeys } from '@orbit/shared/query'
import { ErrorState } from '@/components/ui/error-state'
import { PillButton } from '@/components/ui/pill-button'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { useHabitCountLoaded } from '@/hooks/use-habit-queries'
import { useUIStore } from '@/stores/ui-store'
import type { ActiveView } from '@orbit/shared/stores'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TodayAstra } from '@/components/today/today-astra'
import { FirstSteps } from '@/components/today/first-steps'
import { TodayDone } from '@/components/today/today-done'
import { TodayReturn } from '@/components/today/today-return'
import { useOpenHabit } from '@/hooks/use-open-habit'
import { ListFilter, ListFilterLoading, SelectTop, TodayDayRow, TodayDayRowLoading, TodayTop } from '@/components/today/today-top'
import { PreloadedProfileContext, useProfile } from '@/hooks/use-profile'
import { useHeldAccountSeed, useRevalidateRouterSeed } from '@/hooks/use-router-seed'
import { RetryWay } from '@/components/kit/ways'
import { useOffline } from '@/hooks/use-offline'
import { isHabitViewFiltering } from '@orbit/shared/hooks'
import type { TodayInitialHabits } from './today-initial-data'
import { useTodayPage, type TodayView } from './use-today-page'
import { boundaryKey, TodayHabitsPanel, TodayOverlays } from './today-page-view'

interface TodayPageClientProps {
  initialToday: string
  initialHabits: TodayInitialHabits | null
  initialProfile?: Profile | null
  seedAccountId?: string | null
}

export function TodayLoading() {
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  return <TodayWaiting view={activeView} dayRow={activeView === 'today'} top={<TodayTop value={activeView} onChange={setActiveView} />} />
}

function TodayLoadFailure({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  if (!isOnline) return <ErrorState fullSurface message={t('common.error')} action={<RetryWay label={t('common.retry')} onRetry={onRetry} />} />
  return <MomentScreen announce="alert" name={t('nav.today')} top={<TodayTop value={activeView} onChange={setActiveView} />} title={t('today.failTitle')} line={t('today.loadError')} scene={{ act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }} ways={<RetryWay label={t('common.retry')} onRetry={onRetry} />} />
}

function TodayWaiting({ view, dayRow, top }: Readonly<{ view: ActiveView; dayRow: boolean; top: ReactNode }>) {
  const t = useTranslations()
  const today = view === 'today'
  return <PageSkeleton name={t('nav.today')} shape={today ? 'day' : 'list'} label={t('common.loading')} scene={today ? undefined : { act: 'home' }} top={<>{top}{dayRow ? <TodayDayRowLoading /> : null}<ListFilterLoading /></>} />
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

function findReturning(view: TodayView, profile: Profile | undefined, state: Readonly<{ completedDay: boolean; daySeen: boolean; hasHabits: boolean }>) {
  const onToday = view.activeView === 'today' && view.nav.dateStr === view.nav.today && !view.data.filters.frequencyUnit
  if (!onToday || view.isSelectMode || isHabitViewFiltering(view.search) || state.completedDay || state.daySeen || !state.hasHabits) return null
  return getReturningInterval(profile?.lastCompletionDate, profile?.timeZone)
}

function returnLine(returning: NonNullable<ReturnType<typeof getReturningInterval>>, t: ReturnType<typeof useTranslations>): string {
  return returning.kind === 'elapsed' ? t('todayAstra.returningElapsed', { days: returning.days }) : t('todayAstra.returningBounded')
}

const PICK_SCENE: SceneSpec = { act: 'guide', options: { target: 'sky', size: 1.6 } }

function pageScene(select: boolean, dial: SceneSpec | null): SceneSpec {
  if (select) return PICK_SCENE
  return dial ?? { act: 'home' }
}

function SelectBody({ children }: Readonly<{ children: ReactNode }>) {
  return <><div data-scene="sky" data-page-viewport="" className="k-sky k-grow" style={{ minHeight: 'clamp(96px, 22vh, 170px)' }} />{children}</>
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
  if (view.isSelectMode || isHabitViewFiltering(view.search) || view.data.showLoadError || view.data.habitsById.size > 0) return null
  if (account.isLoaded && account.count === 0) return { title: 'habits.emptyState', line: 'habits.noHabitsBody' }
  return view.activeView === 'general' && !view.data.filters.frequencyUnit ? { title: 'habits.emptyGeneral', line: 'habits.emptyGeneralBody' } : null
}

function mayHaveNoHabitYet(countPending: boolean, profile: Profile | undefined) {
  return !profile || (countPending && !profile.hasCreatedFirstHabit)
}

function waitsForHabitsOrAccount({ data, isSelectMode, search }: TodayView, accountUnknown: boolean) {
  if (data.showLoadError || isHabitViewFiltering(search)) return false
  return !data.hasFetched || (accountUnknown && data.habitsById.size === 0 && !isSelectMode)
}

function TodayEmpty({ view, hasHabits, top, words, children }: Readonly<{ view: TodayView; hasHabits: boolean; top: ReactNode; words: Readonly<{ title: string; line: string }>; children: ReactNode }>) {
  const t = useTranslations()
  const create = () => view.setShowCreateModal(true)
  return (
    <MomentScreen name={t('nav.today')} top={top} title={t(words.title)} line={t(words.line)} talk scene={{ act: 'search', options: { size: 1.7 } }}
      ways={<><PillButton onClick={create}>{t('habits.createHabit')}</PillButton><PillButton variant="ghost" onClick={() => useUIStore.getState().setAstraConversationOpen(true)}>{t('habits.askAstra')}</PillButton></>}>
      <FirstSteps onCreate={create} onLog={hasHabits ? () => view.changeView('today') : create} />
      <div className="k-hidden-panel" hidden>{children}</div>
    </MomentScreen>
  )
}

function TodayHead({ view, roots, menu }: Readonly<{ view: TodayView; roots: readonly NormalizedHabit[]; menu: TodayDateControlProps }>) {
  const t = useTranslations()
  const boundary = view.activeView === 'today' ? boundaryKey(getTodayBoundary(view.nav.dateStr, view.nav.today)) : null
  return (
    <>
      {showsDayRow(view) ? <TodayDayRow nav={view.nav.dateNav} done={roots.filter((habit) => isHabitDoneForRange(habit)).length} total={roots.length} menu={menu} /> : null}
      {boundary ? <p className="k-where k-note">{t(boundary)}</p> : null}
      <ListFilter text={view.search.text} onText={view.search.changeText} onClear={view.search.clear} />
    </>
  )
}

function TodayDock({ view, completedDay, preloadedProfile }: Readonly<{ view: ReturnType<typeof useTodayPage>; completedDay: boolean; preloadedProfile?: Profile }>) {
  if (view.isSelectMode) return null
  return (
    <PreloadedProfileContext.Provider value={preloadedProfile}>
      <TodayAstra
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
  const view = useTodayPage(initialToday, initialHabits)
  const router = useRouter()
  const openHabit = useOpenHabit()
  const { profile: loadedProfile } = useProfile()
  const profile = loadedProfile ?? preloadedProfile
  const accountCount = useHabitCountLoaded()
  const [daySeen, setDaySeen] = useState(false)
  const [dialScene, setDialScene] = useState<SceneSpec | null>(null)
  const filtering = isHabitViewFiltering(view.search)
  const completedDay = !filtering && view.activeView === 'today' && !view.data.filters.frequencyUnit && view.nav.dateStr === view.nav.today &&
    getAllDoneOnDate(view.data.habitsById, view.data.childrenByParent, view.nav.dateStr).allDone
  const [doneSeen, seeDone] = useDoneSeen(completedDay || filtering)
  const roots = Array.from(view.data.habitsById.values()).filter((habit) => !habit.parentId)
  const menu = todayMenuProps(view, t)
  const top = todayTopOf(view, menu)

  if (waitsForHabitsOrAccount(view, mayHaveNoHabitYet(accountCount.isPending, profile))) return <TodayWaiting view={view.activeView} dayRow={showsDayRow(view)} top={top} />
  const empty = emptyWords(accountCount, view)
  const body = (
    <>
      <TodayHabitsPanel view={view} steps={!empty} onDialScene={setDialScene} />
      <TodayOverlays view={view} />
    </>
  )
  const returning = findReturning(view, profile, { completedDay, daySeen, hasHabits: roots.length > 0 })
  if (returning) {
    return <TodayReturn top={top} line={returnLine(returning, t)} habits={roots} onOpen={(id) => openHabit(id, view.nav.dateStr, true)} onProgress={() => router.push('/progress')} onDay={() => setDaySeen(true)} />
  }
  if (empty) return <TodayEmpty view={view} hasHabits={accountCount.count > 0} top={top} words={empty}>{body}</TodayEmpty>
  if (completedDay && !doneSeen && !view.isSelectMode) {
    return <TodayDone top={top} onTomorrow={view.nav.dateNav.nextDisabled ? undefined : view.nav.goToNextDay} onDay={() => { view.setShowCompleted(true); seeDone() }}>{body}</TodayDone>
  }
  return (
    <PageScreen name={t('nav.today')} fill top={top} talk scene={pageScene(view.isSelectMode, dialScene)}
      dock={<TodayDock view={view} completedDay={completedDay} preloadedProfile={preloadedProfile} />}
      head={<TodayHead view={view} roots={roots} menu={menu} />}>
      {view.isSelectMode ? <SelectBody>{body}</SelectBody> : body}
    </PageScreen>
  )
}
