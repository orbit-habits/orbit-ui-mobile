import type { QueryClient } from '@tanstack/query-core'
import { habitKeys } from '../query/keys'
import { queryRetryDelay } from '../query/retry'
import type { HabitDetail, NormalizedHabit } from '../types/habit'
import { formatAPIDate } from '../utils/dates'
import {
  canRevealCompletedDrillChildren,
  countCompletedDrillChildren,
  getDrillParent,
  getDrillRefreshIds,
  getVisibleDrillChildren,
  loadDrillChildren,
  mergeDrillChildrenMap,
  mergeDrillSettlementHabits,
  type NormalizedDrillDetail,
} from '../utils/drill-navigation'
import { getFriendlyErrorMessage } from '../utils/error-utils'
import type { HabitVisibilityOptions, HabitVisibilityView } from '../utils/habit-visibility'
import type { StateHook } from './state-adapter'

export interface DrillNavigationState {
  drillStack: string[]
  currentParentId: string | null
  currentParent: NormalizedHabit | null
  drillChildren: NormalizedHabit[]
  settlementHabitsById: Map<string, NormalizedHabit>
  settlementUpdatedAtById: Map<string, number>
  hasUnfilteredChildren: boolean
  canRevealCompletedChildren: boolean
  completedCount: number
  drillLoading: boolean
  drillError: string
  drillInto: (habitId: string) => Promise<void>
  drillBack: () => void
  drillReset: () => void
  refreshCurrent: () => Promise<void>
  getDrillChildren: (parentId: string) => NormalizedHabit[]
}

type DrillStateHook = StateHook

interface DrillNavigationAdapters {
  useDrillState: DrillStateHook
  useState: DrillStateHook
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  useMemo: <Value>(calculate: () => Value, dependencies: readonly unknown[]) => Value
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useRef: <Value>(initial: Value) => { current: Value }
  useQueryClient: () => QueryClient
  useTranslate: () => (key: string, values?: Record<string, string | number | Date>) => string
  fetchHabitDetail: (habitId: string) => Promise<HabitDetail>
  shouldRetryDetail: (failureCount: number, error: unknown) => boolean
}

function mergeRefreshedSettlementTimestamps(
  previous: Map<string, number>,
  refreshed: readonly NormalizedDrillDetail[],
  lastUpdated: number,
): Map<string, number> {
  const next = new Map(previous)
  for (const normalized of refreshed) {
    next.set(normalized.parent.id, lastUpdated)
    for (const children of normalized.childrenByParent.values()) {
      for (const child of children) next.set(child.id, lastUpdated)
    }
  }
  return next
}

function releaseSettlementTimestamps(
  previous: Map<string, number>,
  drillHabitsById: ReadonlyMap<string, NormalizedHabit>,
  lastUpdated: number,
): Map<string, number> {
  const next = new Map(previous)
  for (const id of drillHabitsById.keys()) next.set(id, lastUpdated)
  return next
}

