'use client'

import { ContentFade,ListMotionItem,ListPresence,MotionDisclosure } from '@/components/motion/list-motion'
import { BulkMotionScope } from './habit-list/bulk-motion-scope'
import { TodayLaunchContent } from '@/components/today/today-launch-content'
import { Fragment,Suspense,useEffect,useLayoutEffect,useMemo,useRef,type ComponentProps,type Ref } from 'react'
import dynamic from 'next/dynamic'
import { buildHabitDateBuckets,formatHabitDateBucketLabel,buildHabitRowDateModel,canSkipHabitOnDate,computeHabitCardStatus,computeHabitRowNextDueHint,isHabitDoneForRange,type HabitResolution } from '@orbit/shared/utils'
import { HabitRow,type HabitRowActions,type HabitRowMetaToken } from './habit-row'
import { TodayDaySlide } from '@/components/today/today-day-slide'
import { HabitListEmptyState,HabitListFrequencyEmptyState,HabitListNothingOpen,HabitListSkeleton } from './habit-list/empty-state'
import { HabitDrill } from './habit-list/habit-drill'
import { TodayDial, type DialRowInfo } from './habit-list/today-dial'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { SearchEmpty } from '@/components/search/search-states'
import type { DragItem,HabitView } from './habit-list/tree-helpers'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import { DndContext,closestCenter } from '@dnd-kit/core'
import { SortableContext,verticalListSortingStrategy } from '@dnd-kit/sortable'
import { SortableHabitItem } from './habit-list/sortable-habit-item'
import type { NormalizedHabit,HabitsFilter,BulkMoveHabitParentResult } from '@orbit/shared/types/habit'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { useUIStore } from '@/stores/ui-store'
import { useParentPromptQueue } from './use-parent-prompt-queue'
import { DeferredConfirmDialogs } from './habit-list/deferred-confirm-dialogs'
import { DeferredModal } from '@/components/ui/deferred-modal'
import { useHabitListConfirmations,createHabitListSubHabitActions } from './use-habit-list-confirmations'
import { useHabitListCollapse,useHabitListRoots,useHabitRecentCompletions,useHabitListMoveState,useHabitListQueries,useHabitListModalState,useHabitListProgress,useHabitRecentCompletionState,useHabitListVisibility,useHabitListEditState,useHabitListSurfaceState,useHabitListHandle } from './use-habit-list-state'
import { useHabitListDrag,useHabitListKeyboardReorder } from './use-habit-list-drag'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { Caption } from '@/components/kit/words'

const CreateHabitModal = dynamic(() =>
  import('./create-habit-modal').then((module) => module.CreateHabitModal),
)

const EditHabitModal = dynamic(() =>
  import('./edit-habit-modal').then((module) => module.EditHabitModal),
)

const RescheduleSheet = dynamic(() =>
  import('./reschedule-sheet').then((module) => module.RescheduleSheet),
)

const MoveParentController = dynamic(() =>
  import('./habit-list/move-parent-controller').then((module) => module.MoveParentController),
)

function DeferredEditHabitModal(props: Readonly<ComponentProps<typeof EditHabitModal>>) {
  return <DeferredModal open={props.open}>{props.open ? <EditHabitModal {...props} /> : null}</DeferredModal>
}

function DeferredRescheduleSheet(props: Readonly<ComponentProps<typeof RescheduleSheet>>) {
  return <DeferredModal open={props.open}>{props.open ? <RescheduleSheet {...props} /> : null}</DeferredModal>
}

function DeferredCreateHabitModal(props: Readonly<ComponentProps<typeof CreateHabitModal>>) {
  return <DeferredModal open={props.open}>{props.open ? <CreateHabitModal {...props} /> : null}</DeferredModal>
}

function PendingMoveParent({ onClose }: Readonly<{ onClose: () => void }>) {
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [onClose])
  return null
}

