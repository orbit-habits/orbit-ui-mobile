import { useAppToast } from '@/hooks/use-app-toast'
import { KeyboardAwareFlatList,KeyboardAwareScrollHost } from '@/components/ui/keyboard-aware-scroll-view'
import { HabitListMotionRow } from '@/components/motion/habit-list-row'
import { ContentFade } from '@/components/motion/content-fade'
import { BulkMotionScope } from '@/components/habit-list/bulk-motion-scope'
import { TodayLaunchContent } from '@/components/today/today-launch-content'
import { forwardRef,memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactElement,type RefObject } from 'react'
import { View,Text,Platform } from 'react-native'
import { ListRefreshControl } from './habit-list/list-refresh-control'
import { useTranslation } from 'react-i18next'
import DraggableFlatList,{ type RenderItemParams } from 'react-native-draggable-flatlist'
import { asNextOccurrence,canSkipHabitOnDate,createAllViewNextDateReader,computeHabitReorderPositions,formatAPIDate,rescheduleWay,type HabitFlowStepKey,type HabitResolution } from '@orbit/shared/utils'
import { SceneSlot } from '@/components/kit/scene-slot'
import { Caption } from '@/components/kit/words'
import { TodayDial } from '@/components/today/today-dial'
import type { SkipChoice } from '@orbit/shared/hooks'
import type { NormalizedHabit,HabitsFilter,BulkMoveHabitParentResult } from '@orbit/shared/types/habit'
import type { TodayLayout } from '@orbit/shared/stores'
import { useUIStore } from '@/stores/ui-store'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { RescheduleSheet } from '@/components/habits/reschedule-sheet'
import { SkipToDaySheet } from '@/components/habits/skip-to-day-sheet'
import { HabitRow,type HabitRowProps } from '@/components/habits/habit-row'
import { HabitListSkeleton } from '@/components/habit-list/habit-list-skeleton'
import { HabitListConfirmDialogs } from './habit-list/confirm-dialogs'
import { HabitListEmptyState,HabitListFrequencyEmptyState,HabitListNothingOpen } from './habit-list/empty-state'
import { HabitDrill } from './habit-list/habit-drill'
import { MoveParentDialog } from './habit-list/move-parent-dialog'
import type { DragItem } from './habit-list/tree-helpers'
import type { createStyles } from './habit-list/styles'
import { SearchEmpty } from '@/components/search/search-results'
import { useHabitListCollapse,useHabitListRoots,useHabitRecentCompletions,useHabitListMoveActions,useHabitListQueries,useHabitListScroll,useHabitListModalState,useHabitListDrill,useHabitListSubHabitActions,useHabitListProgress,useHabitListAccount,useHabitListPresentation,useHabitListItems,useHabitListCollapseState,useHabitListSelectionState,useHabitRecentCompletionState,useHabitListMoveState,useHabitListVisibility,useHabitMoveParentSelection,useHabitListHandle,useHabitListRescheduleMove,useHabitRowState,useHabitListRows,type HabitListRow,type HabitRowState } from './habits/use-habit-list-state'
import { useParentPromptQueue } from './habits/use-parent-prompt-queue'
import { useHabitListConfirmations } from './habits/use-habit-list-confirmations'
import { useHabitListDrag } from './habits/use-habit-list-drag'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'

export interface HabitListProps {
  view?: 'today' | 'all' | 'general'
  /** How Today shows its habits: the orbit, or the list with the round control at the left. */
  todayLayout?: TodayLayout
  filters: HabitsFilter
  selectedDate?: Date
  showCompleted: boolean
  onShowCompleted?: () => void
  searchQuery?: string
  onClearSearch?: () => void
  isSelectMode?: boolean
  onBulkMove?: (habitIds: string[], parentId: string | null) => Promise<BulkMoveHabitParentResult | undefined>
  selectedHabitIds?: Set<string>
  listFooter?: ReactElement | null
  onCreatePress: () => void
  onDetailHabit?: (habit: NormalizedHabit) => void
  onEditHabit?: (
    habit: NormalizedHabit,
    onSaved?: () => void | Promise<void>,
    startStep?: HabitFlowStepKey,
  ) => void
  onScrollBeginDrag?: () => void
  /** Notified with the vertical scroll offset of the active list, so a parent can
   * gate a scroll-to-top affordance once a long list has been scrolled. */
  onScroll?: (offsetY: number) => void
  /** Notified whenever the all-collapsed status changes. Parents can mirror
   * this in render-time state (refs cannot be read during render). */
  onAllCollapsedChange?: (allCollapsed: boolean) => void
  onSurfaceOpenChange?: (open: boolean) => void
  /** Notified whenever the set of visible habit ids changes. Parents can
   * mirror this in render-time state. */
  onAllLoadedIdsChange?: (ids: Set<string>) => void
}

export interface RowActionHandlers {
  toggle: (habit: NormalizedHabit, intent: 'log' | 'unlog') => Promise<void>
  skip: (habit: NormalizedHabit, onStart?: (choice: SkipChoice) => void) => Promise<void>
  reschedule: (habit: NormalizedHabit) => void
  expand: (habitId: string) => void
  delete: (habitId: string) => void
  duplicate: (habit: NormalizedHabit) => void
  edit: (habit: NormalizedHabit, isDrillCard: boolean) => void
  move: (habitId: string) => void
  addChild: (habit: NormalizedHabit) => void
  drill: (habitId: string) => void
  enterSelectMode: (habitId: string) => void
  toggleSelection: (habitId: string) => void
  detail: (habit: NormalizedHabit) => void
  reorder: (habit: NormalizedHabit, direction: -1 | 1) => void
  canReorder: (habit: NormalizedHabit, direction: -1 | 1) => boolean
}

interface ActionRowProps extends Omit<HabitRowProps, 'actions'> {
  canSkip: boolean
  canReschedule: boolean
  hasSubHabits: boolean
  isDrillCard: boolean
  onLongPressCard?: () => void
  handlersRef: RefObject<RowActionHandlers>
  waitsForNextDate: boolean
}

