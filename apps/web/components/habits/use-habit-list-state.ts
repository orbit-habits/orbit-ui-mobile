'use client'

import { createHabitProgressReader,createUseHabitRecentCompletions,getSingleMoveNoticeKeys } from '@orbit/shared/hooks'
import { reportsAccountChanged } from '@/app/actions/action-result'

import { useAppToast } from '@/hooks/use-app-toast'
import { MAX_BULK_OPERATION_SIZE } from '@orbit/shared/api'
import { habitViewQueryOptions } from '@orbit/shared/utils/habit-list-pagination-core'
import { useMemo,useCallback,useEffect,useId,useState,useRef,useImperativeHandle } from 'react'
import { useTranslations,useLocale } from 'next-intl'
import { useOpenHabit } from '@/hooks/use-open-habit'
import { useConfig } from '@/hooks/use-config'
import { annotateHabitFilterMatches,filterHabitsByFrequency,createAllViewNextDateReader,filterHabitViewRoots,collectVisibleHabitTreeIds,sameHabitIds,formatAPIDate,isTodayLaunchCache,EMPTY_CHILDREN_BY_PARENT,EMPTY_HABITS_BY_ID,EMPTY_NORMALIZED_HABITS,getFriendlyErrorMessage,rescheduleMoveIds,rescheduleNextDay,canMoveTurnFrom,type HabitFlowStepKey } from '@orbit/shared/utils'
import type { HabitView } from './habit-list/tree-helpers'
import type { TodayLayout } from '@orbit/shared/stores'
import { useHabits, useHabitCountLoaded } from '@/hooks/use-habit-queries'
import { useLogHabit,useSkipHabit } from '@/hooks/use-habit-logging'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useDuplicateHabit } from '@/hooks/use-duplicate-habit'
import { useReorderHabits } from '@/hooks/use-reorder-habits'
import { useProfile } from '@/hooks/use-profile'
import { useToday } from '@/app/(app)/today-provider'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useHabitVisibility } from '@/hooks/use-habit-visibility'
import { useDrillNavigation } from '@/hooks/use-drill-navigation'
import { getRecentlyCompletedIdsForDate } from '@orbit/shared/utils/drill-navigation'

import { useDragAccessibility } from '@/components/ui/drag-accessibility'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { MoveParentIntent } from './habit-list/move-parent-controller'
import { useAccountGeneration,useAccountScopedState,useResetOnAccountChange } from '@/hooks/use-session-reset'
import { useUIStore } from '@/stores/ui-store'
import { useOffline } from '@/hooks/use-offline'
import { motionDurations } from '@orbit/shared/theme'
import type { HabitListProps,HabitListHandleInputs } from './habit-list'
import type { useParentPromptQueue } from './use-parent-prompt-queue'
import type { useHabitListConfirmations } from './use-habit-list-confirmations'

type HabitListQueriesInputs = { view: HabitView } & { requestedDate: HabitListProps['selectedDate'] } & Pick<HabitListProps, 'filters' | 'searchQuery'>

