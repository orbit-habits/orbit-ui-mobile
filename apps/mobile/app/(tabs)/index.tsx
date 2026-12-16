import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { PADDING, SPACING } from '@orbit/shared/theme'
import { habitViewQueryOptions } from '@orbit/shared/utils/habit-list-pagination-core'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AccessibilityInfo, Animated, StyleSheet, View, type Text } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useShellScrollToTopSlot } from '@/components/shell/shell-scroll-to-top-slot'
import { ScrollToTopButton } from '@/components/ui/scroll-to-top-button'
import { getAllDoneOnDate, getTodayBoundary, updateScrollToTopState } from '@orbit/shared/utils'
import type { HabitsFilter, NormalizedHabit } from '@orbit/shared/types/habit'
import { plural } from '@/lib/plural'
import { EMPTY_HABITS_BY_ID, useHabits } from '@/hooks/use-habit-queries'
import { useUIStore } from '@/stores/ui-store'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { HabitList, type HabitListHandle } from '@/components/habit-list'
import { HabitListSkeleton } from '@/components/habit-list/habit-list-skeleton'
import { useOpenHabit } from '@/hooks/use-open-habit'
import { SelectionTray } from '@/components/habits/selection-tray'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import type { ActiveView } from '@orbit/shared/stores'
import { useHabitViewSearch } from '@/hooks/use-habit-view-search'
import { useOverlayBack } from '@/hooks/use-overlay-back'
import { Input } from '@/components/ui/input'
import { HabitViewSwitch } from '@/components/today/habit-view-switch'
import { buildTodayFilters } from './today-model'
import { TodayDateControl } from '@/components/today/today-date-control'
import { ScreenReaderHeading } from '@/components/ui/screen-reader-heading'
import { TodayModals } from '@/components/today/today-modals'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { useTodayDate } from './use-today-date'
import { useTodaySelection } from './use-today-selection'
import { useShellComposerSlot } from '@/components/shell/shell-composer-slot'
import { SetupChecklistCard } from '@/components/today/setup-checklist-card'
import { TodayAstra } from '@/components/today/today-astra'
import { useTodayMotion } from './use-today-motion'
import { usePushNotifications } from '@/hooks/use-push-notifications'
import { useProfile } from '@/hooks/use-profile'
import { ErrorState } from '@/components/ui/error-state'

import { Skeleton } from '@/components/ui/skeleton'
import { getAccountId, useAccountId } from '@/lib/account-scope'
import { useRootScrollToTop } from '@/components/shell/root-scroll-context'
import { readShowGeneralOnToday } from '@/lib/show-general-on-today-storage'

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

function getSeeUpcomingAction(view: ActiveView, nextDisabled: boolean, goToNextDay: () => void) {
  return view === 'today' && !nextDisabled ? goToNextDay : undefined
}

function getSearchLabelKey(open: boolean) {
  return open ? 'habits.closeSearch' : 'habits.search.title'
}

function TodaySearchInput({ search }: Readonly<{ search: ReturnType<typeof useHabitViewSearch> }>) {
  const { t } = useTranslation()
  if (!search.open) return null
  return <Input label={t('habits.search.question')} hideLabel placeholder={t('habits.moveParent.searchPlaceholder')} value={search.text} onChange={search.changeText} focusRequest={1} />
}

function TodayViewHeader({ search, activeView, onChangeView, today, focused, isTodaySelected, suppressed }: Readonly<{
  search: ReturnType<typeof useHabitViewSearch>
  activeView: ActiveView
  onChangeView: (view: ActiveView) => void
  today: string
  focused: boolean
  isTodaySelected: boolean
  suppressed: boolean
}>) {
  return <View style={styles.viewHeader}>
    <TodaySearchInput search={search} />
    <HabitViewSwitch value={activeView} onChange={onChangeView} />
    {focused && activeView === 'today' ? <TodayAstra today={today} isTodaySelected={isTodaySelected} suppressed={suppressed} /> : null}
  </View>
}