function ActionRow({
  habit,
  waitsForNextDate,
  canSkip,
  canReschedule,
  hasSubHabits,
  isDrillCard,
  onLongPressCard,
  handlersRef,
  ...rowProps
}: Readonly<ActionRowProps>) {
  const latestRef = useRef({ habit, onLongPressCard })
  useLayoutEffect(() => {
    latestRef.current = { habit, onLongPressCard }
  }, [habit, onLongPressCard])
  const hasLongPress = Boolean(onLongPressCard)
  const actions = useMemo(() => {
    const habitId = habit.id
    return {
      onLog: () => handlersRef.current.toggle(latestRef.current.habit, 'log'),
      onUnlog: () => handlersRef.current.toggle(latestRef.current.habit, 'unlog'),
      onSkip: canSkip && !habit.isGeneral ? (onStart?: (choice: SkipChoice) => void) => handlersRef.current.skip(latestRef.current.habit, onStart) : undefined,
      onReschedule: canReschedule
        ? () => handlersRef.current.reschedule(latestRef.current.habit)
        : undefined,
      onToggleExpand: () => rowProps.drillInsteadOfExpand ? handlersRef.current.drill(habitId) : handlersRef.current.expand(habitId),
      onDelete: () => handlersRef.current.delete(habitId),
      onDuplicate: () => handlersRef.current.duplicate(latestRef.current.habit),
      onEdit: () => handlersRef.current.edit(latestRef.current.habit, isDrillCard),
      onMoveParent: () => handlersRef.current.move(habitId),
      onAddSubHabit: () => handlersRef.current.addChild(latestRef.current.habit),
      onDrillInto: hasSubHabits ? () => handlersRef.current.drill(habitId) : undefined,
      onEnterSelectMode: () => handlersRef.current.enterSelectMode(habitId),
      onDetail: () => handlersRef.current.detail(latestRef.current.habit),
      onToggleSelection: () => handlersRef.current.toggleSelection(habitId),
      onLongPressCard: hasLongPress
        ? () => latestRef.current.onLongPressCard?.()
        : undefined,
      onReorder: (direction: -1 | 1) => handlersRef.current.reorder(latestRef.current.habit, direction),
      canReorder: (direction: -1 | 1) => handlersRef.current.canReorder(latestRef.current.habit, direction),
    }
  }, [canSkip, canReschedule, rowProps.drillInsteadOfExpand, habit.isGeneral, habit.id, handlersRef, hasLongPress, hasSubHabits, isDrillCard])

  const { t } = useTranslation()
  const shown = useMemo(() => waitsForNextDate ? asNextOccurrence(habit) : habit, [waitsForNextDate, habit])
  const nextDate = waitsForNextDate ? { completionReadOnly: true, completionReason: t('habits.todayBoundary.doneToday') } : null
  return <HabitRow {...rowProps} {...nextDate} habit={shown} actions={actions} fillsCheckAtPress leavesAtSkip={!rowProps.hasChildren} />
}

type CollapseState = ReturnType<typeof useHabitListCollapseState>

function useSharedOpenCollapse(own: CollapseState, shared: boolean, openIds: ReadonlySet<string>, setOpenIds: (update: (previous: ReadonlySet<string>) => ReadonlySet<string>) => void, expandable: readonly string[]): CollapseState {
  const collapsedIds = useMemo(() => new Set(expandable.filter((id) => !openIds.has(id))), [expandable, openIds])
  const setCollapsedIds = useCallback<CollapseState['setCollapsedIds']>((update) => {
    setOpenIds((previousOpen) => {
      const previous = new Set(expandable.filter((id) => !previousOpen.has(id)))
      const next = typeof update === 'function' ? update(previous) : update
      return new Set(expandable.filter((id) => !next.has(id)))
    })
  }, [expandable, setOpenIds])
  const sharedState = useMemo(() => ({ ...own, collapsedIds, setCollapsedIds }), [own, collapsedIds, setCollapsedIds])
  return shared ? sharedState : own
}

export interface HabitListHandle {
  allCollapsed: boolean
  allLoadedIds: Set<string>
  openBulkMove: () => void
  collapseAll: () => void
  expandAll: () => void
  markRecentlyCompleted: (habitId: string) => void
  checkAndPromptParentLog: (childHabitId: string) => void
  settleBulkHabitResolutions: (resolutions: readonly HabitResolution[], date: string) => void
  refetch: () => void
  scrollToOffset: (offset: number, animated?: boolean) => void
}

const KEYBOARD_SHOULD_PERSIST_TAPS = 'handled'

const NO_ITEMS: HabitListRow[] = []
const LIST_WINDOW = { initialNumToRender: 10, maxToRenderPerBatch: 8, windowSize: 7 } as const
const HOME_SCENE = { act: 'home' } as const

interface HabitListCellContext {
  view: NonNullable<HabitListProps['view']>
  measure: (id: string, height: number) => void
  isDndEnabled: boolean
  styles: ReturnType<typeof createStyles>
  renderRowCard: ReturnType<typeof useHabitRowRendering>['renderRowCard']
  prepareDrag: ReturnType<typeof useHabitListDrag>['prepareDrag']
}

/** Memo, because a list calls `renderItem` again: https://reactnative.dev/docs/optimizing-flatlist-configuration#use-memo */
const HabitListCell = memo(function HabitListCell({ row, drag, context }: Readonly<{ row: HabitListRow; drag?: () => void; context: HabitListCellContext }>) {
  const { view, styles, isDndEnabled, renderRowCard, prepareDrag } = context
  return (
    <HabitListMotionRow id={row.id} phase={row.phase} shift={row.shift} turn={row.turn} measure={context.measure} positionMotion={view === 'all'}>
      {row.heading ? <Text accessibilityRole="header" style={styles.dateGroupHeading}>{row.heading}</Text> : null}
      <TodayLaunchContent enabled={view === 'today' && row.isFirst} fromCache={row.fromCache} empty={false}>
        {renderRowCard(row.habit, row.depth, row.hasChildren, row.hasSubHabits, row, {
          onLongPressCard: isDndEnabled && drag ? () => prepareDrag(row, drag) : undefined,
          panelEnd: row.panelEnd,
        })}
      </TodayLaunchContent>
    </HabitListMotionRow>
  )
})

function renderDayListEmptyState(
  isCountLoaded: boolean,
  accountCount: number,
  renderFirstRun: () => ReactElement,
  sectionInsetStyle: ReturnType<typeof createStyles>['sectionInset'],
  frequencyUnit: HabitsFilter['frequencyUnit'],
): ReactElement | null {
  if (frequencyUnit) return <HabitListFrequencyEmptyState frequencyUnit={frequencyUnit} />
  if (isCountLoaded && accountCount === 0) return renderFirstRun()
  return <View style={sectionInsetStyle}><HabitListNothingOpen /></View>
}