export function useHabitListQueries({ view, requestedDate, filters, searchQuery }: HabitListQueriesInputs) {
  const selectedDate = view === 'today' ? requestedDate : undefined
  const accountGeneration = useAccountGeneration()
  const t = useTranslations()
  const { isOnline } = useOffline()
  const openHabit = useOpenHabit()
  const { profile } = useProfile()
  const todayStr = useToday(profile?.timeZone)
  const selectedDateStr = selectedDate ? formatAPIDate(selectedDate) : todayStr
  // WHY: a turn of the account day moves without the config, so Today opens with no config request, https://github.com/orbit-habits/orbit-tickets/issues/3206
  const { config } = useConfig({ fetches: selectedDateStr !== todayStr })
  const locale = useLocale()
  const { displayTime } = useTimeFormat()
  const dndContextId = useId()

  const habitsQuery = useHabits(filters, undefined, habitViewQueryOptions(view, todayStr))
  const [launchCache] = useState({ available: habitsQuery.data !== undefined, updatedAt: habitsQuery.dataUpdatedAt })
  const launchFromCache = isTodayLaunchCache(launchCache, habitsQuery.dataUpdatedAt)
  const accountHabitCount = useHabitCountLoaded()
  const bulkLog = useBulkLogHabits()
  const bulkSkip = useBulkSkipHabits()
  const { showError } = useAppToast()
  const logHabit = useLogHabit()
  const skipHabit = useSkipHabit()
  const deleteHabitMut = useDeleteHabit()
  const duplicateHabitMut = useDuplicateHabit()
  const reorderHabitsMut = useReorderHabits()

  const { data: loaded } = habitsQuery
  const data = useMemo(() => annotateHabitFilterMatches(loaded, searchQuery ?? '', filters.dateFrom), [loaded, searchQuery, filters.dateFrom])
  const selectedFrequency = useUIStore((state) => state.activeFilters.frequencyUnit) ?? filters.frequencyUnit
  const frequencyUnit = view === 'general' ? undefined : selectedFrequency
  const habitsById = data?.habitsById ?? EMPTY_HABITS_BY_ID
  const dragAccessibility = useDragAccessibility(t, (id) => habitsById.get(String(id))?.title, t('dragAndDrop.habitInstructions'))
  const childrenByParent = data?.childrenByParent ?? EMPTY_CHILDREN_BY_PARENT
  const roots = data?.topLevelHabits ?? EMPTY_NORMALIZED_HABITS
  const topLevelHabits = useMemo(() => filterHabitsByFrequency(roots, view, frequencyUnit), [roots, view, frequencyUnit])

  const getChildren = habitsQuery.getChildren

  const movesTurn = canMoveTurnFrom(selectedDateStr, todayStr, config.moveKeepsOtherDays)
  return { selectedDateStr, frequencyUnit, movesTurn, habitsById, childrenByParent, habitsQuery, todayStr, topLevelHabits, getChildren, dndContextId, reorderHabitsMut, t, selectedDate, isOnline, accountGeneration, profile, skipHabit, logHabit, openHabit, duplicateHabitMut, deleteHabitMut, bulkLog, bulkSkip, showError, displayTime, locale, accountHabitCount, dragAccessibility, launchFromCache }
}

type HabitRecentCompletionStateInputs = Pick<ReturnType<typeof useHabitListQueries>, 'selectedDateStr'>

export function useHabitRecentCompletionState({ selectedDateStr }: Pick<HabitRecentCompletionStateInputs, 'selectedDateStr'>) {
  const [recentlyCompletedDates, setRecentlyCompletedDates] = useAccountScopedState(
    () => new Map<string, Set<string>>(),
  )
  const recentlyCompletedIds = useMemo(
    () => getRecentlyCompletedIdsForDate(recentlyCompletedDates, selectedDateStr),
    [recentlyCompletedDates, selectedDateStr],
  )
  return { setRecentlyCompletedDates, recentlyCompletedIds, recentlyCompletedDates }
}

type HabitListVisibilityInputs = Pick<ReturnType<typeof useHabitListQueries>, 'habitsById' | 'childrenByParent' | 'selectedDateStr' | 'habitsQuery' | 'todayStr'> & { searchQuery: string } & { showCompleted: boolean } & Pick<ReturnType<typeof useHabitRecentCompletionState>, 'recentlyCompletedIds' | 'recentlyCompletedDates'> & { view: HabitView }

export function useHabitListVisibility({ habitsById, childrenByParent, selectedDateStr, habitsQuery, todayStr }: Pick<HabitListVisibilityInputs, 'habitsById' | 'childrenByParent' | 'selectedDateStr' | 'habitsQuery' | 'todayStr'>, { searchQuery, showCompleted, view }: Pick<HabitListVisibilityInputs, 'searchQuery' | 'showCompleted' | 'view'>, { recentlyCompletedIds, recentlyCompletedDates }: Pick<HabitListVisibilityInputs, 'recentlyCompletedIds' | 'recentlyCompletedDates'>) {
  const visibility = useHabitVisibility({
    habitsById,
    childrenByParent,
    selectedDate: selectedDateStr,
    searchQuery,
    searchMatchesComplete: true,
    showCompleted,
    recentlyCompletedIds,
  })

  const getVisibleChildren = useCallback(
    (parentId: string): NormalizedHabit[] => {
      return visibility.getVisibleChildren(parentId, view)
    },
    [visibility, view],
  )

  const drill = useDrillNavigation(habitsById, habitsQuery.dataUpdatedAt, {
    habitsById,
    childrenByParent,
    selectedDate: selectedDateStr,
    searchQuery,
    showCompleted,
    recentlyCompletedIds,
    recentlyCompletedDates,
  }, view, todayStr)
  const waitsForNextDate = useMemo(() => createAllViewNextDateReader(view, showCompleted, recentlyCompletedIds, todayStr), [view, showCompleted, recentlyCompletedIds, todayStr])
  return { visibility, getVisibleChildren, drill, waitsForNextDate }
}