export default function TodayScreen() {
  const { t } = useTranslation()
  const { profile, isError, refetch } = useProfile()
  const setTodayFabHidden = useUIStore((state) => state.setTodayFabHidden)
  useEffect(() => () => setTodayFabHidden(false), [setTodayFabHidden])
  useEffect(() => {
    if (!profile) setTodayFabHidden(isError)
  }, [isError, profile, setTodayFabHidden])
  const { requestFirstUsePermission } = usePushNotifications()
  const readyForNotifications = profile?.hasCompletedOnboarding === true
  useFocusEffect(useCallback(() => {
    if (!readyForNotifications) return
    let focused = true
    void requestFirstUsePermission(() => focused)
    return () => { focused = false }
  }, [readyForNotifications, requestFirstUsePermission]))
  if (!profile) {
    return isError
      ? <><ScreenReaderHeading title={t('nav.today')} /><ErrorState fullSurface message={t('common.error')} action={<IconButton label={t('common.retry')} onClick={() => void refetch()}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>} /></>
      : <><ScreenReaderHeading title={t('nav.today')} /><View style={[styles.screen, styles.profileLoading]} accessible accessibilityRole="progressbar" accessibilityLabel={t('profile.loading')} accessibilityState={{ busy: true }}>
          <Skeleton variant="settings" grouped />
          <HabitListSkeleton grouped />
        </View></>
  }
  return <TodayScreenContent />
}