export const HabitList = forwardRef<HabitListHandle, HabitListProps>(
  function HabitList(
    {
      view = 'today',
      todayLayout = 'orbit',
      filters,
      selectedDate: requestedDate,
      showCompleted,
      onShowCompleted,
      searchQuery,
      onClearSearch,
      isSelectMode,
      selectedHabitIds,
      onBulkMove,
      listFooter = null,
      onCreatePress,
      onDetailHabit,
      onEditHabit,
      onScrollBeginDrag,
      onScroll,
      onAllCollapsedChange,
      onSurfaceOpenChange,
      onAllLoadedIdsChange,
    },
    ref,
  ) {
    const state = useHabitListModel({ view, todayLayout, filters, requestedDate, showCompleted, onShowCompleted, searchQuery, onClearSearch, isSelectMode, selectedHabitIds, onBulkMove, listFooter, onCreatePress, onDetailHabit, onEditHabit, onScrollBeginDrag, onScroll, onAllCollapsedChange: view === 'today' ? undefined : onAllCollapsedChange, onSurfaceOpenChange, onAllLoadedIdsChange, ref })
    const { t, styles } = state.account
    const { scrollContainerRef, revealListFocus, bulkBarStyle, handleMainListOffsetChange } = state.scroll
    const { launchFromCache } = state.queries
    const { drill } = state
    const { listExtraData } = state.selection
    const { cellMotion, scope } = state.motion
    const { measureList } = state.items
    const { rows, renderItem } = state.rowItems
    const { keyExtractor, listFooterComponent } = state.empty
    const { refreshControl } = state.refresh
    const { listHeaderComponent } = state.emptyRendering
    const { renderCurrentViewEmptyState } = state.rendering
    const { isDraggingList, handleDragEnd } = state.drag
    const status = getHabitListStatus(state)
    const { dial } = state
    const listChosen = view === 'today' && todayLayout === 'list'
    const dialShown = !listChosen && view === 'today' && !drill.currentParentId && !isSelectMode && !searchQuery?.trim() && status === 'ready' && dial.roots.length > 0
    const commonOverlays = <><HabitListOverlays state={state} />{dialShown || isSelectMode || listChosen ? null : <SceneSlot scene={HOME_SCENE} talk />}</>
    const dialAllCollapsed = state.dial.collapse.allCollapsed
    useEffect(() => { if (view === 'today') onAllCollapsedChange?.(dialAllCollapsed) }, [view, dialAllCollapsed, onAllCollapsedChange])
    if (drill.currentParentId) return <BulkMotionScope scope={scope}>{renderHabitDrillState({ ...state, commonOverlays })}</BulkMotionScope>
    if (view === 'all') return <BulkMotionScope scope={scope}>{renderHabitAllState({ ...state, commonOverlays })}</BulkMotionScope>
    if (dialShown) {
      return (
        <BulkMotionScope scope={scope}>
          <TodayLaunchContent enabled fromCache={launchFromCache} empty={false} fill><TodayDial
            roots={dial.roots}
            getVisibleChildren={dial.getVisibleChildren}
            getChildrenProgress={dial.getChildrenProgress}
            openIds={dial.openIds}
            onToggleOpen={dial.toggleOpen}
            recentlyCompletedIds={dial.recentlyCompletedIds}
            handlers={dial.handlers}
            onReorder={dial.reorder}
            canReorder={dial.canReorder}
            selectedDateStr={state.account.selectedDateStr}
            todayStr={state.account.todayStr}
            movesTurn={state.account.movesTurn}
          /></TodayLaunchContent>
          {commonOverlays}
        </BulkMotionScope>
      )
    }
    return (
      <BulkMotionScope scope={scope}>
        <ContentFade key="habits" fill><KeyboardAwareScrollHost scrollRef={scrollContainerRef} contentContainerStyle={[styles.listContent, bulkBarStyle]}>{keyboard => <DraggableFlatList
          {...keyboard}
          {...cellMotion}
          ref={scrollContainerRef}
          accessibilityLabel={t('habits.sectionLabel')}
          onLayout={event => { keyboard.onLayout?.(event); measureList(event) }}
          onFocus={revealListFocus}
          data={status === 'ready' ? rows : NO_ITEMS}
          accessibilityState={{ busy: status === 'loading' || state.refresh.pending }}
          keyboardShouldPersistTaps={KEYBOARD_SHOULD_PERSIST_TAPS}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          extraData={listExtraData}
          testID={isDraggingList ? 'dragging-habit-list' : 'habit-list'}
          refreshControl={refreshControl}
          onDragEnd={(params) => void handleDragEnd(params)}
          ListHeaderComponent={listHeaderComponent}
          ListFooterComponent={listFooterComponent}
          ListEmptyComponent={status === 'ready' ? <TodayLaunchContent enabled={view === 'today'} fromCache={launchFromCache} empty>{renderCurrentViewEmptyState()}</TodayLaunchContent> : renderHabitListStatusBody(state, status)}
          // WHY: DraggableFlatList overwrites any caller onScroll with its own reanimated handler; onScrollOffsetChange is its supported scroll-offset API https://github.com/computerjazz/react-native-draggable-flatlist/blob/v4.0.3/src/components/DraggableFlatList.tsx#L396
          onScrollOffsetChange={offset => { keyboard.onScrollOffsetChange(offset); handleMainListOffsetChange(offset) }}
          onScrollBeginDrag={onScrollBeginDrag}
          showsVerticalScrollIndicator={false}
          {...LIST_WINDOW}
        />}</KeyboardAwareScrollHost></ContentFade>
        {commonOverlays}
      </BulkMotionScope>
    )
  },
)

export type HabitListHandleInputs = { ref: React.ForwardedRef<HabitListHandle> } & Pick<ReturnType<typeof useHabitListCollapse>, 'allCollapsed' | 'collapseAll' | 'expandAll'> & Pick<ReturnType<typeof useHabitListRoots>, 'allLoadedIds'> & Pick<ReturnType<typeof useHabitRecentCompletions>, 'markRecentlyCompleted'> & Pick<ReturnType<typeof useParentPromptQueue>, 'checkAndPromptParentLog'> & Pick<ReturnType<typeof useParentPromptQueue>, 'settleBulkHabitResolutions'> & Pick<ReturnType<typeof useHabitListMoveActions>, 'openBulkMove'> & Pick<ReturnType<typeof useHabitListQueries>, 'refetch'> & Pick<ReturnType<typeof useHabitListScroll>, 'scrollContainerRef' | 'allListRef' | 'drillListRef'>

