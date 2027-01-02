import { DateSwipe } from '@/components/kit/date-swipe'
import { habitViewQueryOptions } from '@orbit/shared/utils/habit-list-pagination-core'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { TFunction } from 'i18next'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { useSceneAnchor, useSceneMoved } from '@/components/kit/scene-slot'
import { useScreen } from '@/components/kit/use-screen'
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useShellScrollToTopSlot } from '@/components/shell/shell-scroll-to-top-slot'
import { ScrollToTopButton } from '@/components/ui/scroll-to-top-button'
import { getAllDoneOnDate, getOpenReturn, getReturnBacklog, getTodayBoundary, hasOpenHabitOnDate, isHabitDoneForRange, shouldShowOrganizeTodayTasks, showsCompletedHabits, showsCompletedOnView, updateScrollToTopState, resolveHabitDetailRouteDate, EMPTY_HABITS_BY_ID, type HabitFlowStepKey, type ReturningInterval } from '@orbit/shared/utils'
import { getOrbitRest } from '@orbit/shared/chat'
import type { HabitsFilter, NormalizedHabit } from '@orbit/shared/types/habit'
import { useHabitCountLoaded, useHabits } from '@/hooks/use-habit-queries'
import { useUIPreferencesReadiness, useUIStore } from '@/stores/ui-store'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { HabitList, type HabitListHandle } from '@/components/habit-list'
import { useOpenHabit } from '@/hooks/use-open-habit'
import { SelectionTray } from '@/components/habits/selection-tray'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import type { ActiveView, TodayLayout } from '@orbit/shared/stores'
import { buildTodayFilters } from './today-model'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { GrowScroll } from '@/components/kit/page-scroll'
import { PageSkeleton, pickSkyHeight } from '@/components/kit/page-skeleton'
import { ToolPill } from '@/components/kit/tool-pill'
import { SelectTop } from '@/components/today/select-top'
import { PillButton } from '@/components/ui/pill-button'
import { ListTree } from '@/components/ui/icons'
import { ProBadge } from '@/components/ui/pro-badge'
import { useOptionalShellChat } from '@/components/chat/chat-composer-context'
import { buildUpgradeHref } from '@/lib/upgrade-route'
import { ListFilter, ListFilterLoading, TodayDayRow, TodayDayRowLoading, TodayListMenu, TodayTop } from '@/components/today/today-top'
import { useHabitViewSearch } from '@/hooks/use-habit-view-search'
import { useOverlayBack } from '@/hooks/use-overlay-back'
import { ScreenReaderHeading } from '@/components/ui/screen-reader-heading'
import { TodayModals } from '@/components/today/today-modals'
import { useTodayDate } from './use-today-date'
import { useTodaySelection } from './use-today-selection'
import { useShellComposerSlot } from '@/components/shell/shell-composer-slot'
import { FirstSteps } from '@/components/today/first-steps'
import { TodayAi } from '@/components/today/today-ai'
import { TodayReturn } from '@/components/today/today-return'
import { TodayReturnOffer } from '@/components/today/today-return-offer'
import { useTodayMotion } from './use-today-motion'
import { useFirstUseNotifications } from '@/hooks/use-first-use-notifications'
import { useProfile } from '@/hooks/use-profile'
import { useOffline } from '@/hooks/use-offline'

import { useAccountId } from '@/lib/account-scope'
import { useRootScrollToTop } from '@/components/shell/root-scroll-context'
import { useShowGeneralOnToday } from '@/hooks/use-show-general-on-today'
import { RetryWay } from '@/components/kit/ways'
import { useAuthStore } from '@/stores/auth-store'

function getBoundaryMessageKey(
  boundary: ReturnType<typeof getTodayBoundary>,
  view: ActiveView,
): 'habits.todayBoundary.lastLoggable' | 'habits.todayBoundary.readOnly' | 'habits.todayBoundary.future' | null {
  if (view !== 'today') return null
  if (boundary === 'last-loggable') return 'habits.todayBoundary.lastLoggable'
  if (boundary === 'read-only') return 'habits.todayBoundary.readOnly'
  if (boundary === 'future') return 'habits.todayBoundary.future'
  return null
}