export interface HabitListProps {
  ref?: Ref<HabitListHandle>
  view?: HabitView
  selectedDate?: Date
  showCompleted?: boolean
  onShowCompleted?: () => void
  isSelectMode?: boolean
  onBulkMove?: (habitIds: string[], parentId: string | null) => Promise<BulkMoveHabitParentResult | undefined>
  selectedHabitIds?: Set<string>
  searchQuery?: string
  onClearSearch?: () => void
  filters: HabitsFilter
  onToggleSelection?: (habitId: string) => void
  onEnterSelectMode?: (habitId: string) => void
  onCreate?: () => void
  createRefusal?: boolean
  /** Notified whenever the all-collapsed status changes. Used by parent
   * components that need to surface this in render (e.g., a controls menu). */
  onAllLoadedIdsChange?: (ids: Set<string>) => void
  onAllCollapsedChange?: (allCollapsed: boolean) => void
  onSurfaceOpenChange?: (open: boolean) => void
  /** The scene of the day: the dial turns Orbit, a list lets Orbit wait. */
  onDialScene?: (scene: SceneSpec | null) => void
}

const noScene = () => {}
const HABIT_PANEL_CLASS_NAME = 'habit-panel'

export interface HabitListHandle {
  openBulkMove: () => void
  collapseAll: () => void
  expandAll: () => void
  allCollapsed: boolean
  allLoadedIds: Set<string>
  markRecentlyCompleted: (habitId: string) => void
  checkAndPromptParentLog: (childHabitId: string) => void
  settleBulkHabitResolutions: (resolutions: readonly HabitResolution[], date: string) => void
}

export function HabitList({
  ref,
  view = 'today',
  selectedDate: requestedDate,
  showCompleted = false,
  onShowCompleted,
  isSelectMode = false,
  selectedHabitIds,
  onBulkMove,
  searchQuery = '',
  onClearSearch,
  filters,
  onToggleSelection,
  onEnterSelectMode,
  onCreate,
  createRefusal,
  onAllLoadedIdsChange,
  onAllCollapsedChange,
  onSurfaceOpenChange,
  onDialScene,
}: Readonly<HabitListProps>) {
  'use memo'
  const state = useHabitListModel({ ref, view, requestedDate, showCompleted, onShowCompleted, isSelectMode, selectedHabitIds, onBulkMove, searchQuery, onClearSearch, filters, onToggleSelection, onEnterSelectMode, onCreate, createRefusal, onAllLoadedIdsChange, onAllCollapsedChange, onSurfaceOpenChange, onDialScene })
  const { habitsQuery, t, accountGeneration } = state.queries
  const { parentPrompt, confirmParentSettlement, selectParentAncestor } = state.parentPrompts
  const { showEditModal, showSubHabitModal, showRescheduleSheet, habitToEdit, setShowSubHabitModal, setHabitToReschedule, setShowRescheduleSheet, editModalOnSaved, habitToReschedule, subHabitParent } = state.modals
  const { moveIntent, closeMoveParentPicker } = state.move
  const { handleEditModalOpenChange, editHabitLockedGeneral } = state.edit
  const { renderList } = state.rendering
  const { listContainerRef } = state.drag
  const { showDeleteConfirm, deletePending, habitToDuplicate, deleteConfirmation, confirmDuplicate, confirmDelete, closeDelete, cancelDelete, cancelDuplicate } = state.confirmations
  return <>
    {habitsQuery.showLoading ? <ContentFade><HabitListSkeleton /></ContentFade> : null}
    {renderList()}
    <DeferredEditHabitModal
      open={showEditModal}
      onOpenChange={handleEditModalOpenChange}
      habit={habitToEdit}
      onSaved={editModalOnSaved ?? undefined}
      lockedGeneral={editHabitLockedGeneral}
    />

    <DeferredRescheduleSheet
      open={showRescheduleSheet}
      onOpenChange={(open) => {
        setShowRescheduleSheet(open)
        if (!open) setHabitToReschedule(null)
      }}
      habit={habitToReschedule}
    />

    <DeferredCreateHabitModal
      open={showSubHabitModal}
      onOpenChange={setShowSubHabitModal}
      parentHabit={subHabitParent}
    />

    <DeferredConfirmDialogs
      key={accountGeneration}
      t={t}
      showDeleteConfirm={showDeleteConfirm}
      deletePending={deletePending}
      deleteHabitName={deleteConfirmation.name}
      deleteDescendantCount={deleteConfirmation.descendantCount}
      duplicateHabitName={habitToDuplicate?.title ?? null}
      parentPrompt={parentPrompt}
      onConfirmDelete={() => void confirmDelete()}
      onDeleteClosed={() => {
        closeDelete()
        listContainerRef.current?.focus()
      }}
      onCancelDelete={cancelDelete}
      onConfirmDuplicate={() => void confirmDuplicate()}
      onCancelDuplicate={cancelDuplicate}
      onSelectParentAncestor={selectParentAncestor}
      onConfirmParent={() => void confirmParentSettlement()}
      onCancelParent={state.parentPrompts.cancelParentPrompt}
    />
    {moveIntent && moveIntent.accountGeneration === accountGeneration ? (
      <Suspense key="move-parent" fallback={<PendingMoveParent onClose={closeMoveParentPicker} />}>
        <MoveParentController key={moveIntent.key} intent={moveIntent}
          onBulkMove={onBulkMove} onClose={closeMoveParentPicker} />
      </Suspense>
    ) : null}
  </>
}