type HabitRowActionsInputs = Pick<ReturnType<typeof useParentPromptQueue>, 'handleDirectToggle' | 'skipHabit'> & Pick<ReturnType<typeof useHabitListModalState>, 'setHabitToReschedule' | 'setShowRescheduleSheet' | 'setHabitToMove'> & Pick<ReturnType<typeof useHabitListCollapse>, 'toggleExpand'> & { confirmations: ReturnType<typeof useHabitListConfirmations> } & Pick<HabitListProps, 'onEditHabit' | 'isSelectMode' | 'onDetailHabit'> & Pick<ReturnType<typeof useHabitListDrill>, 'drill'> & Pick<ReturnType<typeof useHabitListMoveActions>, 'openMoveParentDialog'> & Pick<ReturnType<typeof useHabitListSubHabitActions>, 'startAddSubHabit'> & Pick<ReturnType<typeof useHabitListQueries>, 'toggleSelectMode' | 'toggleSelectionCascade'> & Pick<ReturnType<typeof useHabitListRoots>, 'getDescendantIds'>

function useHabitRowActions(reorderRef: RefObject<Pick<RowActionHandlers, 'reorder' | 'canReorder'>>, { handleDirectToggle, skipHabit }: Pick<HabitRowActionsInputs, 'handleDirectToggle' | 'skipHabit'>, { setHabitToReschedule, setShowRescheduleSheet, setHabitToMove }: Pick<HabitRowActionsInputs, 'setHabitToReschedule' | 'setShowRescheduleSheet' | 'setHabitToMove'>, { toggleExpand }: Pick<HabitRowActionsInputs, 'toggleExpand'>, confirmations: HabitRowActionsInputs['confirmations'], { onEditHabit, isSelectMode, onDetailHabit }: Pick<HabitRowActionsInputs, 'onEditHabit' | 'isSelectMode' | 'onDetailHabit'>, { drill }: Pick<HabitRowActionsInputs, 'drill'>, { openMoveParentDialog }: Pick<HabitRowActionsInputs, 'openMoveParentDialog'>, { startAddSubHabit }: Pick<HabitRowActionsInputs, 'startAddSubHabit'>, { toggleSelectMode, toggleSelectionCascade }: Pick<HabitRowActionsInputs, 'toggleSelectMode' | 'toggleSelectionCascade'>, { getDescendantIds }: Pick<HabitRowActionsInputs, 'getDescendantIds'>) {
  const rowActionHandlers: RowActionHandlers = {
    toggle: handleDirectToggle,
    skip: skipHabit,
    reschedule: (habit) => {
      if (rescheduleWay(habit, { readOnly: false, done: false }) === 'move') { setHabitToMove(habit); return }
      setHabitToReschedule(habit)
      setShowRescheduleSheet(true)
    },
    expand: toggleExpand,
    delete: confirmations.promptDelete,
    duplicate: confirmations.promptDuplicate,
    edit: (habit, isDrillCard) => onEditHabit?.(
      habit,
      isDrillCard ? () => drill.refreshCurrent() : undefined,
    ),
    move: openMoveParentDialog,
    addChild: startAddSubHabit,
    drill: (habitId) => { void drill.drillInto(habitId) },
    enterSelectMode: (habitId) => {
      if (!isSelectMode) toggleSelectMode()
      toggleSelectionCascade(habitId, getDescendantIds)
    },
    toggleSelection: (habitId) =>
      toggleSelectionCascade(habitId, getDescendantIds),
    detail: (habit) => onDetailHabit?.(habit),
    reorder: (habit, direction) => reorderRef.current.reorder(habit, direction),
    canReorder: (habit, direction) => reorderRef.current.canReorder(habit, direction),
  }
  const rowActionHandlersRef = useRef(rowActionHandlers)
  useLayoutEffect(() => {
    rowActionHandlersRef.current = rowActionHandlers
  })
  return { rowActionHandlersRef }
}

type HabitRowRenderingInputs = Pick<ReturnType<typeof useHabitListAccount>, 'selectedDateStr' | 'todayStr' | 'rowDate' | 'movesTurn'> & Pick<ReturnType<typeof useHabitListItems>, 'maxInlineDepth'> & Pick<HabitListProps, 'isSelectMode'> & Pick<ReturnType<typeof useHabitRowActions>, 'rowActionHandlersRef'>

function useHabitRowRendering(readRowState: ReturnType<typeof useHabitRowState>, { selectedDateStr, todayStr, rowDate, movesTurn }: Pick<HabitRowRenderingInputs, 'selectedDateStr' | 'todayStr' | 'rowDate' | 'movesTurn'>, { maxInlineDepth }: Pick<HabitRowRenderingInputs, 'maxInlineDepth'>, { isSelectMode }: Pick<HabitRowRenderingInputs, 'isSelectMode'>, { rowActionHandlersRef }: Pick<HabitRowRenderingInputs, 'rowActionHandlersRef'>, todayList: boolean) {
  const renderRowCard = useCallback(
    (
      habit: NormalizedHabit,
      depth: number,
      hasChildren: boolean,
      hasSubHabits: boolean,
      state: HabitRowState,
      options?: {
        isDrillCard?: boolean
        onLongPressCard?: () => void
        panelEnd?: boolean
      },
    ) => {
      const row = (
        <ActionRow
          key={habit.id}
          habit={habit}
          canSkip={canSkipHabitOnDate(habit, selectedDateStr, todayStr)}
          canReschedule={rescheduleWay(habit, { readOnly: false, done: false, movesTurn }) !== null}
          structuralColumn
          selectedDate={rowDate}
          today={todayStr}
          depth={depth}
          drillInsteadOfExpand={Boolean(options?.isDrillCard) || depth >= maxInlineDepth}
          panelEnd={options?.panelEnd}
          hasChildren={hasChildren}
          isExpanded={!options?.isDrillCard && depth < maxInlineDepth && !state.isCollapsed}
          childrenDone={state.childrenDone}
          childrenTotal={state.childrenTotal}
          isSelectMode={isSelectMode}
          leadCheck={todayList && !isSelectMode}
          isSelected={state.isSelected}
          hasSubHabits={hasSubHabits}
          isDrillCard={Boolean(options?.isDrillCard)}
          onLongPressCard={options?.onLongPressCard}
          handlersRef={rowActionHandlersRef}
          waitsForNextDate={state.waitsForNextDate}
        />
      )

      return row
    },
    [selectedDateStr, todayStr, rowDate, movesTurn, maxInlineDepth, isSelectMode, rowActionHandlersRef, todayList],
  )
  const renderHabitCard = useCallback(
    (habit: NormalizedHabit, depth: number, hasChildren: boolean, hasSubHabits: boolean, options?: { isDrillCard?: boolean }) =>
      renderRowCard(habit, depth, hasChildren, hasSubHabits, readRowState(habit, hasChildren), options),
    [renderRowCard, readRowState],
  )
  return { renderRowCard, renderHabitCard }
}

