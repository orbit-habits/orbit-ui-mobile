'use client'

import { habitHref } from '@/hooks/use-open-habit'
import { ContentFade } from '@/components/motion/list-motion'
import { BulkMotionScope } from './habit-list/bulk-motion-scope'
import { TodayLaunchContent } from '@/components/today/today-launch-content'
import { lazy,memo,Suspense,useDeferredValue,useEffect,useLayoutEffect,useMemo,useRef,type ComponentProps,type ComponentType,type ReactNode,type Ref } from 'react'
import dynamic from 'next/dynamic'
import { asNextOccurrence,buildDialFacts,buildHabitRowDateModel,canSkipHabitOnDate,computeHabitCardStatus,computeHabitRowNextDueHint,isHabitDoneForRange,isRescheduleReadOnly,rescheduleWay,type HabitFlowStepKey,type HabitResolution } from '@orbit/shared/utils'
import { HabitRow,type HabitRowActions,type HabitRowMetaToken } from './habit-row'
import { TodayDaySlide } from '@/components/today/today-day-slide'
import { HabitListEmptyState,HabitListFrequencyEmptyState,HabitListNothingOpen,HabitListSkeleton } from './habit-list/empty-state'
import type { HabitDrill as LoadedHabitDrill } from './habit-list/habit-drill'
import { onDemand } from '@/lib/on-demand'
import { IconButton } from '@/components/ui/icon-button'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { ArrowLeft } from '@/components/ui/icons'
import { TodayDial, type DialRowInfo } from './habit-list/today-dial'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { SearchEmpty } from '@/components/search/search-states'
import type { HabitListRow,HabitView } from './habit-list/tree-helpers'
import { LateRows, useEarlyRows } from '@/components/ui/late-rows'
import { habitRowHeight } from '@/lib/row-heights'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import type { SortableHabitListProps } from './habit-list/sortable-list'
import type { SortableHabitItem as LoadedSortableHabitItem } from './habit-list/sortable-habit-item'
import { reportModuleLoadError } from '@/lib/report-module-load-error'
import type { NormalizedHabit,HabitsFilter,BulkMoveHabitParentResult } from '@orbit/shared/types/habit'
import type { TodayLayout } from '@orbit/shared/stores'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { useUIStore } from '@/stores/ui-store'
import { useParentPromptQueue } from './use-parent-prompt-queue'
import { DeferredConfirmDialogs } from './habit-list/deferred-confirm-dialogs'
import { DeferredModal } from '@/components/ui/deferred-modal'
import { useHabitListConfirmations,createHabitListSubHabitActions } from './use-habit-list-confirmations'
import { useHabitListCollapse,useHabitListRoots,useHabitRecentCompletions,useHabitListMoveState,useHabitListQueries,useHabitListModalState,useHabitListProgress,useHabitRecentCompletionState,useHabitListVisibility,useHabitListEditState,useHabitListSurfaceState,useHabitListHandle,useHabitListRescheduleMove } from './use-habit-list-state'
import { useHabitListDrag,useHabitListKeyboardReorder } from './use-habit-list-drag'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { Caption } from '@/components/kit/words'
import { PageScroll } from '@/components/kit/page-scroll'

const CreateHabitModal = dynamic(() =>
  import('./create-habit-modal').then((module) => module.CreateHabitModal),
)

const EditHabitModal = dynamic(() =>
  import('./edit-habit-modal').then((module) => module.EditHabitModal),
)

const RescheduleSheet = dynamic(() =>
  import('./reschedule-sheet').then((module) => module.RescheduleSheet),
)

const SkipToDaySheet = dynamic(() =>
  import('./skip-to-day-sheet').then((module) => module.SkipToDaySheet),
)

const MoveParentController = dynamic(() =>
  import('./habit-list/move-parent-controller').then((module) => module.MoveParentController),
)

/* WHY: the drill of a parent shows only after a press on the parent, so it stays out of the first script of Today. A list with a parent
   loads it at once, while the page is still online. https://webpack.js.org/guides/code-splitting/#dynamic-imports */
const { useModule: useHabitDrillModule } = onDemand(() => import('./habit-list/habit-drill'))