export type HabitListHandleInputs = Pick<HabitListProps, 'ref'> & Pick<ReturnType<typeof useHabitListCollapse>, 'collapseAll' | 'expandAll' | 'allCollapsed'> & Pick<ReturnType<typeof useHabitListRoots>, 'allLoadedIds'> & Pick<ReturnType<typeof useHabitRecentCompletions>, 'markRecentlyCompleted'> & Pick<ReturnType<typeof useParentPromptQueue>, 'checkAndPromptParentLog' | 'settleBulkHabitResolutions'> & Pick<ReturnType<typeof useHabitListMoveState>, 'openBulkMove'> & Pick<ReturnType<typeof useHabitListDrag>, 'listContainerRef'>

function deriveRowState(context: HabitListRenderingContext,
  habit: NormalizedHabit,
  recentlyCompleted: boolean,
): HabitStatus {
  const { cardSelectedDate, todayStr } = context

  if (habit.isBadHabit) return 'bad'
  const completed = recentlyCompleted || isHabitDoneForRange(habit)
  if (completed) return 'done'
  const status = computeHabitCardStatus(habit, cardSelectedDate, todayStr)
  if (status === 'overdue') return 'overdue'
  return 'empty'
}

function buildMetaTokens(context: HabitListRenderingContext, habit: NormalizedHabit, hasChildren: boolean, childProgress?: { done: number; total: number }): HabitRowMetaToken[] {
  const { t, displayTime, selectedDateStr, todayStr, locale } = context

  const tokens: HabitRowMetaToken[] = []
  if (childProgress) tokens.push(t('habits.rowProgress', childProgress))
  else if (habit.dueTime) tokens.push(displayTime(habit.dueTime))
  if (habit.isOverdue && !habit.isCompleted) {
    tokens.push({ kind: 'overdue', label: t('habits.overdue') })
  }
  if (habit.isBadHabit && (habit.isCompleted || habit.isLoggedInRange)) {
    tokens.push({ kind: 'bad', label: t('habits.statusDot.bad') })
  }
  const nextDueHint = computeHabitRowNextDueHint(habit, { selectedDate: selectedDateStr, today: todayStr, hasChildren }, t, locale)
  if (nextDueHint) tokens.push({ kind: 'future', label: nextDueHint })
  return tokens
}

interface HabitCardOptions {
  isDrillCard?: boolean
  isDraggingList?: boolean
  childPanelId?: string
  reorderInstructionsId?: string
  onReorder?: (direction: -1 | 1) => void
}

interface HabitCardProps {
  context: HabitListRenderingContext
  habit: NormalizedHabit
  depth: number
  hasChildren: boolean
  hasSubHabits: boolean
  options?: HabitCardOptions
}

function renderHabitCard(context: HabitListRenderingContext,
  habit: NormalizedHabit,
  depth: number,
  hasChildren: boolean,
  hasSubHabits: boolean,
  options?: HabitCardOptions,
) {
  return <HabitCard key={habit.id} context={context} habit={habit} depth={depth} hasChildren={hasChildren} hasSubHabits={hasSubHabits} options={options} />
}

interface RowActionFlags { canReorder: boolean; canSkip: boolean; canReschedule: boolean; isDrillCard: boolean; drillsIn: boolean }
type RowLatest = () => { context: HabitListRenderingContext; habit: NormalizedHabit; onReorder?: (direction: -1 | 1) => void }

