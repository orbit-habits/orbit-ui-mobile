'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHabitViewSearch } from '@/hooks/use-habit-view-search'
import type { ActiveView } from '@orbit/shared/stores'
import { shouldShowOrganizeTodayTasks, showsCompletedOnView } from '@orbit/shared/utils'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { useUIStore } from '@/stores/ui-store'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import type { HabitListHandle } from '@/components/habits/habit-list'
import { useOverlayEscape } from '@/hooks/use-overlay-escape'
import { useTodayNavigation, type TodayNavigation } from './use-today-navigation'
import { useTodayHabitsData, type TodayHabitsData } from './use-today-habits-data'
import { useTodaySelection } from './use-today-selection'
import type { TodayInitialHabits } from './today-initial-data'

export interface TodayView {
  activeView: ActiveView
  search: ReturnType<typeof useHabitViewSearch>
  changeView: (view: ActiveView) => void
  nav: TodayNavigation
  data: TodayHabitsData
  selection: ReturnType<typeof useTodaySelection>
  habitListRef: React.RefObject<HabitListHandle | null>
  setAllLoadedIds: (ids: Set<string>) => void
  habitListAllCollapsed: boolean
  setHabitListAllCollapsed: (value: boolean) => void
  showCompleted: boolean
  setShowCompleted: (value: boolean) => void
  seeDay: () => void
  isSelectMode: boolean
  selectedHabitIds: Set<string>
  toggleSelectMode: () => void
  setShowCreateModal: (value: boolean) => void
  showCreateModal: boolean
  setListSurfaceOpen: (value: boolean) => void
  listSurfaceOpen: boolean
  canOrganizeTasks?: boolean
}

export function useTodayPage(
  initialToday: string,
  initialHabits: TodayInitialHabits | null,
  showGeneralOnToday = false,
): TodayView {
  const activeView = useUIStore((state) => state.activeView)
  const setActiveView = useUIStore((state) => state.setActiveView)
  const nav = useTodayNavigation(initialToday)
  useEffect(() => { if (nav.pinnedDateStr) setActiveView('today') }, [nav.pinnedDateStr, setActiveView])
  const accountGeneration = useAccountGeneration()
  const search = useHabitViewSearch(`${accountGeneration}:${activeView}:${activeView === 'today' ? nav.dateStr : ''}`)
  const closeSearch = search.clear
  const clearSelection = useUIStore((state) => state.clearSelection)
  const changeView = useCallback((nextView: ActiveView) => {
    if (nextView !== 'today' && nav.pinnedDateStr) window.history.replaceState(null, '', '/')
    clearSelection()
    closeSearch()
    setActiveView(nextView)
  }, [clearSelection, closeSearch, nav.pinnedDateStr, setActiveView])
  const data = useTodayHabitsData({
    activeView,
    searchQuery: search.query,
    dateStr: nav.dateStr,
    today: nav.today,
    isTodayDate: nav.isTodaySelected,
    showGeneralOnToday,
    initialHabits,
  })
  const isSelectMode = useUIStore((state) => state.isSelectMode)
  const selectedHabitIds = useUIStore((state) => state.selectedHabitIds)
  const toggleSelectMode = useUIStore((state) => state.toggleSelectMode)
  const setShowCreateModal = useUIStore((state) => state.setShowCreateModal)
  const showCreateModal = useUIStore((state) => state.showCreateModal)
  const habitListRef = useRef<HabitListHandle>(null)
  const [allLoadedIds, setAllLoadedIds] = useState<Set<string> | null>(null)
  const [habitListAllCollapsed, setHabitListAllCollapsed] = useState(false)
  const [chosenShowCompleted, setChosenShowCompleted] = useState(false)
  const [daySeen, setDaySeen] = useState(false)
  const showCompleted = showsCompletedOnView(activeView, chosenShowCompleted, daySeen)
  const setShowCompleted = useCallback((value: boolean) => {
    setChosenShowCompleted(value)
    if (!value) setDaySeen(false)
  }, [])
  const seeDay = useCallback(() => setDaySeen(true), [])
  const [listSurfaceOpen, setListSurfaceOpen] = useState(false)

  useOverlayEscape({ open: isSelectMode, onDismiss: toggleSelectMode })

  const selection = useTodaySelection({
    selectedDateStr: activeView === 'today' ? nav.dateStr : nav.today,
    today: nav.today,
    habitsById: data.habitsById,
    childrenByParent: data.childrenByParent,
    habitsCount: data.habitsCount,
    allLoadedIds,
    habitListRef,
  })
  useResetOnTodayReset(() => {
    closeSearch()
    setShowCompleted(false)
    selection.setShowBulkDeleteConfirm(false)
    selection.setShowBulkSkipSheet(false)
  })
  const canOrganizeTasks = useMemo(() => shouldShowOrganizeTodayTasks({
    activeView,
    dateStr: nav.dateStr,
    today: nav.today,
    isSelectMode,
    isFiltering: search.filtering,
    inDrill: listSurfaceOpen,
    hasFetched: data.hasFetched,
    showLoadError: data.showLoadError,
    habitsById: data.habitsById,
  }), [activeView, data.habitsById, data.hasFetched, data.showLoadError, isSelectMode, listSurfaceOpen, nav.dateStr, nav.today, search.filtering])
  return {
    activeView,
    search,
    changeView,
    nav,
    data,
    selection,
    habitListRef,
    setAllLoadedIds,
    habitListAllCollapsed,
    setHabitListAllCollapsed,
    showCompleted,
    setShowCompleted,
    seeDay,
    isSelectMode,
    selectedHabitIds,
    toggleSelectMode,
    setShowCreateModal,
    showCreateModal,
    setListSurfaceOpen,
    listSurfaceOpen,
    canOrganizeTasks,
  }
}