function TodayScreenContent() {
  const { t } = useTranslation()
  const router = useRouter()
  const openHabit = useOpenHabit()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const date = useTodayDate()
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  useEffect(() => { if (date.pinnedDateStr) setActiveView('today') }, [date.pinnedDateStr, setActiveView])
  const accountId = useAccountId()
  const search = useHabitViewSearch(JSON.stringify([accountId, activeView, activeView === 'today' ? date.dateStr : null]))
  const closeSearch = search.close
  useOverlayBack(search.open, search.close)
  const actionDate = activeView === 'today' ? date.dateStr : date.today
  const [showGeneralOnToday, setShowGeneralOnToday] = useState(false)
  const [editHabit, setEditHabit] = useState<NormalizedHabit | null>(null)
  const [editHabitOnSaved, setEditHabitOnSaved] = useState<(() => void | Promise<void>) | null>(null)
  const [allLoadedIds, setAllLoadedIds] = useState<Set<string> | null>(null)
  const [habitListAllCollapsed, setHabitListAllCollapsed] = useState(false)
  const [todayFocused, setTodayFocused] = useState(false)
  const [listSurfaceOpen, setListSurfaceOpen] = useState(false)
  const habitListRef = useRef<HabitListHandle>(null)
  const headingRef = useRef<Text>(null)
  const viewportHeight = useRef(0)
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
  }, [])
  const scrollToTopVisible = useSyncExternalStore(scrollVisibility.subscribe, scrollVisibility.getSnapshot)
  const scrollToTop = useCallback((focusHeading = false) => {
    habitListRef.current?.scrollToOffset(0, false)
    if (focusHeading && headingRef.current) AccessibilityInfo.sendAccessibilityEvent(headingRef.current, 'focus')
    scrollVisibility.update(0)
  }, [scrollVisibility])
  useRootScrollToTop('hoje', scrollToTop)
  useShellScrollToTopSlot(todayFocused && scrollToTopVisible, <ScrollToTopButton onPress={() => scrollToTop(true)} />)
  const [showCompleted, setShowCompleted] = useState(false)
  const isSelectMode = useUIStore((state) => state.isSelectMode)
  const frequencyUnit = useUIStore((state) => state.activeFilters.frequencyUnit ?? null)
  const selectedHabitIds = useUIStore((state) => state.selectedHabitIds)
  const showCreateModal = useUIStore((state) => state.showCreateModal)
  const setShowCreateModal = useUIStore((state) => state.setShowCreateModal)
  const setTodayFabHidden = useUIStore((state) => state.setTodayFabHidden)

  const filters = useMemo<HabitsFilter>(() => buildTodayFilters({
    view: activeView,
    dateStr: date.dateStr,
    isTodayDate: date.dateStr === date.today,
    searchQuery: search.query,
    selectedFrequency: frequencyUnit,
    selectedTagIds: [],
    showGeneralOnToday,
  }), [activeView, date.dateStr, date.today, frequencyUnit, showGeneralOnToday, search.query])
  const habitsQuery = useHabits(filters, habitViewQueryOptions(activeView, date.today))
  const habitsById = habitsQuery.data?.habitsById ?? EMPTY_HABITS_BY_ID
  const completedDay = activeView === 'today' && !filters.frequencyUnit && date.dateStr === date.today &&
    Boolean(habitsQuery.data && getAllDoneOnDate(habitsById, habitsQuery.data.childrenByParent, date.dateStr).allDone)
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
  })
  const boundaryKey = getBoundaryMessageKey(getTodayBoundary(date.dateStr, date.today), activeView)

  useFocusEffect(
    useCallback(() => {
      let active = true
      setShowGeneralOnToday(false)
      readShowGeneralOnToday()
        .then((saved) => {
          if (active && getAccountId() === accountId) setShowGeneralOnToday(saved)
        })
        .catch(() => {
          if (active && getAccountId() === accountId) setShowGeneralOnToday(false)
        })
      setTodayFocused(true)
      return () => {
        active = false
        clearSelection()
        setTodayFocused(false)
      }
    }, [accountId, clearSelection]),
  )

  useLayoutEffect(() => {
    const hidden = isSelectMode || showCreateModal || editHabit !== null || listSurfaceOpen ||
      (habitsQuery.data === undefined ? habitsQuery.isError : habitsById.size === 0)
    setTodayFabHidden(hidden)
  }, [
    editHabit,
    habitsById.size,
    habitsQuery.data,
    habitsQuery.isError,
    isSelectMode,
    listSurfaceOpen,
    setTodayFabHidden,
    showCreateModal,
  ])

  useShellComposerSlot(
    motion.renderBulkActionBar && todayFocused,
    (
      <Animated.View style={motion.bulkBarAnimatedStyle}>
        <View style={styles.selectionTray}>
          <SelectionTray
            count={selection.selectedCount}
            skippableCount={selection.skippableCount}
            allSelected={selection.allSelected}
            onSelectAll={selection.handleSelectAll}
            onDeselectAll={selection.handleDeselectAll}
            onLog={selection.handleOpenBulkLog}
            onSkip={selection.handleOpenBulkSkip}
            onMove={() => habitListRef.current?.openBulkMove()}
            onDelete={selection.handleOpenBulkDelete}
            onClose={clearSelection}
            countSuffixLabel={plural(t('common.selectedSuffix', { count: selection.selectedCount }), selection.selectedCount)}
            selectAllLabel={t('common.selectAll')}
            deselectAllLabel={t('common.deselectAll')}
            logLabel={t('habits.bulkBar.log')}
            skipLabel={t('habits.bulkBar.skip')}
            moveLabel={t('habits.bulkBar.move')}
            deleteLabel={t('habits.bulkBar.delete')}
            closeLabel={t('common.cancel')}
            completionReadOnly={selection.completionReadOnly}
            completionReason={selection.completionReadOnly ? t('habits.todayBoundary.readOnly') : undefined}
          />
        </View>
      </Animated.View>
    ),
  )

  const listHeader = (
    <View testID="today-section-header" style={styles.header}>
      <View testID="today-date-group" style={styles.viewHeader}>
        <TodayDateControl
          showDate={activeView === 'today'}
          beforeDate={<TodayViewHeader search={search} activeView={activeView} onChangeView={changeView}
            today={date.today} focused={todayFocused} isTodaySelected={date.dateStr === date.today}
            suppressed={completedDay || isSelectMode || showCreateModal || editHabit !== null || listSurfaceOpen || !habitsQuery.data} />}
          headerActive={todayFocused}
          shortDayName={date.shortDayName}
          searchLabel={t(getSearchLabelKey(search.open))}
          searchOpen={search.open}
          onSearch={search.toggle}
          dayName={date.dayName}
          numericDate={date.numericDate}
          isTodaySelected={date.dateStr === date.today}
          nextDisabled={date.nextDisabled}
          previousLabel={t('dates.previousDay')}
          goToTodayLabel={t('dates.goToToday')}
          nextLabel={t('dates.nextDay')}
          moreLabel={t('habits.listOptions')}
          menuHeading={t('common.options')}
          selectLabel={isSelectMode ? t('common.cancel') : t('common.select')}
          collapseLabel={habitListAllCollapsed ? t('habits.expandAll') : t('habits.collapseAll')}
          allCollapsed={habitListAllCollapsed}
          refreshLabel={t('habits.refresh')}
          completedLabel={showCompleted ? t('habits.hideCompletedMenu') : t('habits.showCompletedMenu')}
          showCompleted={showCompleted}
          isFetching={habitsQuery.isFetching}
          onToggleSelect={selection.handleToggleSelectMode}
          onToggleCollapse={() => {
            if (habitListAllCollapsed) habitListRef.current?.expandAll()
            else habitListRef.current?.collapseAll()
          }}
          onRefresh={() => void habitsQuery.refetch()}
          onToggleCompleted={() => setShowCompleted(!showCompleted)}
          onGoToPreviousDay={date.goToPreviousDay}
          onGoToToday={date.goToToday}
          onGoToNextDay={date.goToNextDay}
        />
      </View>
      <SetupChecklistCard />
      {boundaryKey ? (
        <View style={styles.notice}>
          <CapacityNotice message={t(boundaryKey)} />
        </View>
      ) : null}
    </View>
  )

  return (
    <View testID="today-content-column" onLayout={(event) => { viewportHeight.current = event.nativeEvent.layout.height }} style={[styles.screen, { backgroundColor: tokens.bg }]}>
      <ScreenReaderHeading ref={headingRef} title={t('nav.today')} />
      <Animated.View style={[styles.listBand, motion.dayAnimatedStyle]}>
        <HabitList
          ref={habitListRef}
          view={activeView}
          searchQuery={search.query}
          onClearSearch={search.close}
          filters={filters}
          selectedDate={activeView === 'today' ? date.selectedDate : undefined}
          showCompleted={showCompleted}
          onShowCompleted={() => setShowCompleted(true)}
          isSelectMode={isSelectMode}
          selectedHabitIds={selectedHabitIds}
          onBulkMove={selection.confirmBulkMove}
          listHeader={listHeader}
          onCreatePress={() => setShowCreateModal(true)}
          onSeeUpcoming={getSeeUpcomingAction(activeView, date.nextDisabled, date.goToNextDay)}
          onDetailHabit={(habit) => openHabit(habit.id, actionDate, true)}
          onEditHabit={(habit, onSaved) => {
            setEditHabit(habit)
            setEditHabitOnSaved(() => onSaved ?? null)
          }}
          onAllLoadedIdsChange={setAllLoadedIds}
          onAllCollapsedChange={setHabitListAllCollapsed}
          onSurfaceOpenChange={setListSurfaceOpen}
          onScroll={scrollVisibility.update}
        />
      </Animated.View>

      <TodayModals
        editHabit={editHabit}
        editHabitParentIsGeneral={editHabit?.parentId ? (habitsById.get(editHabit.parentId)?.isGeneral ?? null) : null}
        onCloseEdit={() => {
          setEditHabit(null)
          setEditHabitOnSaved(null)
        }}
        editHabitOnSaved={editHabitOnSaved}
        showBulkDeleteConfirm={selection.showBulkDeleteConfirm}
        onBulkDeleteOpenChange={selection.setShowBulkDeleteConfirm}
        onConfirmBulkDelete={() => void selection.confirmBulkDelete()}
        selectedCount={selection.selectedCount}
        showReferral={false}
        onCloseReferral={() => {}}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { alignSelf: 'center', flex: 1, maxWidth: 740, width: '100%' },
  profileLoading: { gap: 24, padding: SPACING.s16 },
  listBand: { flex: 1 },
  viewHeader: { gap: PADDING.sectionGap },
  header: { gap: PADDING.sectionGap, paddingBottom: PADDING.sectionGap },
  notice: { paddingHorizontal: SPACING.s0 },
  selectionTray: { paddingHorizontal: SPACING.s16, paddingVertical: SPACING.s12 },
})