function createRowActions(latest: RowLatest, { canReorder, canSkip, canReschedule, isDrillCard, drillsIn }: RowActionFlags): HabitRowActions {
  return {
    onReorder: canReorder ? (direction) => latest().onReorder?.(direction) : undefined,
    onLog: () => latest().context.handleDirectToggle(latest().habit, 'log'),
    onUnlog: () => latest().context.handleDirectToggle(latest().habit, 'unlog'),
    onSkip: canSkip ? () => latest().context.skipFromRow(latest().habit) : undefined,
    onDuplicate: () => latest().context.confirmations.promptDuplicate(latest().habit),
    onEdit: () => {
      const { context, habit } = latest()
      context.setHabitToEdit(habit)
      const onSaved = isDrillCard ? () => context.drill.refreshCurrent() : null
      context.setEditModalOnSaved(() => onSaved)
      context.setShowEditModal(true)
    },
    onMoveParent: () => latest().context.openMoveParentPicker(latest().habit.id),
    onReschedule: canReschedule
      ? () => {
        latest().context.setHabitToReschedule(latest().habit)
        latest().context.setShowRescheduleSheet(true)
      }
      : undefined,
    onDelete: () => latest().context.confirmations.promptDelete(latest().habit.id),
    onDetail: () => latest().context.openDetail(latest().habit),
    onDrillInto: () => void latest().context.drill.drillInto(latest().habit.id),
    onAddSubHabit: () => latest().context.startAddSubHabit(latest().habit),
    onToggleExpand: () => drillsIn
      ? void latest().context.drill.drillInto(latest().habit.id)
      : latest().context.toggleExpand(latest().habit.id),
    onToggleSelection: () => latest().context.onToggleSelection?.(latest().habit.id),
    onEnterSelectMode: () => latest().context.onEnterSelectMode?.(latest().habit.id),
  }
}

function HabitCard({ context, habit, depth, hasChildren, hasSubHabits, options }: Readonly<HabitCardProps>) {
  const { getChildrenProgress, recentlyCompletedIds, selectedDateStr, todayStr, t, isSelectMode, selectedHabitIds, collapsedIds, refusedSubHabitParentId, isOnline, drill } = context
  const { maxInlineDepth } = context.drag
  const latest = useRef({ context, habit, onReorder: options?.onReorder })
  useLayoutEffect(() => { latest.current = { context, habit, onReorder: options?.onReorder } })

  const progress = hasChildren ? getChildrenProgress(habit.id) : undefined
  const done = progress?.done
  const total = progress?.total
  const childProgress = useMemo(() => done === undefined || total === undefined ? undefined : { done, total }, [done, total])
  const state = deriveRowState(context, habit, recentlyCompletedIds.has(habit.id))
  const tokens = buildMetaTokens(context, habit, hasChildren, childProgress)
  const { canLog, dateStatusKey, completionReadOnly, completionReasonKey, completionStatusUnavailable } = buildHabitRowDateModel(habit, selectedDateStr, todayStr)
  if (dateStatusKey) tokens.push({ kind: 'date-status', label: t(dateStatusKey) })
  // WHY: String() and Boolean() give the dependencies a known primitive type, or preserve-manual-memoization fails. https://react.dev/reference/eslint-plugin-react-hooks/lints/preserve-manual-memoization
  const metaContent = String(JSON.stringify(tokens))
  const meta = useMemo(() => JSON.parse(metaContent) as HabitRowMetaToken[], [metaContent])

  const isDrillCard = Boolean(options?.isDrillCard)
  const drillsIn = isDrillCard || depth >= maxInlineDepth
  const canReorder = Boolean(options?.onReorder)
  const canSkip = Boolean(!completionReadOnly && canSkipHabitOnDate(habit, selectedDateStr, todayStr) && !habit.isGeneral)
  const canReschedule = !completionReadOnly && !habit.isGeneral
  // eslint-disable-next-line react-hooks/refs -- the reader runs only inside the event handlers of the row, never in render
  const actions = useMemo<HabitRowActions>(() => createRowActions(() => latest.current, { canReorder, canSkip, canReschedule, isDrillCard, drillsIn }), [canReorder, canSkip, canReschedule, isDrillCard, drillsIn])

  return (
    <>
      <HabitRow
        habit={habit}
        reorderInstructionsId={options?.reorderInstructionsId}
        structuralColumn
        drillInsteadOfExpand={drillsIn}
        state={state}
        meta={meta}
        canLog={canLog}
        completionReadOnly={completionReadOnly}
        completionStatusUnavailable={completionStatusUnavailable}
        fillsCheckAtPress
        leavesAtSkip
        completionReason={completionReasonKey ? t(completionReasonKey) : undefined}
        child={depth > 0}
        depth={depth}
        selectMode={isSelectMode}
        selected={selectedHabitIds?.has(habit.id) ?? false}
        hasChildren={hasChildren}
        hasSubHabits={hasSubHabits}
        expanded={!isDrillCard && depth < maxInlineDepth && !collapsedIds.has(habit.id)}
        childPanelId={options?.childPanelId}
        childProgress={childProgress}
        actions={actions}
      />
      <div aria-live="polite" aria-atomic="true" className="contents">
        {refusedSubHabitParentId === habit.id && drill.currentParentId !== habit.id && !isOnline
          ? <div className="px-4 pb-3"><OfflineRefusal icon="create" embedded title={t('offline.create.title')} reason={t('offline.create.reason')} /></div>
          : null}
      </div>
    </>
  )
}