type HabitListItemRenderingInputs = Pick<ReturnType<typeof useHabitListPresentation>, 'presentation'> & Pick<ReturnType<typeof useHabitListItems>, 'isDndEnabled'> & { view: NonNullable<HabitListProps['view']> } & Pick<ReturnType<typeof useHabitListAccount>, 'styles'> & Pick<ReturnType<typeof useHabitRowRendering>, 'renderRowCard'> & { drag: ReturnType<typeof useHabitListDrag> }

function useHabitListItemRendering({ presentation }: Pick<HabitListItemRenderingInputs, 'presentation'>, { view }: Pick<HabitListItemRenderingInputs, 'view'>, { styles }: Pick<HabitListItemRenderingInputs, 'styles'>, { renderRowCard }: Pick<HabitListItemRenderingInputs, 'renderRowCard'>, { isDndEnabled }: Pick<HabitListItemRenderingInputs, 'isDndEnabled'>, dragState: HabitListItemRenderingInputs['drag']) {
  const prepareDragRef = useRef(dragState.prepareDrag)
  useLayoutEffect(() => {
    prepareDragRef.current = dragState.prepareDrag
  })
  const prepareDrag = useCallback((item: DragItem, drag: () => void) => prepareDragRef.current(item, drag), [])
  const { measure } = presentation
  const context = useMemo<HabitListCellContext>(
    () => ({ view, measure, isDndEnabled, styles, renderRowCard, prepareDrag }),
    [view, measure, isDndEnabled, styles, renderRowCard, prepareDrag],
  )
  const renderItem = useCallback(
    ({ item, drag }: RenderItemParams<HabitListRow>) => <HabitListCell row={item} drag={drag} context={context} />,
    [context],
  )
  const renderAllItem = useCallback(({ item }: { item: HabitListRow }) => <HabitListCell row={item} context={context} />, [context])
  return { renderItem, renderAllItem }
}

type HabitListEmptyRenderingInputs = Pick<ReturnType<typeof useHabitListAccount>, 'styles' | 't'> & Pick<HabitListProps, 'searchQuery' | 'onClearSearch' | 'onCreatePress' | 'listFooter'> & { view: NonNullable<HabitListProps['view']> }

function useHabitListEmptyRendering({ styles, t }: Pick<HabitListEmptyRenderingInputs, 'styles' | 't'>, { searchQuery, onClearSearch, onCreatePress, view, listFooter }: Pick<HabitListEmptyRenderingInputs, 'searchQuery' | 'onClearSearch' | 'onCreatePress' | 'view' | 'listFooter'>) {
  const keyExtractor = useCallback((item: DragItem) => item.id, [])

  const renderEmptyState = useCallback(
    () => searchQuery?.trim() ? <SearchEmpty query={searchQuery.trim()} onClearSearch={onClearSearch} onCreate={onCreatePress} /> : (
      <HabitListEmptyState
        title={t(view === 'general' ? 'habits.emptyGeneral' : 'habits.emptyState')}
        description={view === 'today' ? t('habits.noHabitsBody') : ''}
        askAiLabel={t('habits.askAi')}
        onAskAi={() => useUIStore.getState().setAiConversationOpen(true)}
        actionLabel={t('habits.createManually')}
        onAction={onCreatePress}
        variant="primary"
      />
    ),
    [onClearSearch, onCreatePress, searchQuery, t, view],
  )

  const listHeaderComponent = useMemo(
    () =>
      view === 'general' ? (
        <View style={styles.sectionInset}>
          <View style={styles.generalCaption}><Caption>{t('habits.form.noSchedule')}</Caption></View>
        </View>
      ) : null,
    [styles.generalCaption, styles.sectionInset, t, view],
  )
  const listFooterComponent = useMemo(
    () => listFooter ? <View style={styles.sectionInset}>{listFooter}</View> : null,
    [listFooter, styles.sectionInset],
  )
  return { listHeaderComponent, listFooterComponent, renderEmptyState, keyExtractor }
}

type HabitListRefreshInputs = Pick<ReturnType<typeof useHabitListQueries>, 'isFetching' | 'isLoading' | 'refetch'>

function useHabitListRefresh({ isFetching, isLoading, refetch }: HabitListRefreshInputs, atTop: boolean) {
  const { t } = useTranslation()
  const { showSuccess, showError } = useAppToast()
  const refresh = useCallback(async () => {
    const result = await refetch()
    if (result.isError) showError(t('habits.loadError'))
    else if (result.isSuccess) showSuccess(t('habits.listUpdated'))
  }, [refetch, showError, showSuccess, t])
  const refreshControl = useMemo(
    () => (
      <ListRefreshControl
        enabled={atTop}
        refreshing={false}
        onRefresh={() => void refresh()}
        colors={['transparent']}
        progressBackgroundColor="transparent"
        tintColor="transparent"
        progressViewOffset={-192}
      />
    ),
    [refresh, atTop],
  )
  return { refreshControl, pending: isFetching && !isLoading }
}

function renderCurrentViewEmptyState(context: HabitListRenderingContext) {
  const { searchQuery, renderEmptyState, filters, view, accountHabitCount, styles, isFetching } = context

  if (searchQuery?.trim()) return isFetching ? null : renderEmptyState()
  if (filters.frequencyUnit) return <HabitListFrequencyEmptyState frequencyUnit={filters.frequencyUnit} />
  if (view !== 'today') return renderEmptyState()
  return renderDayListEmptyState(accountHabitCount.isLoaded, accountHabitCount.count, renderEmptyState, styles.sectionInset, filters.frequencyUnit)
}

type HabitListRenderingContext = Pick<HabitListProps, 'searchQuery' | 'filters'> & Pick<ReturnType<typeof useHabitListEmptyRendering>, 'renderEmptyState'> & { view: NonNullable<HabitListProps['view']> } & Pick<ReturnType<typeof useHabitListAccount>, 'accountHabitCount' | 'styles'> & Pick<ReturnType<typeof useHabitListQueries>, 'isFetching'>