/* WHY: a person drags a habit only after the list shows its rows, and the empty Today and the dial show none, so the drag engine stays out of
   the first script of Today (apps/web/perf/config.json). React.lazy lets the server draw it and lets hydration wait for it, so the rows that
   the server drew stay the same nodes. A loaded engine resolves at once. https://react.dev/reference/react/lazy */
const sortableEngine = onDemand(() => import('./habit-list/sortable-list'))
const StillHabitList = ({ children }: Readonly<SortableHabitListProps>) => children(null)
type SortableEngine = { default: ComponentType<SortableHabitListProps> }
const resolvedNow = (engine: SortableEngine) => {
  const ready = Promise.resolve(engine)
  ready.then = ((onFulfilled?: (value: SortableEngine) => unknown) => { onFulfilled?.(engine); return ready }) as typeof ready.then
  return ready
}
const SortableHabitList = lazy(() => {
  const loaded = sortableEngine.loaded()
  if (loaded) return resolvedNow({ default: loaded.SortableHabitList })
  return sortableEngine.load().then((module): SortableEngine => ({ default: module.SortableHabitList }), (error: unknown): SortableEngine => {
    reportModuleLoadError(error)
    return { default: StillHabitList }
  })
})

function HabitDrill(props: Readonly<ComponentProps<typeof LoadedHabitDrill>>) {
  const { module: drill, failed, retry } = useHabitDrillModule(true)
  if (drill) return <drill.HabitDrill {...props} />
  return <div className="flex min-w-0 flex-col items-stretch gap-6">
    <div className="px-4 pt-2"><IconButton edge="start" label={props.t('common.back')} onClick={props.drill.drillBack}><ArrowLeft size={20} strokeWidth={2} aria-hidden="true" /></IconButton></div>
    {failed ? <div className="px-4"><InlineLoadError message={props.t('habits.loadError')} onRetry={retry} /></div> : <HabitListSkeleton />}
  </div>
}

function DeferredEditHabitModal(props: Readonly<ComponentProps<typeof EditHabitModal>>) {
  return <DeferredModal open={props.open}>{props.open ? <EditHabitModal {...props} /> : null}</DeferredModal>
}

function DeferredRescheduleSheet(props: Readonly<ComponentProps<typeof RescheduleSheet>>) {
  return <DeferredModal open={props.open}>{props.open ? <RescheduleSheet {...props} /> : null}</DeferredModal>
}