function dialRowInfo(context: HabitListRenderingContext, habit: NormalizedHabit, depth: number, hasChildren: boolean): DialRowInfo {
  const { getChildrenProgress, recentlyCompletedIds, selectedDateStr, todayStr, moveHabitByKeyboard } = context
  const progress = hasChildren ? getChildrenProgress(habit.id) : undefined
  const state = deriveRowState(context, habit, recentlyCompletedIds.has(habit.id))
  const tokens = buildMetaTokens(context, habit, hasChildren, undefined)
  const { canLog, completionReadOnly, completionStatusUnavailable } = buildHabitRowDateModel(habit, selectedDateStr, todayStr)
  const canSkip = Boolean(!completionReadOnly && canSkipHabitOnDate(habit, selectedDateStr, todayStr) && !habit.isGeneral)
  const canReschedule = !completionReadOnly && !habit.isGeneral
  const latest: RowLatest = () => ({ context, habit, onReorder: (direction) => moveHabitByKeyboard(habit, direction) })
  const actions = createRowActions(latest, { canReorder: true, canSkip, canReschedule, isDrillCard: false, drillsIn: false })
  const done = state === 'done'
  return {
    habit, depth, hasChildren, done, state,
    late: state === 'overdue',
    words: tokens.filter((token): token is string => typeof token === 'string'),
    progress,
    loggable: !completionReadOnly && canLog && !completionStatusUnavailable,
    readOnly: completionReadOnly,
    canDrill: habit.hasSubHabits && depth >= context.drag.maxInlineDepth,
    actions,
  }
}

function renderHabitTree(context: HabitListRenderingContext, item: DragItem, panel: DragItem[], sortable: boolean): React.ReactNode {
  const { dndContextId, reorderInstructionsId, moveHabitByKeyboard, collapsedIds } = context
  const { maxInlineDepth, isDragging } = context.drag

  const childPanelId = item.depth < maxInlineDepth ? `${dndContextId}-habit-children-${item.id}` : undefined
  const row = renderHabitCard(context,
    item.habit,
    item.depth,
    item.hasChildren,
    item.hasSubHabits,
    {
      isDraggingList: isDragging,
      childPanelId,
      reorderInstructionsId: sortable ? reorderInstructionsId : undefined,
      onReorder: sortable ? (direction) => moveHabitByKeyboard(item.habit, direction) : undefined,
    },
  )
  return (
    <Fragment key={item.id}>
      {sortable ? <SortableHabitItem id={item.id}>{row}</SortableHabitItem> : row}
      {childPanelId ? (
        <MotionDisclosure id={childPanelId} expanded={!collapsedIds.has(item.id)} positionMotion={!sortable}>
          {sortable ? panel.filter((child) => child.parentId === item.id).map((child) => renderHabitTree(context, child, panel, sortable)) :
            <ListPresence>{panel.filter((child) => child.parentId === item.id).map((child) => <ListMotionItem key={child.id} className="flex min-w-0 flex-col gap-2">{renderHabitTree(context, child, panel, sortable)}</ListMotionItem>)}</ListPresence>}
        </MotionDisclosure>
      ) : null}
    </Fragment>
  )
}