type HabitListCollapseInputs = Pick<ReturnType<typeof useHabitListQueries>, 'habitsById' | 'childrenByParent'> & Pick<HabitListProps, 'onAllCollapsedChange'>

export function useHabitListCollapse({ habitsById, childrenByParent }: Pick<HabitListCollapseInputs, 'habitsById' | 'childrenByParent'>, { onAllCollapsedChange, view, searchQuery = '', isSelectMode = false, todayLayout = 'orbit' }: Pick<HabitListCollapseInputs, 'onAllCollapsedChange'> & { view?: HabitView; searchQuery?: string; isSelectMode?: boolean; todayLayout?: TodayLayout }) {
  const [collapsedIds, setCollapsedIds] = useAccountScopedState(() => new Set<string>())
  const [dialOpen, setDialOpen] = useAccountScopedState(() => new Set<string>())

  const toggleExpand = useCallback((habitId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev)
      if (next.has(habitId)) {
        next.delete(habitId)
      } else {
        next.add(habitId)
      }
      return next
    })
  }, [setCollapsedIds])

  const toggleDial = useCallback((habitId: string) => {
    setDialOpen((prev) => {
      const next = new Set(prev)
      if (next.has(habitId)) next.delete(habitId)
      else next.add(habitId)
      return next
    })
  }, [setDialOpen])

  const expandableIds = useMemo(() => {
    const ids: string[] = []
    for (const h of habitsById.values()) {
      const childIds = childrenByParent.get(h.id)
      if (childIds && childIds.length > 0) ids.push(h.id)
    }
    return ids
  }, [habitsById, childrenByParent])

  // WHY: the list of Today opens the same parents as the orbit, so a switch of the view, a search and a selection keep each open parent where it was. https://github.com/orbit-habits/orbit-tickets/issues/3208
  const sharesDialOpen = view === 'today' && todayLayout === 'list'
  const dialView = sharesDialOpen || (view === 'today' && !isSelectMode && !searchQuery.trim())
  const allCollapsed = expandableIds.length > 0 && expandableIds.every((id) => (dialView ? !dialOpen.has(id) : collapsedIds.has(id)))
  const shownCollapsedIds = useMemo(() => sharesDialOpen ? new Set(expandableIds.filter((id) => !dialOpen.has(id))) : collapsedIds, [sharesDialOpen, expandableIds, dialOpen, collapsedIds])

  useEffect(() => {
    // react-doctor-disable-next-line no-pass-data-to-parent, no-pass-live-state-to-parent, no-prop-callback-in-effect -- allCollapsed is derived from both collapsedIds (local) and expandableIds (data-driven); the parent toolbar must reflect it, and no single event handler covers the data-driven changes, so a notify-effect is the correct channel https://github.com/orbit-habits/orbit-ui-mobile/issues/243
    onAllCollapsedChange?.(allCollapsed)
  }, [allCollapsed, onAllCollapsedChange])

  const collapseAll = useCallback(() => {
    setCollapsedIds(new Set(expandableIds))
    setDialOpen((previous) => previous.size === 0 ? previous : new Set())
  }, [expandableIds, setCollapsedIds, setDialOpen])

  const expandAll = useCallback(() => {
    setCollapsedIds((previous) => previous.size === 0 ? previous : new Set())
    setDialOpen(new Set(expandableIds))
  }, [expandableIds, setCollapsedIds, setDialOpen])

  const resetOpen = useCallback(() => {
    setCollapsedIds((previous) => previous.size === 0 ? previous : new Set())
    setDialOpen((previous) => previous.size === 0 ? previous : new Set())
  }, [setCollapsedIds, setDialOpen])
  return { collapsedIds: shownCollapsedIds, setCollapsedIds, toggleExpand: sharesDialOpen ? toggleDial : toggleExpand, collapseAll, expandAll, resetOpen, allCollapsed, dialOpen, toggleDial }
}

type HabitListRootsInputs = Pick<ReturnType<typeof useHabitListQueries>, 'topLevelHabits'> & { view: HabitView } & { showCompleted: boolean } & Pick<ReturnType<typeof useHabitRecentCompletionState>, 'recentlyCompletedIds'> & Pick<ReturnType<typeof useHabitListVisibility>, 'visibility' | 'getVisibleChildren'> & Pick<HabitListProps, 'onAllLoadedIdsChange'>