export function createUseDrillNavigationCore({
  useDrillState,
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useQueryClient,
  useTranslate,
  fetchHabitDetail,
  shouldRetryDetail,
}: DrillNavigationAdapters) {
  return function useDrillNavigationCore(
    habitsById: Map<string, NormalizedHabit>,
    lastUpdated: number,
    visibilityOptions?: HabitVisibilityOptions,
    view: HabitVisibilityView = 'all',
    todayStr = formatAPIDate(new Date()),
  ): DrillNavigationState {
    const queryClient = useQueryClient()
    const t = useTranslate()
    const [drillStack, setDrillStack] = useDrillState<string[]>(() => [])
    const [drillChildrenMap, setDrillChildrenMap] = useDrillState(() => new Map<string, NormalizedHabit[]>())
    const [drillHabitsById, setDrillHabitsById] = useDrillState(() => new Map<string, NormalizedHabit>())
    const [settlementUpdatedAtById, setSettlementUpdatedAtById] = useDrillState(() => new Map<string, number>())
    const [drillLoading, setDrillLoading] = useDrillState(false)
    const [drillError, setDrillError] = useDrillState('')

    const [drillView, setDrillView] = useState(view)
    if (drillView !== view) {
      setDrillView(view)
      setDrillStack([])
      setDrillChildrenMap(new Map())
      setDrillHabitsById(new Map())
      setSettlementUpdatedAtById(new Map())
      setDrillLoading(false)
      setDrillError('')
    }

    const currentParentId = drillStack.at(-1) ?? null
    const activeParentIdRef = useRef<string | null>(null)
    const requestIdRef = useRef(0)
    const settlementRequestIdRef = useRef(0)
    const feedbackPendingRef = useRef(false)
    useEffect(() => {
      activeParentIdRef.current = currentParentId
    }, [currentParentId])

    useEffect(() => () => {
      requestIdRef.current += 1
      settlementRequestIdRef.current += 1
      feedbackPendingRef.current = false
      const parentId = activeParentIdRef.current
      activeParentIdRef.current = null
      if (parentId) void queryClient.cancelQueries({ queryKey: habitKeys.detail(parentId), exact: true })
    }, [queryClient, view])

    const currentParent = useMemo(
      () => getDrillParent(currentParentId, habitsById, drillHabitsById, drillChildrenMap),
      [currentParentId, habitsById, drillHabitsById, drillChildrenMap],
    )

    const selectChildren = useCallback(
      (parentId: string): NormalizedHabit[] =>
        visibilityOptions
          ? getVisibleDrillChildren(parentId, drillChildrenMap, visibilityOptions, todayStr)
          : drillChildrenMap.get(parentId) ?? [],
      [drillChildrenMap, visibilityOptions, todayStr],
    )

    const drillChildren = useMemo(
      () => (currentParentId ? selectChildren(currentParentId) : []),
      [currentParentId, selectChildren],
    )
    const hasUnfilteredChildren = currentParentId ? (drillChildrenMap.get(currentParentId)?.length ?? 0) > 0 : false
    const canRevealCompletedChildren = currentParentId !== null && drillChildren.length === 0 && visibilityOptions
      ? canRevealCompletedDrillChildren(currentParentId, drillChildrenMap, visibilityOptions, todayStr)
      : false
    const completedCount = countCompletedDrillChildren(
      drillChildren,
      visibilityOptions?.selectedDate || todayStr,
      visibilityOptions?.recentlyCompletedDates,
    )

    const loadDetail = useCallback(
      (detailId: string) => {
        void queryClient.cancelQueries({ queryKey: habitKeys.detail(detailId), exact: true })
        return loadDrillChildren(
          detailId,
          (parentId) => queryClient.fetchQuery({
            queryKey: habitKeys.detail(parentId),
            queryFn: () => fetchHabitDetail(parentId),
            staleTime: 0,
            networkMode: 'always',
            retry: shouldRetryDetail,
            retryDelay: queryRetryDelay,
          }),
          todayStr,
        )
      },
      [queryClient, todayStr],
    )

    const fetchDrillChildren = useCallback(
      async (habitId: string | null, silent = false, refreshSettlement = false) => {
        if (!refreshSettlement && activeParentIdRef.current !== habitId) return
        const detailIds = getDrillRefreshIds(habitId, drillHabitsById, refreshSettlement)
        if (detailIds.length === 0) return
        const requestId = ++requestIdRef.current
        const settlementRequestId = ++settlementRequestIdRef.current
        const isActiveNavigation = () => requestIdRef.current === requestId && activeParentIdRef.current === habitId
        const canCommitSettlement = () => settlementRequestIdRef.current === settlementRequestId && (refreshSettlement || isActiveNavigation())
        const showFeedback = !silent || feedbackPendingRef.current
        feedbackPendingRef.current = showFeedback
        if (showFeedback) setDrillLoading(true)
        try {
          const refreshed = await Promise.all(detailIds.map(loadDetail))
          if (!canCommitSettlement()) return
          setDrillHabitsById((previous) => refreshed.reduce((current, normalized) => mergeDrillSettlementHabits(current, normalized), previous))
          setSettlementUpdatedAtById((previous) => mergeRefreshedSettlementTimestamps(previous, refreshed, lastUpdated))
          setDrillChildrenMap((previous) => refreshed.reduce((current, normalized) => mergeDrillChildrenMap(current, normalized.childrenByParent), previous))
          if (isActiveNavigation()) setDrillError('')
        } catch (err: unknown) {
          if (!canCommitSettlement()) return
          // WHY: Failed and offline refreshes must release settlement against cached children. https://github.com/orbit-habits/orbit-tickets/issues/1984
          setSettlementUpdatedAtById((previous) => releaseSettlementTimestamps(previous, drillHabitsById, lastUpdated))
          if (showFeedback && isActiveNavigation()) {
            setDrillError(getFriendlyErrorMessage(err, t, 'errors.fetchSubHabits', 'subHabit'))
          }
        } finally {
          if (requestIdRef.current === requestId) {
            feedbackPendingRef.current = false
            setDrillLoading(false)
          }
        }
      },
      [drillHabitsById, lastUpdated, loadDetail, setDrillChildrenMap, setDrillError, setDrillHabitsById, setDrillLoading, setSettlementUpdatedAtById, t],
    )

    const drillInto = useCallback(
      async (habitId: string) => {
        requestIdRef.current += 1
        feedbackPendingRef.current = false
        setDrillError('')
        setDrillLoading(false)
        activeParentIdRef.current = habitId
        setDrillStack((previous) => [...previous, habitId])
        if (!drillChildrenMap.has(habitId)) {
          await fetchDrillChildren(habitId, false, drillHabitsById.size > 0)
        }
      },
      [drillChildrenMap, drillHabitsById, fetchDrillChildren, setDrillError, setDrillLoading, setDrillStack],
    )

    const drillBack = useCallback(() => {
      requestIdRef.current += 1
      feedbackPendingRef.current = false
      activeParentIdRef.current = null
      setDrillLoading(false)
      setDrillStack((previous) => (previous.length > 0 ? previous.slice(0, -1) : previous))
    }, [setDrillLoading, setDrillStack])

    const drillReset = useCallback(() => {
      requestIdRef.current += 1
      settlementRequestIdRef.current += 1
      feedbackPendingRef.current = false
      activeParentIdRef.current = null
      setDrillLoading(false)
      setDrillStack((previous) => (previous.length === 0 ? previous : []))
      setDrillChildrenMap((previous) => (previous.size === 0 ? previous : new Map()))
      setDrillHabitsById((previous) => (previous.size === 0 ? previous : new Map()))
      setSettlementUpdatedAtById((previous) => (previous.size === 0 ? previous : new Map()))
    }, [setDrillChildrenMap, setDrillHabitsById, setDrillLoading, setDrillStack, setSettlementUpdatedAtById])

    const refreshCurrent = useCallback(async () => {
      if (!currentParentId) return
      await fetchDrillChildren(currentParentId, drillError === '', true)
    }, [currentParentId, drillError, fetchDrillChildren])

    const lastUpdatedRef = useRef(lastUpdated)
    useEffect(() => {
      if (lastUpdated === lastUpdatedRef.current) return
      lastUpdatedRef.current = lastUpdated
      const settlementRequestId = settlementRequestIdRef.current
      void Promise.resolve().then(() => {
        if (settlementRequestIdRef.current === settlementRequestId) return fetchDrillChildren(currentParentId, true, true)
      })
    }, [lastUpdated, currentParentId, fetchDrillChildren])

    return {
      drillStack,
      currentParentId,
      currentParent,
      drillChildren,
      settlementHabitsById: drillHabitsById,
      settlementUpdatedAtById,
      hasUnfilteredChildren,
      canRevealCompletedChildren,
      completedCount,
      drillLoading,
      drillError,
      drillInto,
      drillBack,
      drillReset,
      refreshCurrent,
      getDrillChildren: selectChildren,
    }
  }
}