function todaySwipe(date: ReturnType<typeof useTodayDate>, view: ActiveView, selecting: boolean, surfaceOpen: boolean, editing: boolean) {
  return {
    enabled: view === 'today' && !selecting && !surfaceOpen && !editing,
    onPrevious: date.goToPreviousDay,
    onNext: getSeeUpcomingAction(view, date.nextDisabled, date.goToNextDay),
  }
}

function getSeeUpcomingAction(view: ActiveView, nextDisabled: boolean, goToNextDay: () => void) {
  return view === 'today' && !nextDisabled ? goToNextDay : undefined
}

function TodayLoading() {
  const { t } = useTranslation()
  const router = useRouter()
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  const { date } = useLocalSearchParams<{ date?: string | string[] }>()
  const day = resolveHabitDetailRouteDate(Array.isArray(date) ? date[0] : date)
  return <TodayWaiting view={activeView} day={day} dayRow={activeView === 'today'} select={false} label={t('profile.loading')} top={<TodayTop view={activeView} onChangeView={setActiveView} onSearch={() => router.push('/search')} />} />
}

function waitingShape(view: ActiveView, layout: TodayLayout, select: boolean) {
  if (select || (view === 'today' && layout === 'list')) return 'pick'
  return view === 'today' ? 'day' : 'list'
}

function TodayWaiting({ view, day, dayRow, select, label, top }: Readonly<{ view: ActiveView; day: string | null; dayRow: boolean; select: boolean; label: string; top: ReactNode }>) {
  const layout = useUIStore((state) => state.todayLayout)
  const shape = waitingShape(view, layout, select)
  return <PageSkeleton shape={shape} label={label} scene={shape === 'list' ? { act: 'home' } : undefined} top={<>{top}{dayRow ? <TodayDayRowLoading day={day} /> : null}<ListFilterLoading layout={view === 'today' && !select ? layout : undefined} /></>} />
}