export function useHabitListRoots({ topLevelHabits }: Pick<HabitListRootsInputs, 'topLevelHabits'>, { view, showCompleted, onAllLoadedIdsChange }: Pick<HabitListRootsInputs, 'view' | 'showCompleted' | 'onAllLoadedIdsChange'>, { recentlyCompletedIds }: Pick<HabitListRootsInputs, 'recentlyCompletedIds'>, { visibility, getVisibleChildren }: Pick<HabitListRootsInputs, 'visibility' | 'getVisibleChildren'>) {
  const habits = useMemo(() => {
    return filterHabitViewRoots(topLevelHabits, view, showCompleted, recentlyCompletedIds, visibility)
    // react-doctor-disable-next-line exhaustive-deps -- topLevelHabits is destructured from the query data every render and already listed; the memo keys off the resolved array, not data.topLevelHabits https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  }, [topLevelHabits, view, showCompleted, recentlyCompletedIds, visibility])

  const allLoadedIds = useMemo(() => {
    return collectVisibleHabitTreeIds(habits, getVisibleChildren)
  }, [getVisibleChildren, habits])

  const sentIds = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (sentIds.current && sameHabitIds(sentIds.current, allLoadedIds)) return
    sentIds.current = allLoadedIds
    onAllLoadedIdsChange?.(allLoadedIds)
  }, [allLoadedIds, onAllLoadedIdsChange])
  return { habits, allLoadedIds }
}

type HabitListProgressInputs = Pick<ReturnType<typeof useHabitListVisibility>, 'visibility'> & { view: HabitView } & Pick<ReturnType<typeof useHabitListQueries>, 'getChildren'>

export function useHabitListProgress({ visibility }: Pick<HabitListProgressInputs, 'visibility'>, { view }: Pick<HabitListProgressInputs, 'view'>, { getChildren }: Pick<HabitListProgressInputs, 'getChildren'>) {
  const getChildrenProgress = useMemo(() => createHabitProgressReader(getChildren, visibility, view), [getChildren, visibility, view])
  return { getChildrenProgress }
}

type HabitListModalStateInputs = { view: HabitView } & Pick<ReturnType<typeof useHabitListQueries>, 'selectedDate' | 'isOnline'>

export function useHabitListModalState({ view }: Pick<HabitListModalStateInputs, 'view'>, { selectedDate, isOnline }: Pick<HabitListModalStateInputs, 'selectedDate' | 'isOnline'>) {
  const cardSelectedDate = view === 'today' ? selectedDate : undefined

  const [showEditModal, setShowEditModal] = useAccountScopedState(false)
  const [habitToEdit, setHabitToEdit] = useAccountScopedState<NormalizedHabit | null>(null)
  const [editModalOnSaved, setEditModalOnSaved] = useAccountScopedState<(() => void | Promise<void>) | null>(null)
  const [editStartStep, setEditStartStep] = useAccountScopedState<HabitFlowStepKey | null>(null)
  const [showSubHabitModal, setShowSubHabitModal] = useAccountScopedState(false)
  const [refusedSubHabitParentId, setRefusedSubHabitParentId] = useAccountScopedState<string | null>(null)
  useEffect(() => { if (isOnline) setRefusedSubHabitParentId(null) }, [isOnline, setRefusedSubHabitParentId])
  const [subHabitParent, setSubHabitParent] = useAccountScopedState<NormalizedHabit | null>(null)
  const [showRescheduleSheet, setShowRescheduleSheet] = useAccountScopedState(false)
  const [habitToReschedule, setHabitToReschedule] = useAccountScopedState<NormalizedHabit | null>(null)
  const [habitToMove, setHabitToMove] = useAccountScopedState<NormalizedHabit | null>(null)
  return { habitToMove, setHabitToMove, showEditModal, showSubHabitModal, showRescheduleSheet, habitToEdit, editStartStep, setEditStartStep, setShowEditModal, setHabitToEdit, setEditModalOnSaved, setRefusedSubHabitParentId, setSubHabitParent, setShowSubHabitModal, cardSelectedDate, setHabitToReschedule, setShowRescheduleSheet, refusedSubHabitParentId, editModalOnSaved, habitToReschedule, subHabitParent }
}