function createHabitListRendering(context: HabitListRenderingContext) {
  return { renderCurrentViewEmptyState: renderCurrentViewEmptyState.bind(null, context) }
}

type HabitListModelInputs = { view: NonNullable<HabitListProps['view']> } & { todayLayout: TodayLayout } & Pick<HabitListProps, 'filters' | 'showCompleted' | 'onShowCompleted' | 'searchQuery' | 'onClearSearch' | 'isSelectMode' | 'selectedHabitIds' | 'onBulkMove' | 'listFooter' | 'onCreatePress' | 'onDetailHabit' | 'onEditHabit' | 'onScrollBeginDrag' | 'onScroll' | 'onAllCollapsedChange' | 'onSurfaceOpenChange' | 'onAllLoadedIdsChange'> & { requestedDate: HabitListProps['selectedDate'] } & { ref: React.ForwardedRef<HabitListHandle> }

function useHabitListModel(parameters: HabitListModelInputs) {
  const habitListAccount = useHabitListAccount(parameters)
  const habitListQueries = useHabitListQueries(parameters, habitListAccount)
  const ownCollapseState = useHabitListCollapseState()
  const habitRecentCompletionState = useHabitRecentCompletionState(habitListAccount)
  const habitListDrill = useHabitListDrill(habitListQueries, habitListAccount, parameters, habitRecentCompletionState)
  const list = habitListDrill.drill.currentParentId ?? parameters.view
  const [scrolledList, setScrolledList] = useState<string | null>(null)
  if (scrolledList !== null && scrolledList !== list) setScrolledList(null)
  const { onScroll: notifyScroll } = parameters
  const onScroll = useCallback((offset: number) => {
    if (Platform.OS === 'android') setScrolledList(offset > 0 ? list : null)
    notifyScroll?.(offset)
  }, [list, notifyScroll])
  const habitListScroll = useHabitListScroll({ ...parameters, onScroll })
  const confirmations = useHabitListConfirmations(habitListQueries)
  const habitListModalState = useHabitListModalState()
  const habitListMoveState = useHabitListMoveState()
  const habitListSelectionState = useHabitListSelectionState(parameters, habitRecentCompletionState)
  const habitListVisibility = useHabitListVisibility(habitListMoveState, habitListQueries, habitListAccount, parameters, habitRecentCompletionState)
  const habitRecentCompletions = useHabitRecentCompletions({ ...habitListAccount, ...habitRecentCompletionState })
  const habitListRoots = useHabitListRoots(habitListVisibility, parameters, habitListQueries, habitRecentCompletionState)
  const [dialOpenIds, setDialOpenIds] = useState<ReadonlySet<string>>(new Set())
  const dialExpandable = useMemo(() => [...habitListRoots.allLoadedIds].filter((id) => habitListRoots.getVisibleChildren(id).length > 0), [habitListRoots])
  // WHY: the list of Today opens the same parents as the orbit, so a switch of the view, a search and a selection keep each open parent where it was. https://github.com/orbit-habits/orbit-tickets/issues/3208
  const habitListCollapseState = useSharedOpenCollapse(ownCollapseState, parameters.view === 'today' && parameters.todayLayout === 'list', dialOpenIds, setDialOpenIds, dialExpandable)
  const habitListCollapse = useHabitListCollapse(habitListRoots, habitListCollapseState, parameters)
  const { view, showCompleted } = parameters
  const { recentlyCompletedIds } = habitRecentCompletionState
  const { todayStr } = habitListAccount
  const waitsForNextDate = useMemo(() => createAllViewNextDateReader(view, showCompleted, recentlyCompletedIds, todayStr), [view, showCompleted, recentlyCompletedIds, todayStr])
  const habitListItems = useHabitListItems(parameters, habitListRoots, habitListAccount, habitListScroll, habitListCollapseState, waitsForNextDate)
  const drag = useHabitListDrag(habitListCollapseState, habitListItems, habitListQueries)
  const habitListPresentation = useHabitListPresentation(drag, habitListAccount, parameters, habitListCollapseState)
  const habitListProgress = useHabitListProgress(habitListVisibility, parameters, habitListQueries)
  const habitMoveParentSelection = useHabitMoveParentSelection(habitListMoveState, habitListQueries, habitListAccount)
  const habitListMoveActions = useHabitListMoveActions(habitListMoveState, habitListQueries, parameters, habitMoveParentSelection, habitListAccount)
  const habitListSubHabitActions = useHabitListSubHabitActions(habitListCollapseState, habitListCollapse, habitListModalState)
  const habitListEmptyRendering = useHabitListEmptyRendering(habitListAccount, parameters)
  const habitListRefresh = useHabitListRefresh(habitListQueries, scrolledList === null && !drag.isDraggingList)
  const habitListRendering = createHabitListRendering({ ...parameters, ...habitListEmptyRendering, ...habitListAccount, isFetching: habitListQueries.isFetching })
  const parentPromptQueue = useParentPromptQueue({ additionalHabitsById: habitListDrill.drill.settlementHabitsById, additionalHabitsUpdatedAtById: habitListDrill.drill.settlementUpdatedAtById, ...habitListAccount, ...habitListQueries, ...habitListVisibility, ...parameters, ...habitRecentCompletions })
  const listShown = parameters.isSelectMode || Boolean(parameters.searchQuery?.trim())
  const { allCollapsed: listCollapsed, collapseAll: collapseList, expandAll: expandList } = habitListCollapse
  const dialCollapse = useMemo(() => ({
    allCollapsed: listShown ? listCollapsed : dialExpandable.length > 0 && dialExpandable.every((id) => !dialOpenIds.has(id)),
    collapseAll: () => { setDialOpenIds(new Set()); collapseList() },
    expandAll: () => { setDialOpenIds(new Set(dialExpandable)); expandList() },
  }), [listShown, listCollapsed, collapseList, expandList, dialExpandable, dialOpenIds])
  const siblingsOf = useCallback((habit: NormalizedHabit) => habit.parentId ? habitListRoots.getVisibleChildren(habit.parentId) : habitListRoots.visibleHabits, [habitListRoots])
  const canReorderHabit = useCallback((habit: NormalizedHabit, direction: -1 | 1) => {
    const siblings = siblingsOf(habit)
    const place = siblings.findIndex((item) => item.id === habit.id)
    return place >= 0 && siblings[place + direction] !== undefined
  }, [siblingsOf])
  const reorderHabit = useCallback((habit: NormalizedHabit, direction: -1 | 1) => {
    const siblings = siblingsOf(habit)
    const from = siblings.findIndex((item) => item.id === habit.id)
    const to = from + direction
    if (from < 0 || to < 0 || to >= siblings.length) return
    const flat: DragItem[] = siblings.map((item) => ({ id: item.id, parentId: item.parentId ?? null, habit: item, depth: habit.parentId ? 1 : 0, hasChildren: false, hasSubHabits: item.hasSubHabits }))
    const positions = computeHabitReorderPositions(flat, from, to, habitListQueries.habitsById, habitListQueries.getChildren)
    if (positions.length > 0) void habitListQueries.reorderHabitsMutation.mutateAsync({ positions }).catch(() => null)
  }, [siblingsOf, habitListQueries])
  useHabitListHandle(parameters, parameters.view === 'today' ? { ...habitListCollapse, ...dialCollapse } : habitListCollapse, habitListRoots, habitRecentCompletions, parentPromptQueue, habitListMoveActions, habitListQueries, habitListScroll)
  useResetOnTodayReset(() => {
    setDialOpenIds(new Set())
    if (!(parameters.view === 'today' && parameters.todayLayout === 'list')) habitListCollapse.expandAll()
    habitRecentCompletions.resetRecentlyCompleted()
    habitListDrill.drill.drillReset()
    habitListModalState.setShowSubHabitModal(false)
    habitListModalState.setSubHabitParent(null)
    habitListModalState.setShowRescheduleSheet(false)
    habitListModalState.setHabitToReschedule(null)
    habitListModalState.setHabitToMove(null)
    confirmations.cancelDelete()
    confirmations.cancelDuplicate()
    habitListMoveActions.closeMoveParentDialog()
    parentPromptQueue.dismissParentPrompts()
  })
  const rescheduleMove = useHabitListRescheduleMove(habitListQueries, habitListAccount, parentPromptQueue, habitListRoots)
  const reorderRef = useRef({ reorder: reorderHabit, canReorder: canReorderHabit })
  useLayoutEffect(() => { reorderRef.current = { reorder: reorderHabit, canReorder: canReorderHabit } })
  const habitRowActions = useHabitRowActions(reorderRef, parentPromptQueue, habitListModalState, habitListCollapse, confirmations, parameters, habitListDrill, habitListMoveActions, habitListSubHabitActions, habitListQueries, habitListRoots)
  const readRowState = useHabitRowState(habitListCollapseState, habitListSelectionState, habitListProgress, waitsForNextDate)
  const habitRowRendering = useHabitRowRendering(readRowState, habitListAccount, habitListItems, parameters, habitRowActions, parameters.view === 'today' && parameters.todayLayout === 'list')
  const rows = useHabitListRows({ motion: habitListPresentation.presentation, progress: habitListProgress, items: habitListItems,
    queries: habitListQueries, selection: habitListSelectionState, collapse: habitListCollapseState, waitsForNextDate })
  const habitListItemRendering = useHabitListItemRendering(habitListPresentation, parameters, habitListAccount, habitRowRendering, habitListItems, drag)
  const dial = {
    roots: habitListRoots.visibleHabits,
    getVisibleChildren: habitListRoots.getVisibleChildren,
    getChildrenProgress: habitListProgress.getChildrenProgress,
    openIds: dialOpenIds,
    toggleOpen: (id: string) => setDialOpenIds((previous) => { const next = new Set(previous); if (!next.delete(id)) next.add(id); return next }),
    recentlyCompletedIds: habitRecentCompletionState.recentlyCompletedIds,
    handlers: habitRowActions.rowActionHandlersRef,
    reorder: reorderHabit,
    canReorder: canReorderHabit,
    collapse: dialCollapse,
  }
  return { dial, drag, confirmations, parameters, account: habitListAccount, scroll: habitListScroll,
    queries: habitListQueries, drill: habitListDrill.drill, modals: habitListModalState,
    move: habitListMoveState, moveSelection: habitMoveParentSelection, moveActions: habitListMoveActions,
    movingHabit: habitListVisibility.movingHabit, selection: habitListSelectionState, items: habitListItems,
    motion: habitListPresentation, empty: habitListEmptyRendering, refresh: habitListRefresh,
    emptyRendering: habitListEmptyRendering, rendering: habitListRendering, parentPrompts: parentPromptQueue,
    rows: habitRowRendering, rowItems: { rows, ...habitListItemRendering }, subHabits: habitListSubHabitActions, rescheduleMove }
}