function DeferredSkipToDaySheet(props: Readonly<ComponentProps<typeof SkipToDaySheet>>) {
  return <DeferredModal open={props.open}>{props.open ? <SkipToDaySheet {...props} /> : null}</DeferredModal>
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

/** The rows of the list. While another list waits, the rows on the screen stay and nothing renders here: React then builds the new list in short pieces that a press can interrupt. */
export const HeldList = memo(function HeldList({ render }: Readonly<{ waiting: boolean; render: () => ReactNode }>) {
  'use no memo' // WHY: `render` is the only input and reads the newest list, so a cached result would show an old one. https://react.dev/reference/react-compiler/directives/use-no-memo
  return render()
}, (_, next) => next.waiting)

export interface HabitListProps {
  ref?: Ref<HabitListHandle>
  view?: HabitView
  /** How Today shows its habits: the orbit, or the list with the round control at the left. */
  todayLayout?: TodayLayout
  selectedDate?: Date
  showCompleted?: boolean
  onShowCompleted?: () => void
  isSelectMode?: boolean
  onBulkMove?: (habitIds: string[], parentId: string | null) => Promise<BulkMoveHabitParentResult | undefined>
  selectedHabitIds?: Set<string>
  searchQuery?: string
  onClearSearch?: () => void
  onClearFrequency?: () => void
  filters: HabitsFilter
  onToggleSelection?: (habitId: string) => void
  onEnterSelectMode?: (habitId: string) => void
  onCreate?: () => void
  createRefusal?: boolean
  /** What stands after the last habit of a list. The wheel has none. */
  footer?: ReactNode
  /** Notified whenever the all-collapsed status changes. Used by parent
   * components that need to surface this in render (e.g., a controls menu). */
  onAllLoadedIdsChange?: (ids: Set<string>) => void
  onAllCollapsedChange?: (allCollapsed: boolean) => void
  onSurfaceOpenChange?: (open: boolean) => void
  /** The scene of the day: the dial turns Orbit, a list lets Orbit wait. */
  onDialScene?: (scene: SceneSpec | null) => void
}

const noScene = () => {}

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
  todayLayout = 'orbit',
  selectedDate: requestedDate,
  showCompleted = false,
  onShowCompleted,
  isSelectMode = false,
  selectedHabitIds,
  onBulkMove,
  searchQuery = '',
  onClearSearch,
  onClearFrequency,
  filters,
  onToggleSelection,
  onEnterSelectMode,
  onCreate,
  createRefusal,
  footer,
  onAllLoadedIdsChange,
  onAllCollapsedChange,
  onSurfaceOpenChange,
  onDialScene,
}: Readonly<HabitListProps>) {
  'use memo'
  useEarlyRows()
  const state = useHabitListModel({ ref, view, todayLayout, requestedDate, showCompleted, onShowCompleted, isSelectMode, selectedHabitIds, onBulkMove, searchQuery, onClearSearch, onClearFrequency, filters, onToggleSelection, onEnterSelectMode, onCreate, createRefusal, footer, onAllLoadedIdsChange, onAllCollapsedChange, onSurfaceOpenChange, onDialScene })
  const { habitsQuery, t, accountGeneration, selectedDateStr } = state.queries
  const listKey = JSON.stringify([view, searchQuery, selectedDateStr, isSelectMode, filters, habitsQuery.data !== undefined, state.queries.frequencyUnit])
  const waiting = useDeferredValue(listKey) !== listKey
  useHabitDrillModule(state.queries.childrenByParent.size > 0)
  const { parentPrompt, confirmParentSettlement, selectParentAncestor } = state.parentPrompts
  const { showEditModal, showSubHabitModal, showRescheduleSheet, habitToEdit, editStartStep, setShowSubHabitModal, setHabitToReschedule, setShowRescheduleSheet, editModalOnSaved, habitToReschedule, subHabitParent, habitToMove, setHabitToMove } = state.modals
  const { rescheduleNext, moveHabitToDay } = state.rescheduleMove
  const { moveIntent, closeMoveParentPicker } = state.move
  const { handleEditModalOpenChange, editHabitLockedGeneral } = state.edit
  const { renderList } = state.rendering
  const { listContainerRef } = state.drag
  const { showDeleteConfirm, deletePending, habitToDuplicate, deleteConfirmation, confirmDuplicate, confirmDelete, closeDelete, cancelDelete, cancelDuplicate } = state.confirmations
  return <>
    <HeldList waiting={waiting} render={() => <>
      {habitsQuery.showLoading ? <ContentFade><HabitListSkeleton /></ContentFade> : null}
      {renderList()}
    </>} />
    <DeferredEditHabitModal
      open={showEditModal}
      onOpenChange={handleEditModalOpenChange}
      habit={habitToEdit}
      startStep={editStartStep ?? undefined}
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

    <DeferredSkipToDaySheet
      open={habitToMove !== null}
      today={selectedDateStr}
      title={t('habits.reschedule.toDayTitle')}
      firstWayLabel={rescheduleNext.label}
      onClose={() => setHabitToMove(null)}
      onSkipNextOccurrence={() => { if (habitToMove) void moveHabitToDay(habitToMove, rescheduleNext.date) }}
      onSkipToDate={(toDate) => { if (habitToMove) void moveHabitToDay(habitToMove, toDate) }}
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
  else if (habit.dueTime) tokens.push(habit.dueEndTime ? `${displayTime(habit.dueTime)} - ${displayTime(habit.dueEndTime)}` : displayTime(habit.dueTime))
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

function openEdit({ context, habit }: ReturnType<RowLatest>, isDrillCard: boolean, startStep: HabitFlowStepKey | null) {
  context.setHabitToEdit(habit)
  const onSaved = isDrillCard ? () => context.drill.refreshCurrent() : null
  context.setEditModalOnSaved(() => onSaved)
  context.setEditStartStep(startStep)
  context.setShowEditModal(true)
}

function createRowActions(latest: RowLatest, { canReorder, canSkip, canReschedule, isDrillCard, drillsIn }: RowActionFlags): HabitRowActions {
  return {
    onReorder: canReorder ? (direction) => latest().onReorder?.(direction) : undefined,
    onLog: () => latest().context.handleDirectToggle(latest().habit, 'log'),
    onUnlog: () => latest().context.handleDirectToggle(latest().habit, 'unlog'),
    onSkip: canSkip ? (onStart) => latest().context.skipFromRow(latest().habit, onStart) : undefined,
    onDuplicate: () => latest().context.confirmations.promptDuplicate(latest().habit),
    onEdit: () => openEdit(latest(), isDrillCard, null),
    onMoveParent: () => latest().context.openMoveParentPicker(latest().habit.id),
    onReschedule: canReschedule
      ? () => {
        const { context, habit } = latest()
        if (rescheduleWay(habit, { readOnly: false, done: false, movesTurn: context.movesTurn }) === 'move') { context.setHabitToMove(habit); return }
        context.setHabitToReschedule(habit)
        context.setShowRescheduleSheet(true)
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
  const todayList = context.view === 'today' && context.todayLayout === 'list'
  const offersMoves = todayList && !isSelectMode
  const canMoveEarlier = offersMoves && context.canMoveHabit(habit, -1)
  const canMoveLater = offersMoves && context.canMoveHabit(habit, 1)
  const moves = useMemo(() => offersMoves ? { earlier: canMoveEarlier, later: canMoveLater } : undefined, [offersMoves, canMoveEarlier, canMoveLater])
  const waitsForNextDate = context.waitsForNextDate(habit)
  const shown = useMemo(() => waitsForNextDate ? asNextOccurrence(habit) : habit, [waitsForNextDate, habit])
  const { maxInlineDepth } = context.drag
  const latest = useRef({ context, habit, onReorder: options?.onReorder })
  useLayoutEffect(() => { latest.current = { context, habit, onReorder: options?.onReorder } })

  const progress = hasChildren ? getChildrenProgress(habit.id) : undefined
  const done = progress?.done
  const total = progress?.total
  const childProgress = useMemo(() => done === undefined || total === undefined ? undefined : { done, total }, [done, total])
  const state = deriveRowState(context, shown, recentlyCompletedIds.has(habit.id))
  const tokens = buildMetaTokens(context, shown, hasChildren, childProgress)
  const dateModel = buildHabitRowDateModel(habit, selectedDateStr, todayStr)
  const { canLog, dateStatusKey, completionStatusUnavailable } = dateModel
  const completionReadOnly = waitsForNextDate || dateModel.completionReadOnly
  const completionReasonKey = waitsForNextDate ? 'habits.todayBoundary.doneToday' : dateModel.completionReasonKey
  if (dateStatusKey) tokens.push({ kind: 'date-status', label: t(dateStatusKey) })
  // WHY: String() and Boolean() give the dependencies a known primitive type, or preserve-manual-memoization fails. https://react.dev/reference/eslint-plugin-react-hooks/lints/preserve-manual-memoization
  const metaContent = String(JSON.stringify(tokens))
  const meta = useMemo(() => JSON.parse(metaContent) as HabitRowMetaToken[], [metaContent])

  const isDrillCard = Boolean(options?.isDrillCard)
  const drillsIn = isDrillCard || depth >= maxInlineDepth
  const canReorder = Boolean(options?.onReorder)
  const canSkip = Boolean(!completionReadOnly && canSkipHabitOnDate(habit, selectedDateStr, todayStr) && !habit.isGeneral)
  const canReschedule = rescheduleWay(habit, { readOnly: waitsForNextDate || isRescheduleReadOnly(habit, selectedDateStr, todayStr, dateModel.completionReadOnly), done: false, movesTurn: context.movesTurn }) !== null
  // eslint-disable-next-line react-hooks/refs -- the reader runs only inside the event handlers of the row, never in render
  const actions = useMemo<HabitRowActions>(() => createRowActions(() => latest.current, { canReorder, canSkip, canReschedule, isDrillCard, drillsIn }), [canReorder, canSkip, canReschedule, isDrillCard, drillsIn])

  return (
    <>
      <HabitRow
        habit={shown}
        href={habitHref(habit.id, selectedDateStr)}
        reorderInstructionsId={options?.reorderInstructionsId}
        structuralColumn
        drillInsteadOfExpand={drillsIn}
        state={state}
        meta={meta}
        canLog={canLog}
        completionReadOnly={completionReadOnly}
        completionStatusUnavailable={completionStatusUnavailable}
        fillsCheckAtPress
        leavesAtSkip={!hasChildren}
        completionReason={completionReasonKey ? t(completionReasonKey) : undefined}
        child={depth > 0}
        depth={depth}
        selectMode={isSelectMode}
        leadCheck={todayList}
        moves={moves}
        selected={selectedHabitIds?.has(habit.id) ?? false}
        hasChildren={hasChildren}
        hasSubHabits={hasSubHabits}
        expanded={!isDrillCard && depth < maxInlineDepth && !collapsedIds.has(habit.id)}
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

const isDoneOnDial = (recentlyCompletedIds: ReadonlySet<string>, habit: NormalizedHabit) =>
  recentlyCompletedIds.has(habit.id) || isHabitDoneForRange(habit)

function dialRowInfo(context: HabitListRenderingContext, habit: NormalizedHabit, depth: number, hasChildren: boolean): DialRowInfo {
  const { getChildrenProgress, recentlyCompletedIds, selectedDateStr, todayStr, moveHabitByKeyboard } = context
  const progress = hasChildren ? getChildrenProgress(habit.id) : undefined
  const state = deriveRowState(context, habit, recentlyCompletedIds.has(habit.id))
  const { canLog, completionReadOnly, completionStatusUnavailable } = buildHabitRowDateModel(habit, selectedDateStr, todayStr)
  const canSkip = Boolean(!completionReadOnly && canSkipHabitOnDate(habit, selectedDateStr, todayStr) && !habit.isGeneral)
  const canReschedule = rescheduleWay(habit, { readOnly: isRescheduleReadOnly(habit, selectedDateStr, todayStr, completionReadOnly), done: false, movesTurn: context.movesTurn }) !== null
  const latest: RowLatest = () => ({ context, habit, onReorder: (direction) => moveHabitByKeyboard(habit, direction) })
  const actions = createRowActions(latest, { canReorder: true, canSkip, canReschedule, isDrillCard: false, drillsIn: false })
  return {
    habit, depth, hasChildren, state,
    progress,
    loggable: !completionReadOnly && canLog && !completionStatusUnavailable,
    readOnly: completionReadOnly,
    canDrill: habit.hasSubHabits,
    actions,
  }
}

function dialFactsOf({ selectedDateStr, todayStr, locale, displayTime, t }: HabitListRenderingContext, { habit, hasChildren }: DialRowInfo, done: boolean, partsLabel: string | undefined) {
  return buildDialFacts(habit, { done, hasChildren, partsLabel, selectedDate: selectedDateStr, today: todayStr, locale, displayTime, t })
}

function renderListRow(context: HabitListRenderingContext, sortable: boolean, Sortable: typeof LoadedSortableHabitItem | null, { item, heading, gap }: HabitListRow): React.ReactNode {
  const { reorderInstructionsId, moveHabitByKeyboard } = context
  if (!item) return <h2 className="m-0 text-[13px] font-normal text-[var(--fg-3)]" style={{ paddingTop: gap }}>{heading}</h2>
  const row = renderHabitCard(context, item.habit, item.depth, item.hasChildren, item.hasSubHabits, sortable ? {
    reorderInstructionsId, onReorder: (direction) => moveHabitByKeyboard(item.habit, direction),
  } : undefined)
  return <div style={{ paddingTop: gap }}>{sortable && Sortable ? <Sortable id={item.id}>{row}</Sortable> : row}</div>
}

function renderRows(context: HabitListRenderingContext, sortable: boolean, Sortable: typeof LoadedSortableHabitItem | null): React.ReactNode {
  const { rows, isDragging, activeId } = context.drag
  return <Suspense fallback={<HabitListSkeleton />}>
    <LateRows rows={rows} estimate={habitRowHeight} renderRow={renderListRow.bind(null, context, sortable, Sortable) as (row: HabitListRow) => React.ReactNode}
      still={sortable || isDragging} keepKey={activeId} edgeControl="[data-habit-row-body]" />
  </Suspense>
}

function renderEmptyList(context: HabitListRenderingContext): React.ReactNode {
  const { searchQuery, onClearSearch, onCreate, frequencyUnit, onClearFrequency, view, t, createRefusal, accountHabitCount } = context

  if (searchQuery.trim()) return <SearchEmpty query={searchQuery.trim()} onClearSearch={onClearSearch} onCreate={onCreate} />
  if (frequencyUnit) return <HabitListFrequencyEmptyState frequencyUnit={frequencyUnit} onClear={onClearFrequency} />
  if (view !== 'today') return <HabitListEmptyState title={t(view === 'general' ? 'habits.emptyGeneral' : 'habits.emptyState')} description="" askAiLabel={t('habits.askAi')} onAskAi={() => useUIStore.getState().setAiConversationOpen(true)} actionLabel={t('habits.createManually')} onAction={onCreate} createRefusal={createRefusal} />
  return accountHabitCount.isLoaded && accountHabitCount.count === 0 ? (
    <HabitListEmptyState
      title={t('habits.emptyState')}
      description={t('habits.noHabitsBody')}
      askAiLabel={t('habits.askAi')}
      onAskAi={() => useUIStore.getState().setAiConversationOpen(true)}
      actionLabel={t('habits.createManually')}
      onAction={onCreate}
      createRefusal={createRefusal}
    />
  ) : <HabitListNothingOpen />
}

function renderMainContent(context: HabitListRenderingContext): React.ReactNode {
  const { drill, t, startAddSubHabit, refusedSubHabitParentId, isOnline, onShowCompleted } = context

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

  return <SortableRows context={context} />
}

function SortableRows({ context }: Readonly<{ context: HabitListRenderingContext }>) {
  const { habits, dndContextId, dragAccessibility, view, todayLayout } = context
  const { handleDragStart, handleDragEnd, restoreAfterDrag, activeDragItems, isDragging, isDndEnabled } = context.drag
  const draw = (Item: typeof LoadedSortableHabitItem | null) => <>{habits.length === 0 ? renderEmptyList(context) : null}{renderRows(context, isDndEnabled, Item)}</>
  if (!isDndEnabled) return draw(null)
  const list = (Item: typeof LoadedSortableHabitItem | null) => <div className={isDragging ? 'is-dragging' : undefined}>{draw(Item)}</div>
  if (habits.length === 0 && view === 'today' && todayLayout !== 'list') return list(null)

  // WHY: Revealing the drag context replaces the fallback DOM, so its rows would lose keyboard focus. https://react.dev/reference/react/Suspense
  return (
    <Suspense fallback={habits.length === 0 ? list(null) : <HabitListSkeleton />}>
      <SortableHabitList
        id={dndContextId}
        accessibility={dragAccessibility}
        items={activeDragItems.map((item) => item.id)}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={restoreAfterDrag}
      >
        {list}
      </SortableHabitList>
    </Suspense>
  )
}

function renderList(context: HabitListRenderingContext): React.ReactNode {
  const { habitsQuery, t, view, accountGeneration, selectedDateStr, searchQuery, filters, launchFromCache, habits, reorderInstructionsId, reorderAnnouncements, drill } = context
  const { setListContainerRef } = context.drag

  if (habitsQuery.isLoading) return null
  if (habitsQuery.isError && !habitsQuery.data) return <PageScroll low><HabitListEmptyState
    title={t('habits.loadError')} description="" actionLabel={t('common.retry')} actionIcon="refresh"
    onAction={() => { void habitsQuery.refetch() }} variant="secondary" /></PageScroll>

  if (view === 'today' && context.todayLayout === 'orbit' && !context.isSelectMode && !searchQuery.trim() && !drill.currentParent && habits.length > 0) {
    return <TodayLaunchContent enabled fromCache={launchFromCache} empty={false}><TodayDial hrefOf={(id) => habitHref(id, selectedDateStr)} stepsEnabled={selectedDateStr === context.todayStr} roots={habits} getVisibleChildren={context.getVisibleChildren} open={context.dialOpen} onToggleOpen={context.toggleDial}
      refusedId={context.isOnline ? null : context.refusedSubHabitParentId} factsOf={(row, done, partsLabel) => dialFactsOf(context, row, done, partsLabel)} canMove={context.canMoveHabit}
      doneOf={(habit) => isDoneOnDial(context.recentlyCompletedIds, habit)} rowOf={(habit, depth, hasChildren) => dialRowInfo(context, habit, depth, hasChildren)} onScene={context.onDialScene ?? noScene} />
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{reorderAnnouncements[0]}</div>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{reorderAnnouncements[1]}</div></TodayLaunchContent>
  }

  return <PageScroll low key={drill.currentParentId ?? view}><ContentFade key={`${view}:${accountGeneration}`}><TodayDaySlide dateStr={selectedDateStr} enabled={view === 'today'}><BulkMotionScope scope={JSON.stringify([selectedDateStr, searchQuery, filters])}><TodayLaunchContent enabled={view === 'today'} fromCache={launchFromCache} empty={habits.length === 0}>{view === 'general' ? <Caption>{t('habits.form.noSchedule')}</Caption> : null}<fieldset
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
  </fieldset></TodayLaunchContent></BulkMotionScope></TodayDaySlide></ContentFade>{drill.currentParentId ? null : context.footer}</PageScroll>
}

type HabitListRenderingContext = Pick<ReturnType<typeof useHabitListModalState>, 'cardSelectedDate' | 'setHabitToEdit' | 'setEditModalOnSaved' | 'setEditStartStep' | 'setShowEditModal' | 'setHabitToReschedule' | 'setShowRescheduleSheet' | 'setHabitToMove' | 'refusedSubHabitParentId'> & Pick<ReturnType<typeof useHabitListQueries>, 't' | 'displayTime' | 'selectedDateStr' | 'todayStr' | 'movesTurn' | 'locale' | 'isOnline' | 'dndContextId' | 'accountHabitCount' | 'frequencyUnit' | 'dragAccessibility' | 'habitsQuery' | 'launchFromCache' | 'accountGeneration'> & Pick<ReturnType<typeof useHabitListProgress>, 'getChildrenProgress'> & Pick<ReturnType<typeof useHabitRecentCompletionState>, 'recentlyCompletedIds'> & { drag: ReturnType<typeof useHabitListDrag> } & { isSelectMode: boolean } & Pick<HabitListProps, 'selectedHabitIds' | 'onToggleSelection' | 'onEnterSelectMode' | 'onClearSearch' | 'onClearFrequency' | 'onCreate' | 'filters' | 'createRefusal' | 'onShowCompleted' | 'onDialScene' | 'footer'> & Pick<ReturnType<typeof useHabitListCollapse>, 'collapsedIds' | 'toggleExpand' | 'dialOpen' | 'toggleDial'> & Pick<ReturnType<typeof useParentPromptQueue>, 'handleDirectToggle' | 'skipFromRow'> & { confirmations: ReturnType<typeof useHabitListConfirmations> } & Pick<ReturnType<typeof useHabitListVisibility>, 'drill' | 'getVisibleChildren' | 'waitsForNextDate'> & Pick<ReturnType<typeof useHabitListMoveState>, 'openMoveParentPicker'> & Pick<ReturnType<typeof createHabitListSubHabitActions>, 'startAddSubHabit'> & Pick<ReturnType<typeof useHabitListEditState>, 'openDetail'> & Pick<ReturnType<typeof useHabitListKeyboardReorder>, 'reorderInstructionsId' | 'moveHabitByKeyboard' | 'canMoveHabit' | 'reorderAnnouncements'> & Pick<ReturnType<typeof useHabitListRoots>, 'habits'> & { searchQuery: string } & { view: HabitView } & { todayLayout: TodayLayout }

function createHabitListRendering(context: HabitListRenderingContext) {
  return { renderList: renderList.bind(null, context) }
}

type HabitListModelInputs = Pick<HabitListProps, 'ref' | 'onShowCompleted' | 'selectedHabitIds' | 'onBulkMove' | 'onClearSearch' | 'onClearFrequency' | 'filters' | 'onToggleSelection' | 'onEnterSelectMode' | 'onCreate' | 'createRefusal' | 'footer' | 'onAllLoadedIdsChange' | 'onAllCollapsedChange' | 'onSurfaceOpenChange' | 'onDialScene'> & { view: HabitView } & { todayLayout: TodayLayout } & { requestedDate: HabitListProps['selectedDate'] } & { showCompleted: boolean } & { isSelectMode: boolean } & { searchQuery: string }

function useHabitListModel(parameters: HabitListModelInputs) {
  const habitListQueries = useHabitListQueries(parameters)
  const habitRecentCompletionState = useHabitRecentCompletionState(habitListQueries)
  const habitRecentCompletions = useHabitRecentCompletions({ ...habitListQueries, ...habitRecentCompletionState })
  const habitListVisibility = useHabitListVisibility(habitListQueries, parameters, habitRecentCompletionState)
  const habitListCollapse = useHabitListCollapse(habitListQueries, parameters)
  const habitListRoots = useHabitListRoots(habitListQueries, parameters, habitRecentCompletionState, habitListVisibility)
  const habitListProgress = useHabitListProgress(habitListVisibility, parameters, habitListQueries)
  const drag = useHabitListDrag(habitListVisibility, parameters.view, habitListRoots, habitListQueries, habitListCollapse, parameters.isSelectMode)
  const habitListKeyboardReorder = useHabitListKeyboardReorder(habitListQueries, drag, (habit) => habit.parentId ? habitListVisibility.getVisibleChildren(habit.parentId) : habitListRoots.habits)
  const habitListModalState = useHabitListModalState(parameters, habitListQueries)
  const confirmations = useHabitListConfirmations(habitListQueries)
  const habitListMoveState = useHabitListMoveState(habitListQueries, parameters)
  const habitListEditState = useHabitListEditState(habitListModalState, habitListQueries)
  const habitListActions = createHabitListSubHabitActions({ ...habitListQueries, ...habitListModalState, ...habitListCollapse })
  const parentPromptQueue = useParentPromptQueue({ additionalHabitsById: habitListVisibility.drill.settlementHabitsById, additionalHabitsUpdatedAtById: habitListVisibility.drill.settlementUpdatedAtById, ...habitListQueries, ...habitListVisibility, ...parameters, ...habitRecentCompletions })
  useHabitListSurfaceState(habitRecentCompletions, confirmations, habitListVisibility, habitListModalState, parentPromptQueue, habitListMoveState, parameters)
  const rescheduleMove = useHabitListRescheduleMove(habitListQueries, parentPromptQueue, habitListVisibility)
  useHabitListHandle(parameters, habitListCollapse, habitListRoots, habitRecentCompletions, parentPromptQueue, habitListMoveState)
  useResetOnTodayReset(() => {
    habitListCollapse.resetOpen()
    habitRecentCompletions.resetRecentlyCompleted()
    habitListVisibility.drill.drillReset()
    habitListEditState.handleEditModalOpenChange(false)
    habitListModalState.setShowSubHabitModal(false)
    habitListModalState.setSubHabitParent(null)
    habitListModalState.setRefusedSubHabitParentId(null)
    habitListModalState.setShowRescheduleSheet(false)
    habitListModalState.setHabitToReschedule(null)
    habitListModalState.setHabitToMove(null)
    confirmations.cancelDelete()
    confirmations.cancelDuplicate()
    habitListMoveState.closeMoveParentPicker()
    parentPromptQueue.dismissParentPrompts()
  })
  const habitListRendering = createHabitListRendering({ ...habitListModalState, ...habitListQueries, ...habitListProgress, ...habitRecentCompletionState, drag, ...parameters, ...habitListCollapse, ...parentPromptQueue, confirmations, ...habitListVisibility, ...habitListMoveState, ...habitListActions, ...habitListEditState, ...habitListKeyboardReorder, ...habitListRoots })
  return { queries: habitListQueries, modals: habitListModalState, move: habitListMoveState,
    edit: habitListEditState, parentPrompts: parentPromptQueue, rendering: habitListRendering, drag, confirmations, rescheduleMove }
}