type HabitListMoveStateInputs = Pick<ReturnType<typeof useHabitListQueries>, 'habitsById' | 'accountGeneration'> & Pick<HabitListProps, 'selectedHabitIds' | 'onBulkMove'>

export function useHabitListMoveState({ habitsById, accountGeneration }: Pick<HabitListMoveStateInputs, 'habitsById' | 'accountGeneration'>, { selectedHabitIds, onBulkMove }: Pick<HabitListMoveStateInputs, 'selectedHabitIds' | 'onBulkMove'>) {
  const [moveIntent, setMoveIntent] = useAccountScopedState<MoveParentIntent | null>(null)
  const moveSequence = useRef(0)
  function openMoveParentPicker(habitId: string) {
    if (!habitsById.has(habitId)) return
    setMoveIntent({ key: ++moveSequence.current, accountGeneration, habitId, bulkIds: null, sourceHabits: new Map(habitsById) })
  }
  function openBulkMove() {
    const bulkIds = Array.from(selectedHabitIds ?? [])
    if (bulkIds.length === 0 || bulkIds.length > MAX_BULK_OPERATION_SIZE || !onBulkMove) return
    setMoveIntent({ key: ++moveSequence.current, accountGeneration, habitId: null, bulkIds, sourceHabits: new Map(habitsById) })
  }
  const closeMoveParentPicker = () => setMoveIntent((current) => current === moveIntent ? null : current)
  return { moveIntent, openBulkMove, openMoveParentPicker, closeMoveParentPicker }
}

type HabitListSurfaceStateInputs = Pick<ReturnType<typeof useHabitRecentCompletions>, 'recentlyCompletedTimersRef'> & Pick<ReturnType<typeof useParentPromptQueue>, 'parentPrompt'> & { confirmations: ReturnType<typeof useHabitListConfirmations> } & Pick<ReturnType<typeof useHabitListVisibility>, 'drill'> & Pick<ReturnType<typeof useHabitListModalState>, 'showEditModal' | 'showSubHabitModal' | 'showRescheduleSheet' | 'habitToMove'> & Pick<ReturnType<typeof useHabitListMoveState>, 'moveIntent'> & Pick<HabitListProps, 'onSurfaceOpenChange'>

export function useHabitListSurfaceState({ recentlyCompletedTimersRef }: Pick<HabitListSurfaceStateInputs, 'recentlyCompletedTimersRef'>, confirmations: HabitListSurfaceStateInputs['confirmations'], { drill }: Pick<HabitListSurfaceStateInputs, 'drill'>, { showEditModal, showSubHabitModal, showRescheduleSheet, habitToMove }: Pick<HabitListSurfaceStateInputs, 'showEditModal' | 'showSubHabitModal' | 'showRescheduleSheet' | 'habitToMove'>, { parentPrompt }: Pick<HabitListSurfaceStateInputs, 'parentPrompt'>, { moveIntent }: Pick<HabitListSurfaceStateInputs, 'moveIntent'>, { onSurfaceOpenChange }: Pick<HabitListSurfaceStateInputs, 'onSurfaceOpenChange'>) {
  useResetOnAccountChange(() => {
    for (const timer of recentlyCompletedTimersRef.current.values()) clearTimeout(timer)
    recentlyCompletedTimersRef.current.clear()
  })
  const { showDeleteConfirm, deletePending, habitToDuplicate } = confirmations

  const surfaceOpen = Boolean(
    drill.currentParent ||
    showEditModal ||
    showSubHabitModal ||
    showRescheduleSheet ||
    habitToMove ||
    showDeleteConfirm ||
    deletePending ||
    habitToDuplicate ||
    parentPrompt ||
    moveIntent,
  )
  useEffect(() => {
    onSurfaceOpenChange?.(surfaceOpen)
  }, [onSurfaceOpenChange, surfaceOpen])

}

type HabitListRescheduleMoveInputs = Pick<ReturnType<typeof useHabitListQueries>, 'bulkSkip' | 'selectedDateStr' | 'todayStr' | 'locale' | 'showError' | 't'> & Pick<ReturnType<typeof useParentPromptQueue>, 'settleBulkHabitResolutions'> & Pick<ReturnType<typeof useHabitListVisibility>, 'getVisibleChildren'>