type HabitListScreenState = ReturnType<typeof useHabitListModel>

function HabitListOverlays({ state }: Readonly<{ state: HabitListScreenState }>) {
  const { t, selectedDate } = state.account
  const { parentPrompt, confirmParentSettlement, selectParentAncestor } = state.parentPrompts
  const { setSubHabitParent, setShowSubHabitModal, setHabitToReschedule, setShowRescheduleSheet, showSubHabitModal, subHabitParent, showRescheduleSheet, habitToReschedule, habitToMove, setHabitToMove } = state.modals
  const { rescheduleNext, moveHabitToDay } = state.rescheduleMove
  const { movingHabitId, moveInventory, bulkMovingIds, selectedMoveParentId, isMovingParent, showMoveParentDialog, moveError, retryMoveInventory } = state.move
  const { movingHabit } = state
  const { canSubmitMoveParent, sharedMoveParentId, inventoryState, moveParentOptions } = state.moveSelection
  const { closeMoveParentDialog, confirmMoveParent, selectMoveParent } = state.moveActions
  const { habitToDuplicate, showDeleteConfirm, deletePending, deleteConfirmation, confirmDuplicate, confirmDelete, closeDelete, cancelDelete, cancelDuplicate } = state.confirmations
  return (
    <>
      {showSubHabitModal ? (
        <CreateHabitModal
          open
          onClose={() => {
            setShowSubHabitModal(false)
            setSubHabitParent(null)
          }}
          initialDate={selectedDate ? formatAPIDate(selectedDate) : null}
          parentHabit={subHabitParent}
        />
      ) : null}

      <RescheduleSheet
        open={showRescheduleSheet}
        onOpenChange={(open) => {
          setShowRescheduleSheet(open)
          if (!open) setHabitToReschedule(null)
        }}
        habit={habitToReschedule}
      />

      <SkipToDaySheet
        open={habitToMove !== null}
        today={state.account.selectedDateStr}
        title={t('habits.reschedule.toDayTitle')}
        firstWayLabel={rescheduleNext.label}
        onClose={() => setHabitToMove(null)}
        onSkipNextOccurrence={() => { if (habitToMove) void moveHabitToDay(habitToMove, rescheduleNext.date) }}
        onSkipToDate={(toDate) => { if (habitToMove) void moveHabitToDay(habitToMove, toDate) }}
      />

      <HabitListConfirmDialogs
        t={t}
        showDeleteConfirm={showDeleteConfirm}
        deletePending={deletePending}
        deleteHabitName={deleteConfirmation.name}
        deleteDescendantCount={deleteConfirmation.descendantCount}
        duplicateHabitName={habitToDuplicate?.title ?? null}
        parentPrompt={parentPrompt}
        onConfirmDelete={() => void confirmDelete()}
        onDeleteClosed={closeDelete}
        onCancelDelete={cancelDelete}
        onConfirmDuplicate={() => void confirmDuplicate()}
        onCancelDuplicate={cancelDuplicate}
        onSelectParentAncestor={selectParentAncestor}
        onConfirmParent={() => void confirmParentSettlement()}
        onCancelParent={state.parentPrompts.cancelParentPrompt}
      />

      <MoveParentDialog
        t={t}
        visible={showMoveParentDialog}
        isPending={isMovingParent}
        movingHabitTitle={moveInventory.habitsById.get(movingHabitId ?? '')?.title ?? movingHabit?.title ?? null}
        movingHabitParentId={sharedMoveParentId}
        movingHabitCount={bulkMovingIds?.length}
        error={moveError}
        inventoryState={inventoryState}
        onRetryInventory={retryMoveInventory}
        options={moveParentOptions}
        selectedMoveParentId={selectedMoveParentId}
        canSubmit={canSubmitMoveParent}
        onClose={closeMoveParentDialog}
        onConfirm={confirmMoveParent}
        onSelectOption={selectMoveParent}
      />
    </>
  )
}