function renderAllHabitGroups(context: HabitListRenderingContext): React.ReactNode {
  const { habits, todayStr, locale, t } = context
  const { dragPanels, listViewPanelStyle } = context.drag

  return <div className="flex min-w-0 flex-col gap-6">
    <ListPresence>{buildHabitDateBuckets(habits, todayStr).map((bucket) => <ListMotionItem key={bucket.key}><section className="flex min-w-0 flex-col gap-3" aria-label={formatHabitDateBucketLabel(bucket.key, todayStr, locale, t)}>
      <h2 className="m-0 mt-6 text-[13px] font-normal text-[var(--fg-3)]">{formatHabitDateBucketLabel(bucket.key, todayStr, locale, t)}</h2>
      <ListPresence>{dragPanels.filter((panel) => bucket.habits.some((habit) => habit.id === panel[0]?.id)).map((panel) => <ListMotionItem key={panel[0]?.id} className={HABIT_PANEL_CLASS_NAME} style={listViewPanelStyle}>
        {panel.filter((item) => item.depth === 0).map((item) => renderHabitTree(context, item, panel, false))}
      </ListMotionItem>)}</ListPresence>
    </section></ListMotionItem>)}</ListPresence>
  </div>
}

function renderEmptyList(context: HabitListRenderingContext): React.ReactNode {
  const { searchQuery, onClearSearch, onCreate, filters, view, t, createRefusal, accountHabitCount, habitsQuery } = context

  if (searchQuery.trim()) return <SearchEmpty query={searchQuery.trim()} onClearSearch={onClearSearch} onCreate={onCreate} />
  if (habitsQuery.isSavedDay) return null
  if (filters.frequencyUnit) return <HabitListFrequencyEmptyState frequencyUnit={filters.frequencyUnit} />
  if (view !== 'today') return <HabitListEmptyState title={t(view === 'general' ? 'habits.emptyGeneral' : 'habits.emptyState')} description="" askAstraLabel={t('habits.askAstra')} onAskAstra={() => useUIStore.getState().setAstraConversationOpen(true)} actionLabel={t('habits.createManually')} onAction={onCreate} createRefusal={createRefusal} />
  return accountHabitCount.isLoaded && accountHabitCount.count === 0 ? (
    <HabitListEmptyState
      title={t('habits.emptyState')}
      description={t('habits.noHabitsBody')}
      askAstraLabel={t('habits.askAstra')}
      onAskAstra={() => useUIStore.getState().setAstraConversationOpen(true)}
      actionLabel={t('habits.createManually')}
      onAction={onCreate}
      createRefusal={createRefusal}
    />
  ) : <HabitListNothingOpen />
}