/** Reschedule of a habit that is not late: moves only the turn of the open day, with the skip of the API, so the repeat stays (orbit-tickets#3184). */
export function useHabitListRescheduleMove({ bulkSkip, selectedDateStr, todayStr, locale, showError, t }: Pick<HabitListRescheduleMoveInputs, 'bulkSkip' | 'selectedDateStr' | 'todayStr' | 'locale' | 'showError' | 't'>, { settleBulkHabitResolutions }: Pick<HabitListRescheduleMoveInputs, 'settleBulkHabitResolutions'>, { getVisibleChildren }: Pick<HabitListRescheduleMoveInputs, 'getVisibleChildren'>) {
  const rescheduleNext = rescheduleNextDay(selectedDateStr, todayStr, { locale, tomorrowLabel: t('dates.tomorrow') })
  async function moveHabitToDay(habit: NormalizedHabit, toDate: string) {
    const date = selectedDateStr
    try {
      const result = await bulkSkip.mutateAsync(rescheduleMoveIds(habit, getVisibleChildren).map((habitId) => ({ habitId, date, toDate })))
      const moved = result.results.flatMap((entry) => entry.status === 'Success' ? [{ habitId: entry.habitId, mode: 'skip' as const }] : [])
      if (moved.length > 0) settleBulkHabitResolutions(moved, date)
      const keys = getSingleMoveNoticeKeys(result)
      if (keys.length > 0) showError(keys.map((key) => t(key)).join('\n'))
    } catch (error) {
      if (!reportsAccountChanged(error)) showError(getFriendlyErrorMessage(error, t, 'errors.updateHabit', 'habit'))
    }
  }
  return { rescheduleNext, moveHabitToDay }
}

type HabitListEditStateInputs = Pick<ReturnType<typeof useHabitListModalState>, 'habitToEdit' | 'setShowEditModal' | 'setHabitToEdit' | 'setEditModalOnSaved'> & Pick<ReturnType<typeof useHabitListQueries>, 'habitsById' | 'openHabit' | 'selectedDateStr'>

export function useHabitListEditState({ habitToEdit, setShowEditModal, setHabitToEdit, setEditModalOnSaved }: Pick<HabitListEditStateInputs, 'habitToEdit' | 'setShowEditModal' | 'setHabitToEdit' | 'setEditModalOnSaved'>, { habitsById, openHabit, selectedDateStr }: Pick<HabitListEditStateInputs, 'habitsById' | 'openHabit' | 'selectedDateStr'>) {
  const editHabitLockedGeneral = ((): boolean | null => {
    if (!habitToEdit) return null
    if (habitToEdit.parentId) {
      return habitsById.get(habitToEdit.parentId)?.isGeneral ?? null
    }
    for (const candidate of habitsById.values()) {
      if (candidate.parentId === habitToEdit.id) return candidate.isGeneral
    }
    return null
  })()

  function openDetail(habit: NormalizedHabit) {
    openHabit(habit.id, selectedDateStr)
  }

  const handleEditModalOpenChange = useCallback((open: boolean) => {
    setShowEditModal(open)
    if (!open) {
      setHabitToEdit(null)
      setEditModalOnSaved(null)
    }
  }, [setEditModalOnSaved, setHabitToEdit, setShowEditModal])
  return { openDetail, handleEditModalOpenChange, editHabitLockedGeneral }
}

export function useHabitListHandle({ ref }: Pick<HabitListHandleInputs, 'ref'>, { collapseAll, expandAll, allCollapsed }: Pick<HabitListHandleInputs, 'collapseAll' | 'expandAll' | 'allCollapsed'>, { allLoadedIds }: Pick<HabitListHandleInputs, 'allLoadedIds'>, { markRecentlyCompleted }: Pick<HabitListHandleInputs, 'markRecentlyCompleted'>, { checkAndPromptParentLog, settleBulkHabitResolutions }: Pick<HabitListHandleInputs, 'checkAndPromptParentLog' | 'settleBulkHabitResolutions'>, { openBulkMove }: Pick<HabitListHandleInputs, 'openBulkMove'>) {
  useImperativeHandle(ref, () => ({
    collapseAll,
    expandAll,
    get allCollapsed() { return allCollapsed },
    get allLoadedIds() { return allLoadedIds },
    markRecentlyCompleted,
    checkAndPromptParentLog,
    settleBulkHabitResolutions,
    openBulkMove,
  }))
}

export const useHabitRecentCompletions = createUseHabitRecentCompletions({ useRef, useEffect, useCallback }, motionDurations.micro)