function renderHabitDrillState(state: Readonly<HabitListScreenState & { commonOverlays: ReactElement }>) {
  const { onShowCompleted, onScrollBeginDrag } = state.parameters
  const { t, styles } = state.account
  const { drillListRef, handleListScroll, keptOffset, revealListFocus, bulkBarStyle } = state.scroll
  const { drill, commonOverlays } = state
  const { startAddSubHabit } = state.subHabits
  const { listHeaderComponent, listFooterComponent } = state.empty
  const { refreshControl, pending } = state.refresh
  const { renderHabitCard } = state.rows
  return ((
    <>
      <HabitDrill
        drill={drill}
        styles={styles}
        t={t}
        listHeaderComponent={listHeaderComponent}
        listFooterComponent={listFooterComponent}
        drillListRef={drillListRef}
        refreshControl={refreshControl}
        busy={pending}
        onListScroll={handleListScroll}
        onFocus={revealListFocus}
        onScrollBeginDrag={() => { keptOffset.onScrollBeginDrag(); onScrollBeginDrag?.() }}
        onListLayout={keptOffset.onLayout}
        bulkBarStyle={{ paddingBottom: bulkBarStyle.paddingBottom }}
        renderHabitCard={renderHabitCard}
        onAddSubHabit={startAddSubHabit}
        onShowCompleted={onShowCompleted}
      />
      {commonOverlays}
    </>
  ))
}

type HabitListStatus = 'loading' | 'error' | 'ready'

function getHabitListStatus(state: Readonly<HabitListScreenState>): HabitListStatus {
  const { habitsQuery, isLoading, isError } = state.queries
  if (isLoading) return 'loading'
  if (isError && !habitsQuery.data) return 'error'
  return 'ready'
}

function renderHabitListStatusBody(state: Readonly<HabitListScreenState>, status: Exclude<HabitListStatus, 'ready'>) {
  const { t } = state.account
  if (status === 'loading') return <ContentFade key="loading"><HabitListSkeleton /></ContentFade>
  return <ContentFade key="load-error"><HabitListEmptyState
    title={t('habits.loadError')}
    description=""
    actionLabel={t('common.retry')} actionIcon="refresh"
    onAction={() => void state.queries.refetch()}
    variant="secondary"
  /></ContentFade>
}

function renderHabitAllState(state: Readonly<HabitListScreenState & { commonOverlays: ReactElement }>) {
  const { onScrollBeginDrag } = state.parameters
  const { t, styles } = state.account
  const { allListRef, handleListScroll, keptOffset, revealListFocus, bulkBarStyle } = state.scroll
  const { listExtraData } = state.selection
  const { measureList } = state.items
  const { rows, renderAllItem } = state.rowItems
  const { listHeaderComponent, listFooterComponent, keyExtractor } = state.empty
  const { refreshControl } = state.refresh
  const { renderCurrentViewEmptyState } = state.rendering
  const { commonOverlays } = state
  const status = getHabitListStatus(state)
  return (<>
    <ContentFade key="all" fill><KeyboardAwareFlatList
      ref={allListRef}
      accessibilityLabel={t('habits.sectionLabel')}
      onFocus={revealListFocus}
      testID="habit-list-all"
      onLayout={(event) => { measureList(event); keptOffset.onLayout(event) }}
      data={status === 'ready' ? rows : NO_ITEMS}
      accessibilityState={{ busy: status === 'loading' || state.refresh.pending }}
      keyExtractor={keyExtractor}
      renderItem={renderAllItem}
      extraData={listExtraData}
      keyboardShouldPersistTaps={KEYBOARD_SHOULD_PERSIST_TAPS}
      contentContainerStyle={[styles.listContent, bulkBarStyle]}
      refreshControl={refreshControl}
      ListHeaderComponent={listHeaderComponent}
      ListFooterComponent={listFooterComponent}
      ListEmptyComponent={status === 'ready' ? renderCurrentViewEmptyState() : renderHabitListStatusBody(state, status)}
      onScroll={handleListScroll}
      scrollEventThrottle={16}
      onScrollBeginDrag={() => { keptOffset.onScrollBeginDrag(); onScrollBeginDrag?.() }}
      showsVerticalScrollIndicator={false}
      {...LIST_WINDOW}
    /></ContentFade>
    {commonOverlays}
  </>)
}