function renderMainContent(context: HabitListRenderingContext): React.ReactNode {
  const { drill, t, startAddSubHabit, refusedSubHabitParentId, isOnline, onShowCompleted, view, habits, dndContextId, dragAccessibility } = context
  const { sensors, handleDragStart, handleDragEnd, restoreAfterDrag, activeDragItems, isDragging, isDndEnabled, activeDragPanels, dragPanels, listViewPanelStyle } = context.drag

  if (drill.currentParent) {
    return (
      <HabitDrill
        t={t}
        drill={drill}
        renderHabitCard={renderHabitCard.bind(null, context)}
        onAddSubHabit={startAddSubHabit}
        subHabitRefusal={refusedSubHabitParentId === drill.currentParentId && !isOnline}
        onShowCompleted={onShowCompleted}
      />
    )
  }

  if (view === 'all') return <>{habits.length === 0 ? renderEmptyList(context) : null}{renderAllHabitGroups(context)}</>

  return (
    <DndContext
      id={dndContextId}
      accessibility={dragAccessibility}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={restoreAfterDrag}
    >
      <SortableContext
        items={activeDragItems.map((item) => item.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className={isDragging ? 'is-dragging flex flex-col' : 'flex flex-col'} style={{ gap: 12 }}>
          {habits.length === 0 ? renderEmptyList(context) : null}
          <ListPresence>{(isDndEnabled ? activeDragPanels : dragPanels).map((panel) => (
            <ListMotionItem key={panel[0]?.id} className={HABIT_PANEL_CLASS_NAME} positionMotion={!isDndEnabled}
              style={isDndEnabled ? { ...listViewPanelStyle, overflow: 'visible' } : listViewPanelStyle}>
              {panel.filter((item) => item.depth === 0).map((item) => renderHabitTree(context, item, panel, isDndEnabled))}
            </ListMotionItem>
          ))}</ListPresence>
        </div>
      </SortableContext>
    </DndContext>
  )
}

function renderList(context: HabitListRenderingContext): React.ReactNode {
  const { habitsQuery, t, view, accountGeneration, selectedDateStr, searchQuery, filters, launchFromCache, habits, reorderInstructionsId, reorderAnnouncements, drill } = context
  const { setListContainerRef } = context.drag

  if (habitsQuery.isLoading) return null
  if (habitsQuery.isError && !habitsQuery.data) return <div className="k-scroll k-low"><HabitListEmptyState
    title={t('habits.loadError')} description="" actionLabel={t('common.retry')} actionIcon="refresh"
    onAction={() => { void habitsQuery.refetch() }} variant="secondary" /></div>

  if (view === 'today' && !context.isSelectMode && !searchQuery.trim() && !drill.currentParent && habits.length > 0) {
    return <TodayLaunchContent enabled fromCache={launchFromCache} empty={false}><TodayDial stepsEnabled={selectedDateStr === context.todayStr} roots={habits} getVisibleChildren={context.getVisibleChildren} open={context.dialOpen} onToggleOpen={context.toggleDial}
      rowOf={(habit, depth, hasChildren) => dialRowInfo(context, habit, depth, hasChildren)} onScene={context.onDialScene ?? noScene} />
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{reorderAnnouncements[0]}</div>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{reorderAnnouncements[1]}</div></TodayLaunchContent>
  }

  return <div className="k-scroll k-low"><ContentFade key={`${view}:${accountGeneration}`}><TodayDaySlide dateStr={selectedDateStr} enabled={view === 'today'}><BulkMotionScope scope={JSON.stringify([selectedDateStr, searchQuery, filters])}><TodayLaunchContent enabled={view === 'today'} fromCache={launchFromCache} empty={habits.length === 0}>{view === 'general' ? <Caption>{t('habits.form.noSchedule')}</Caption> : null}<fieldset
    ref={setListContainerRef}
    data-habit-list=""
    style={{ overflowAnchor: 'none' }}
    tabIndex={-1}
    aria-label={t('habits.sectionLabel')}
    className="min-w-0"
  >
    <div id={reorderInstructionsId} className="sr-only">{t('dragAndDrop.habitInstructions')}</div>
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{reorderAnnouncements[0]}</div>
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{reorderAnnouncements[1]}</div>
    <div className="flex min-w-0 flex-col gap-6">
      {renderMainContent(context)}
    </div>
  </fieldset></TodayLaunchContent></BulkMotionScope></TodayDaySlide></ContentFade></div>
}

type HabitListRenderingContext = Pick<ReturnType<typeof useHabitListModalState>, 'cardSelectedDate' | 'setHabitToEdit' | 'setEditModalOnSaved' | 'setShowEditModal' | 'setHabitToReschedule' | 'setShowRescheduleSheet' | 'refusedSubHabitParentId'> & Pick<ReturnType<typeof useHabitListQueries>, 't' | 'displayTime' | 'selectedDateStr' | 'todayStr' | 'locale' | 'isOnline' | 'dndContextId' | 'accountHabitCount' | 'dragAccessibility' | 'habitsQuery' | 'launchFromCache' | 'accountGeneration'> & Pick<ReturnType<typeof useHabitListProgress>, 'getChildrenProgress'> & Pick<ReturnType<typeof useHabitRecentCompletionState>, 'recentlyCompletedIds'> & { drag: ReturnType<typeof useHabitListDrag> } & { isSelectMode: boolean } & Pick<HabitListProps, 'selectedHabitIds' | 'onToggleSelection' | 'onEnterSelectMode' | 'onClearSearch' | 'onCreate' | 'filters' | 'createRefusal' | 'onShowCompleted' | 'onDialScene'> & Pick<ReturnType<typeof useHabitListCollapse>, 'collapsedIds' | 'toggleExpand' | 'dialOpen' | 'toggleDial'> & Pick<ReturnType<typeof useParentPromptQueue>, 'handleDirectToggle' | 'skipFromRow'> & { confirmations: ReturnType<typeof useHabitListConfirmations> } & Pick<ReturnType<typeof useHabitListVisibility>, 'drill' | 'getVisibleChildren'> & Pick<ReturnType<typeof useHabitListMoveState>, 'openMoveParentPicker'> & Pick<ReturnType<typeof createHabitListSubHabitActions>, 'startAddSubHabit'> & Pick<ReturnType<typeof useHabitListEditState>, 'openDetail'> & Pick<ReturnType<typeof useHabitListKeyboardReorder>, 'reorderInstructionsId' | 'moveHabitByKeyboard' | 'reorderAnnouncements'> & Pick<ReturnType<typeof useHabitListRoots>, 'habits'> & { searchQuery: string } & { view: HabitView }

function createHabitListRendering(context: HabitListRenderingContext) {
  return { renderList: renderList.bind(null, context) }
}

type HabitListModelInputs = Pick<HabitListProps, 'ref' | 'onShowCompleted' | 'selectedHabitIds' | 'onBulkMove' | 'onClearSearch' | 'filters' | 'onToggleSelection' | 'onEnterSelectMode' | 'onCreate' | 'createRefusal' | 'onAllLoadedIdsChange' | 'onAllCollapsedChange' | 'onSurfaceOpenChange' | 'onDialScene'> & { view: HabitView } & { requestedDate: HabitListProps['selectedDate'] } & { showCompleted: boolean } & { isSelectMode: boolean } & { searchQuery: string }

function useHabitListModel(parameters: HabitListModelInputs) {
  const habitListQueries = useHabitListQueries(parameters)
  const habitRecentCompletionState = useHabitRecentCompletionState(habitListQueries)
  const habitRecentCompletions = useHabitRecentCompletions({ ...habitListQueries, ...habitRecentCompletionState })
  const habitListVisibility = useHabitListVisibility(habitListQueries, parameters, habitRecentCompletionState)
  const habitListCollapse = useHabitListCollapse(habitListQueries, parameters)
  const habitListRoots = useHabitListRoots(habitListQueries, parameters, habitRecentCompletionState, habitListVisibility)
  const habitListProgress = useHabitListProgress(habitListVisibility, parameters, habitListQueries)
  const drag = useHabitListDrag(habitListVisibility, parameters.view, habitListRoots, habitListQueries, habitListCollapse, parameters.isSelectMode)
  const habitListKeyboardReorder = useHabitListKeyboardReorder(habitListQueries, drag)
  const habitListModalState = useHabitListModalState(parameters, habitListQueries)
  const confirmations = useHabitListConfirmations(habitListQueries)
  const habitListMoveState = useHabitListMoveState(habitListQueries, parameters)
  const habitListEditState = useHabitListEditState(habitListModalState, habitListQueries)
  const habitListActions = createHabitListSubHabitActions({ ...habitListQueries, ...habitListModalState, ...habitListCollapse })
  const parentPromptQueue = useParentPromptQueue({ additionalHabitsById: habitListVisibility.drill.settlementHabitsById, additionalHabitsUpdatedAtById: habitListVisibility.drill.settlementUpdatedAtById, ...habitListQueries, ...habitListVisibility, ...parameters, ...habitRecentCompletions })
  useHabitListSurfaceState(habitRecentCompletions, confirmations, habitListVisibility, habitListModalState, parentPromptQueue, habitListMoveState, parameters)
  useHabitListHandle(parameters, habitListCollapse, habitListRoots, habitRecentCompletions, parentPromptQueue, habitListMoveState, drag)
  useResetOnTodayReset(() => {
    habitListCollapse.expandAll()
    habitRecentCompletions.resetRecentlyCompleted()
    habitListVisibility.drill.drillReset()
    habitListEditState.handleEditModalOpenChange(false)
    habitListModalState.setShowSubHabitModal(false)
    habitListModalState.setSubHabitParent(null)
    habitListModalState.setRefusedSubHabitParentId(null)
    habitListModalState.setShowRescheduleSheet(false)
    habitListModalState.setHabitToReschedule(null)
    confirmations.cancelDelete()
    confirmations.cancelDuplicate()
    habitListMoveState.closeMoveParentPicker()
    parentPromptQueue.dismissParentPrompts()
  })
  const habitListRendering = createHabitListRendering({ ...habitListModalState, ...habitListQueries, ...habitListProgress, ...habitRecentCompletionState, drag, ...parameters, ...habitListCollapse, ...parentPromptQueue, confirmations, ...habitListVisibility, ...habitListMoveState, ...habitListActions, ...habitListEditState, ...habitListKeyboardReorder, ...habitListRoots })
  return { queries: habitListQueries, modals: habitListModalState, move: habitListMoveState,
    edit: habitListEditState, parentPrompts: parentPromptQueue, rendering: habitListRendering, drag, confirmations }
}