function TodayLoadFailure({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { t } = useTranslation()
  const { isOnline } = useOffline()
  const router = useRouter()
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  const top = <TodayTop view={activeView} onChangeView={setActiveView} onSearch={() => router.push('/search')} />
  return <MomentScreen announce="alert" top={top} title={t('today.failTitle')} line={t(isOnline ? 'today.loadError' : 'offline.description')} scene={{ act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }} ways={<RetryWay label={t('common.retry')} onRetry={onRetry} />} />
}

export default function TodayScreen() {
  const { t } = useTranslation()
  const { profile, isError, isFetching, refetch } = useProfile()
  const hydrating = useAuthStore((state) => state.profileHydrating)
  useFirstUseNotifications(profile)
  if (!profile) {
    return isError && !isFetching && !hydrating
      ? <><ScreenReaderHeading title={t('nav.today')} /><TodayLoadFailure onRetry={() => void refetch()} /></>
      : <><ScreenReaderHeading title={t('nav.today')} /><TodayLoading /></>
  }
  return <TodayScreenContent />
}

function useScrollVisibility(viewportHeight: { current: number }) {
  const scrollState = useRef({ offset: 0, visible: false })
  const scrollVisibility = useMemo(() => {
    const listeners = new Set<() => void>()
    return {
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      getSnapshot: () => scrollState.current.visible,
      update: (offset: number) => {
        const previous = scrollState.current
        const next = updateScrollToTopState(previous, offset, viewportHeight.current)
        scrollState.current = next
        if (next.visible !== previous.visible) listeners.forEach((listener) => listener())
      },
    }
  }, [viewportHeight])
  return scrollVisibility
}

function useDoneSeen(completedDay: boolean) {
  const [seen, setSeen] = useState(false)
  if (seen && !completedDay) setSeen(false)
  return [seen, () => setSeen(true)] as const
}

function TodayReturning({ returning, today, habits, topLevel, top }: Readonly<{ returning: ReturningInterval; today: string; habits: Iterable<NormalizedHabit>; topLevel: NormalizedHabit[]; top: ReactNode }>) {
  const { t } = useTranslation()
  const router = useRouter()
  const openHabit = useOpenHabit()
  const { isOnline } = useOffline()
  const { profile } = useProfile()
  const ready = useUIPreferencesReadiness((state) => state.ready)
  if (!ready) return <TodayWaiting view="today" day={today} dayRow select={false} label={t('common.loading')} top={top} />
  const answer = () => useUIStore.getState().setReturnAnsweredOn(today)
  const backlog = getReturnBacklog(habits, { hasProAccess: profile?.hasProAccess === true, resting: Boolean(getOrbitRest({ isOnline, profile })) })
  if (backlog) return <TodayReturnOffer top={top} backlog={backlog} onAnswer={answer} />
  const line = returning.kind === 'elapsed' ? t('todayAi.returningElapsed', { days: returning.days }) : t('todayAi.returningBounded')
  return <TodayReturn top={top} line={line} habits={topLevel} onOpen={(id) => openHabit(id, today)} onProgress={() => router.navigate('/progress')} onDay={answer} />
}

function todayStateScreen({ t, top, view, isToday, isSelectMode, today, day, habits, topLevel, completedDay, doneSeen, empty, toNextDay, returningAllowed, answeredOn, profile, loading, onDone, onCreate, onLog }: Readonly<{
  t: TFunction
  top: ReactNode
  view: ActiveView
  isToday: boolean
  isSelectMode: boolean
  today: string
  day: string
  habits: Iterable<NormalizedHabit>
  topLevel: NormalizedHabit[]
  completedDay: boolean
  doneSeen: boolean
  empty: Readonly<{ title: string; line: string }> | null
  toNextDay: (() => void) | undefined
  returningAllowed: boolean
  answeredOn: string
  profile: { lastCompletionDate?: string | null; timeZone?: string | null } | undefined | null
  loading: boolean
  onDone: () => void
  onCreate: () => void
  onLog: () => void
}>): ReactNode {
  const returning = isToday && returningAllowed && !completedDay && !isSelectMode && topLevel.length > 0
    ? getOpenReturn(profile, answeredOn) : null
  if (returning) return <TodayReturning returning={returning} today={today} habits={habits} topLevel={topLevel} top={top} />
  if (loading) return <TodayWaiting view={view} day={day} dayRow={isToday && !isSelectMode} select={isSelectMode} label={t('common.loading')} top={top} />
  if (completedDay && !doneSeen && !isSelectMode) {
    return <MomentScreen paper="moment" top={top} title={t('today.done.title')} max={46} line={t('habits.allDoneHint')} scene={{ act: 'system', options: { party: true, size: 1.4 } }} talk
      ways={<>{toNextDay ? <PillButton variant="primary" onClick={toNextDay}>{t('habits.seeUpcoming')}</PillButton> : null}<PillButton variant="ghost" onClick={onDone}>{t('today.return.seeDay')}</PillButton></>} />
  }
  if (empty) {
    return <MomentScreen top={top} title={t(empty.title)} line={t(empty.line)} scene={{ act: 'search', options: { size: 1.7 } }} talk
      ways={<><PillButton variant="primary" onClick={onCreate}>{t('habits.createHabit')}</PillButton><PillButton variant="ghost" onClick={() => useUIStore.getState().setAiConversationOpen(true)}>{t('habits.askAi')}</PillButton></>}><FirstSteps onCreate={onCreate} onLog={onLog} /></MomentScreen>
  }
  return null
}

function isDayCompleted(view: ActiveView, frequencyUnit: unknown, date: { dateStr: string; today: string }, data: { habitsById: Map<string, NormalizedHabit>; childrenByParent: Map<string, string[]> } | undefined) {
  if (view !== 'today' || frequencyUnit || date.dateStr !== date.today || !data) return false
  return getAllDoneOnDate(data.habitsById, data.childrenByParent, date.dateStr).allDone
}

function emptyWords(account: Readonly<{ isLoaded: boolean; count: number }>, view: ActiveView, state: Readonly<{ select: boolean; loaded: boolean; size: number; filtered: boolean }>): Readonly<{ title: string; line: string }> | null {
  if (state.select || !state.loaded || state.size > 0) return null
  if (account.isLoaded && account.count === 0) return { title: 'habits.emptyState', line: 'habits.noHabitsBody' }
  return view === 'general' && !state.filtered ? { title: 'habits.emptyGeneral', line: 'habits.emptyGeneralBody' } : null
}

const SKY_SETTLE_MS = 500
const PICK_SCENE: SceneSpec = { act: 'guide', options: { target: 'sky', size: 1.6 } }

function todayLayoutState(isToday: boolean, isSelectMode: boolean, layout: TodayLayout) {
  if (!isToday) return { pick: isSelectMode, switchLayout: undefined }
  return { pick: isSelectMode || layout === 'list', switchLayout: isSelectMode ? undefined : layout }
}

function pickScene(pick: boolean): SceneSpec | undefined {
  return pick ? PICK_SCENE : undefined
}

function SelectSky({ show }: Readonly<{ show: boolean }>) {
  const anchor = useSceneAnchor('sky')
  const moved = useSceneMoved()
  const { height } = useScreen()
  useEffect(() => {
    if (!show) return
    const timer = setTimeout(() => moved?.(), SKY_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [moved, show])
  if (!show) return null
  return <View ref={anchor} collapsable={false} pointerEvents="none" onLayout={() => moved?.()} style={{ height: pickSkyHeight(height) }} />
}

function TodayDock({ hidden, today, isTodaySelected, suppressed }: Readonly<{ hidden: boolean; today: string; isTodaySelected: boolean; suppressed: boolean }>) {
  if (hidden) return null
  return (
    <View accessibilityRole="summary">
      <TodayAi today={today} isTodaySelected={isTodaySelected} suppressed={suppressed} />
    </View>
  )
}

function TodayNotices({ boundaryKey }: Readonly<{ boundaryKey: string | null }>) {
  const { t } = useTranslation()
  return boundaryKey ? <View style={styles.notice}><CapacityNotice message={t(boundaryKey)} /></View> : null
}

function TodayOrganizeTasks({ show, hasProAccess }: Readonly<{ show: boolean; hasProAccess: boolean }>) {
  const { t } = useTranslation()
  const router = useRouter()
  const chat = useOptionalShellChat()
  const { left, right } = useScreen()
  if (!show) return null
  const action = t('today.organizeTasks.action')
  const proLabel = t('common.proBadge')
  const handlePress = () => {
    if (!hasProAccess) {
      router.push(buildUpgradeHref('/'))
      return
    }
    useUIStore.getState().openAiConversationToRead()
    void chat?.sendMessage(t('today.organizeTasks.prompt'))
  }
  return (
    <View testID="today-organize-tasks" style={[styles.organize, { paddingLeft: left, paddingRight: right }]}>
      <ToolPill
        icon={ListTree}
        trailing={hasProAccess ? undefined : <ProBadge />}
        name={hasProAccess ? undefined : `${action}, ${proLabel}`}
        onPress={handlePress}
      >
        {action}
      </ToolPill>
    </View>
  )
}

function toggleCollapseAll(list: HabitListHandle | null, collapsed: boolean) {
  if (collapsed) list?.expandAll()
  else list?.collapseAll()
}

function focusNode(node: Text | null) {
  if (node) AccessibilityInfo.sendAccessibilityEvent(node, 'focus')
}

function parentIsGeneral(habit: NormalizedHabit | null, byId: ReadonlyMap<string, NormalizedHabit>) {
  if (!habit?.parentId) return null
  return byId.get(habit.parentId)?.isGeneral ?? null
}

function filterScope(accountId: string | null | undefined, view: ActiveView, dateStr: string) {
  return `${accountId ?? ''}:${view}:${view === 'today' ? dateStr : ''}`
}

function hasNothingToSelect(isToday: boolean, data: Readonly<{ habitsById: Map<string, NormalizedHabit>; childrenByParent: Map<string, string[]> }> | undefined, dateStr: string) {
  if (!data) return true
  return isToday ? !hasOpenHabitOnDate(data.habitsById, data.childrenByParent, dateStr) : data.habitsById.size === 0
}

function waitsForFirstHabits(query: Readonly<{ data: unknown; errorUpdateCount: number }>, state: Readonly<{ filtering: boolean; size: number; countPending: boolean; createdFirst: boolean; select: boolean }>) {
  if (state.filtering) return false
  if (query.data === undefined) return query.errorUpdateCount === 0
  return state.size === 0 && state.countPending && !state.createdFirst && !state.select
}

function ListSteps({ hidden, view, onTodayDate, onCreate, onShowToday }: Readonly<{ hidden: boolean; view: ActiveView; onTodayDate: boolean; onCreate: () => void; onShowToday: () => void }>) {
  if (hidden || (view === 'today' && !onTodayDate)) return null
  return <FirstSteps onCreate={onCreate} onLog={view === 'today' ? onCreate : onShowToday} />
}

function readOnlyReason(readOnly: boolean, t: TFunction) {
  return readOnly ? t('habits.todayBoundary.readOnly') : undefined
}

function TodayScreenContent() {
  const { t } = useTranslation()
  const router = useRouter()
  const openHabit = useOpenHabit()
  const date = useTodayDate()
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  useEffect(() => { if (date.pinnedDateStr) setActiveView('today') }, [date.pinnedDateStr, setActiveView])
  const accountId = useAccountId()
  const { profile } = useProfile()
  const answeredOn = useUIStore((state) => state.returnAnsweredOn)
  const actionDate = activeView === 'today' ? date.dateStr : date.today
  const showGeneralOnToday = useShowGeneralOnToday(profile?.showGeneralOnToday)
  const [editHabit, setEditHabit] = useState<NormalizedHabit | null>(null)
  const [editHabitOnSaved, setEditHabitOnSaved] = useState<(() => void | Promise<void>) | null>(null)
  const [editHabitStep, setEditHabitStep] = useState<HabitFlowStepKey | null>(null)
  const [allLoadedIds, setAllLoadedIds] = useState<Set<string> | null>(null)
  const [habitListAllCollapsed, setHabitListAllCollapsed] = useState(false)
  const [todayFocused, setTodayFocused] = useState(false)
  const [listSurfaceOpen, setListSurfaceOpen] = useState(false)
  const habitListRef = useRef<HabitListHandle>(null)
  const headingRef = useRef<Text>(null)
  const viewportHeight = useRef(0)
  const scrollVisibility = useScrollVisibility(viewportHeight)
  const scrollToTopVisible = useSyncExternalStore(scrollVisibility.subscribe, scrollVisibility.getSnapshot)
  const scrollToTop = useCallback((focusHeading = false) => {
    habitListRef.current?.scrollToOffset(0, false)
    if (focusHeading) focusNode(headingRef.current)
    scrollVisibility.update(0)
  }, [scrollVisibility])
  useRootScrollToTop('hoje', scrollToTop)
  useShellScrollToTopSlot(todayFocused && scrollToTopVisible, <ScrollToTopButton onPress={() => scrollToTop(true)} />)
  const [chosenShowCompleted, setChosenShowCompleted] = useState(false)
  const [completedDaySeen, setCompletedDaySeen] = useState(false)
  const showCompleted = showsCompletedOnView(activeView, chosenShowCompleted, completedDaySeen)
  const setShowCompleted = useCallback((value: boolean) => {
    setChosenShowCompleted(value)
    if (!value) setCompletedDaySeen(false)
  }, [])
  const isSelectMode = useUIStore((state) => state.isSelectMode)
  const todayLayout = useUIStore((state) => state.todayLayout)
  const frequencyUnit = useUIStore((state) => state.activeFilters.frequencyUnit ?? null)
  const selectedHabitIds = useUIStore((state) => state.selectedHabitIds)
  const showCreateModal = useUIStore((state) => state.showCreateModal)
  const setShowCreateModal = useUIStore((state) => state.setShowCreateModal)
  const accountHabitCount = useHabitCountLoaded()
  const search = useHabitViewSearch(filterScope(accountId, activeView, date.dateStr))
  const closeSearch = search.clear
  const { filtering } = search
  useOverlayBack(filtering, closeSearch)

  const filters = useMemo<HabitsFilter>(() => buildTodayFilters({
    view: activeView,
    dateStr: date.dateStr,
    isTodayDate: date.dateStr === date.today,
    searchQuery: search.query,
    selectedFrequency: frequencyUnit,
    selectedTagIds: [],
    showGeneralOnToday,
  }), [activeView, date.dateStr, date.today, frequencyUnit, search.query, showGeneralOnToday])
  const habitsQuery = useHabits(filters, habitViewQueryOptions(activeView, date.today))
  const habitsById = habitsQuery.data?.habitsById ?? EMPTY_HABITS_BY_ID
  const completedDay = !filtering && isDayCompleted(activeView, filters.frequencyUnit, date, habitsQuery.data)
  const [doneSeen, seeDone] = useDoneSeen(completedDay || filtering)
  const motion = useTodayMotion({
    filterMotionKey: date.dateStr,
  })
  const closeControlsMenu = useCallback(() => {}, [])
  const selection = useTodaySelection({
    selectedDateStr: actionDate,
    today: date.today,
    habitListRef,
    habitListAllLoadedIds: allLoadedIds,
    habitsById,
    closeControlsMenu,
  })
  const clearSelection = selection.clearSelection
  const changeView = useCallback((nextView: ActiveView) => {
    if (nextView !== 'today' && date.pinnedDateStr) router.replace('/(tabs)')
    clearSelection()
    closeSearch()
    setActiveView(nextView)
  }, [clearSelection, closeSearch, date.pinnedDateStr, router, setActiveView])
  useResetOnTodayReset(() => {
    closeSearch()
    setShowCompleted(false)
    setEditHabit(null)
    setEditHabitOnSaved(null)
    selection.setShowBulkDeleteConfirm(false)
    selection.setShowBulkSkipSheet(false)
  })
  const boundaryKey = getBoundaryMessageKey(getTodayBoundary(date.dateStr, date.today), activeView)

  useFocusEffect(
    useCallback(() => {
      setTodayFocused(true)
      return () => {
        clearSelection()
        setTodayFocused(false)
      }
    }, [clearSelection]),
  )
  useEffect(() => clearSelection, [accountId, clearSelection])

  useShellComposerSlot(
    motion.renderBulkActionBar && todayFocused,
    (
      <Animated.View style={motion.bulkBarAnimatedStyle}>
        <View>
          <SelectionTray
            count={selection.selectedCount}
            skippableCount={selection.skippableCount}
            onLog={selection.handleOpenBulkLog}
            onSkip={selection.handleOpenBulkSkip}
            onMove={() => habitListRef.current?.openBulkMove()}
            onDelete={selection.handleOpenBulkDelete}
            logLabel={t('habits.bulkLogConfirm')}
            skipLabel={t('habits.actions.skip')}
            moveLabel={t('habits.moveParent.confirm')}
            deleteLabel={t('common.delete')}
            completionReadOnly={selection.completionReadOnly}
            completionReason={readOnlyReason(selection.completionReadOnly, t)}
          />
        </View>
      </Animated.View>
    ),
  )

  const topLevel = useMemo(() => [...habitsById.values()].filter((habit) => !habit.parentId), [habitsById])
  const progress = useMemo(() => ({ done: topLevel.filter((habit) => isHabitDoneForRange(habit)).length, total: topLevel.length }), [topLevel])
  const isToday = activeView === 'today'
  const { pick, switchLayout } = todayLayoutState(isToday, isSelectMode, todayLayout)
  const canOrganizeTasks = useMemo(() => shouldShowOrganizeTodayTasks({
    activeView,
    dateStr: date.dateStr,
    today: date.today,
    isSelectMode,
    isFiltering: filtering,
    inDrill: listSurfaceOpen,
    hasFetched: habitsQuery.data !== undefined,
    showLoadError: habitsQuery.isError && habitsQuery.data === undefined,
    habits: habitsById.values(),
  }), [activeView, date.dateStr, date.today, filtering, habitsById, habitsQuery.data, habitsQuery.isError, isSelectMode, listSurfaceOpen])
  const listMenu = (
    <TodayListMenu
      moreLabel={t('habits.listOptions')}
      menuHeading={t('common.options')}
      selectLabel={isSelectMode ? t('common.cancel') : t('common.select')}
      collapseLabel={habitListAllCollapsed ? t('habits.expandAll') : t('habits.collapseAll')}
      allCollapsed={habitListAllCollapsed}
      refreshLabel={t('habits.refresh')}
      completedLabel={t('habits.showCompletedMenu')}
      showCompleted={showCompleted}
      isFetching={habitsQuery.isFetching}
      nothingToSelect={hasNothingToSelect(isToday, habitsQuery.data, date.dateStr)}
      onToggleSelect={selection.handleToggleSelectMode}
      onToggleCollapse={() => toggleCollapseAll(habitListRef.current, habitListAllCollapsed)}
      onRefresh={() => void habitsQuery.refetch()}
      onToggleCompleted={() => setShowCompleted(!showCompleted)}
    />
  )
  const dayHead = (
    <View testID="today-section-header">
      <TodayDayRow
        date={{
          dayName: date.dayName, numericDate: date.numericDate, rowDate: date.rowDate, isTodaySelected: date.dateStr === date.today, isTomorrow: date.isTomorrow, nextDisabled: date.nextDisabled,
          previousLabel: t('dates.previousDay'), goToTodayLabel: t('dates.goToToday'), nextLabel: t('dates.nextDay'),
          onGoToPreviousDay: date.goToPreviousDay, onGoToToday: date.goToToday, onGoToNextDay: date.goToNextDay,
        }}
        progressLabel={t('habits.rowProgress', progress)}
        menu={listMenu}
      />
      <TodayNotices boundaryKey={boundaryKey} />
    </View>
  )
  const top = isSelectMode
    ? <SelectTop count={selection.selectedCount} allSelected={selection.allSelected} onClose={clearSelection} onSelectAll={selection.handleSelectAll} onDeselectAll={selection.handleDeselectAll} />
    : <TodayTop view={activeView} onChangeView={changeView} onSearch={() => router.push('/search')} menu={isToday ? undefined : listMenu} />
  const empty = emptyWords(accountHabitCount, activeView, { select: isSelectMode || filtering, loaded: habitsQuery.data !== undefined, size: habitsById.size, filtered: frequencyUnit !== null })
  const create = () => setShowCreateModal(true)
  const showToday = () => changeView('today')
  const [headHeight, setHeadHeight] = useState(0)
  const swipe = todaySwipe(date, activeView, isSelectMode, listSurfaceOpen, editHabit !== null)
  const toNextDay = swipe.onNext
  const body = (
    <View testID="today-content-column" onLayout={(event) => { viewportHeight.current = event.nativeEvent.layout.height }} style={styles.fill}>
      <ScreenReaderHeading ref={headingRef} title={t('nav.today')} />
      <View onLayout={event => setHeadHeight(event.nativeEvent.layout.height)}>
        {isToday && !isSelectMode ? dayHead : null}
        <ListFilter field={search.field} layout={switchLayout} />
      </View>
      <TodayOrganizeTasks show={canOrganizeTasks} hasProAccess={profile?.hasProAccess === true} />
      <SelectSky show={pick} />
      <Animated.View style={[styles.listBand, motion.dayAnimatedStyle]}>
        <HabitList
          ref={habitListRef}
          view={activeView}
          todayLayout={todayLayout}
          searchQuery={search.query}
          onClearSearch={closeSearch}
          filters={filters}
          selectedDate={isToday ? date.selectedDate : undefined}
          showCompleted={showsCompletedHabits(activeView, showCompleted, isSelectMode)}
          onShowCompleted={() => setShowCompleted(true)}
          isSelectMode={isSelectMode}
          selectedHabitIds={selectedHabitIds}
          onBulkMove={selection.confirmBulkMove}
          listFooter={<ListSteps hidden={isSelectMode || filtering} view={activeView} onTodayDate={date.dateStr === date.today} onCreate={create} onShowToday={showToday} />}
          onCreatePress={create}
          onDetailHabit={(habit) => openHabit(habit.id, actionDate)}
          onEditHabit={(habit, onSaved, startStep) => {
            setEditHabit(habit)
            setEditHabitOnSaved(() => onSaved ?? null)
            setEditHabitStep(startStep ?? null)
          }}
          onAllLoadedIdsChange={setAllLoadedIds}
          onAllCollapsedChange={setHabitListAllCollapsed}
          onSurfaceOpenChange={setListSurfaceOpen}
          onScroll={scrollVisibility.update}
        />
      </Animated.View>

      <TodayModals
        editHabit={editHabit}
        editHabitParentIsGeneral={parentIsGeneral(editHabit, habitsById)}
        onCloseEdit={() => {
          setEditHabit(null)
          setEditHabitOnSaved(null)
        }}
        editHabitOnSaved={editHabitOnSaved}
        editHabitStartStep={editHabitStep}
        showBulkDeleteConfirm={selection.showBulkDeleteConfirm}
        onBulkDeleteOpenChange={selection.setShowBulkDeleteConfirm}
        onConfirmBulkDelete={() => void selection.confirmBulkDelete()}
        showBulkSkipSheet={selection.showBulkSkipSheet}
        bulkSkipToday={date.today}
        bulkSkipOpenDay={actionDate}
        onBulkSkipOpenChange={selection.setShowBulkSkipSheet}
        onConfirmBulkSkip={(toDate) => void selection.confirmBulkSkip(toDate)}
        selectedCount={selection.selectedCount}
        showReferral={false}
        onCloseReferral={() => {}}
      />
    </View>
  )

  const stateScreen = todayStateScreen({
    t, top, view: activeView, isToday, isSelectMode, today: date.today, day: date.dateStr, habits: habitsById.values(), topLevel, completedDay, doneSeen, empty, toNextDay,
    returningAllowed: date.dateStr === date.today && !frequencyUnit && !filtering,
    answeredOn,
    profile,
    loading: waitsForFirstHabits(habitsQuery, { filtering, size: habitsById.size, countPending: accountHabitCount.isPending, createdFirst: profile?.hasCreatedFirstHabit === true, select: isSelectMode }),
    onDone: () => { setCompletedDaySeen(true); seeDone() }, onCreate: create, onLog: accountHabitCount.count > 0 ? showToday : create,
  })
  const dock = (
    <TodayDock hidden={isSelectMode || !todayFocused} today={date.today} isTodaySelected={date.dateStr === date.today}
      suppressed={[completedDay, showCreateModal, editHabit !== null, listSurfaceOpen, !habitsQuery.data].some(Boolean)} />
  )
  return (
    <DateSwipe {...swipe} headHeight={stateScreen ? 0 : headHeight}>
      {stateScreen ?? <PageScreen fill top={top} dock={dock} scene={pickScene(pick)}><GrowScroll>{body}</GrowScroll></PageScreen>}
    </DateSwipe>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  listBand: { flex: 1 },
  notice: { paddingHorizontal: 24 },
  organize: { paddingBottom: 8 },
})
