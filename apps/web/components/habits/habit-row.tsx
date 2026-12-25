'use client'

import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { memo, useId, type CSSProperties, type KeyboardEvent, type ReactNode, type RefCallback } from 'react'
import { agreeHourArticle, getHabitRowSelectionSpacerWidth, getHabitRowTypeLabelKey, HABIT_ROW_MIN_HEIGHT, isHabitDoneForRange, isLoggedParentHabitRow, stripInlineMarkdown, visibleHabitRowMetaTokens } from '@orbit/shared/utils'
import { PersonalTextAction } from '@/components/ui/personal-text-action'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useTranslations } from 'next-intl'
import type { HabitRowBase, HabitStatus } from '@orbit/shared/contracts/lists'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { ChevronDown } from '@/components/ui/icons'
import { Checkbox } from '@/components/ui/checkbox'
import { buildHabitRowMetaTokens, HabitRowContent, MetaStrip, type HabitRowDescription, type HabitRowMetaToken } from './habit-row-content'
import { HabitMark } from '@/components/kit/habit-mark'
import { HabitRowTrailing } from './habit-row-trailing'
import { useHabitRowSupportingMeta, useHabitRowMetadataFit } from './use-habit-row-large-text'
import { useHabitRowActivation } from './use-habit-row-activation'
import { useCheckPress, useSkipPress } from './use-check-press'

export type { HabitRowMetaToken }

const EMPTY_META: HabitRowMetaToken[] = []
const EMPTY_ACTIONS: HabitRowActions = {}

/** Action callbacks consumed by HabitRow. Mirrors the mobile shape so that
 *  cross-platform call sites can pass the same handler bag. */
export interface HabitRowActions {
  onLog?: () => unknown
  onUnlog?: () => unknown
  onSkip?: () => unknown
  onReschedule?: () => void
  onDelete?: () => void
  onDuplicate?: () => void
  onEdit?: () => void
  onMoveParent?: () => void
  onDetail?: () => void
  onDrillInto?: () => void
  onToggleSelection?: () => void
  onAddSubHabit?: () => void
  onToggleExpand?: () => void
  onEnterSelectMode?: () => void
  onReorder?: (direction: -1 | 1) => void
}

interface HabitRowProps {
  habit: NormalizedHabit
  state?: HabitStatus
  meta?: HabitRowMetaToken[]
  canLog?: boolean
  completionReadOnly?: boolean
  completionReason?: string
  completionStatusUnavailable?: boolean
  fillsCheckAtPress?: boolean
  leavesAtSkip?: boolean
  child?: boolean
  depth?: HabitRowBase['depth']
  drillInsteadOfExpand?: boolean
  structuralColumn?: boolean
  selectMode?: boolean
  selected?: boolean
  hasChildren?: boolean
  hasSubHabits?: boolean
  expanded?: boolean
  childProgress?: { done: number; total: number }
  reorderInstructionsId?: string
  actions?: HabitRowActions
}

function shownCheckState(state: HabitStatus, done: boolean, shown: boolean): HabitStatus {
  if (state === 'bad' || shown === done) return state
  return shown ? 'done' : 'empty'
}

export function buildMenuItems(
  t: ReturnType<typeof useTranslations>,
  actions: HabitRowActions,
  canDrillInto: boolean,
  completionReadOnly: boolean,
  isGeneral: boolean,
  state: HabitStatus,
): MenuItem[] {
  const items: MenuItem[] = []
  if (actions.onEdit) items.push({ id: 'edit', label: t('common.edit'), icon: 'pencil' })
  if (actions.onSkip && !completionReadOnly && !isGeneral) items.push({ id: 'skip', label: t('habits.actions.skip'), icon: 'player-skip-forward' })
  if (actions.onReschedule && state !== 'done' && !completionReadOnly) items.push({ id: 'reschedule', label: t('habits.actions.rescheduleAstra'), icon: 'calendar-event' })
  if (actions.onAddSubHabit) items.push({ id: 'add', label: t('habits.actions.addSubHabit'), icon: 'subtask' })
  if (actions.onMoveParent) items.push({ id: 'move', label: t('habits.actions.moveUnder'), icon: 'arrows-move' })
  if (actions.onDuplicate) items.push({ id: 'duplicate', label: t('habits.actions.duplicate'), icon: 'copy' })
  if (actions.onEnterSelectMode) items.push({ id: 'select', label: t('common.select'), icon: 'checkbox' })
  if (canDrillInto) items.push({ id: 'drill', label: t('habits.actions.openSubHabits'), icon: 'list-tree' })
  if (actions.onDelete) items.push({ id: 'delete', label: t('habits.actions.delete'), icon: 'trash', destructive: true })
  return items
}

export function runMenuAction(actions: HabitRowActions, id: string): void {
  const handlers: Record<string, (() => unknown) | undefined> = {
    add: actions.onAddSubHabit,
    move: actions.onMoveParent,
    skip: actions.onSkip,
    reschedule: actions.onReschedule,
    edit: actions.onEdit,
    duplicate: actions.onDuplicate,
    select: actions.onEnterSelectMode,
    drill: actions.onDrillInto,
    delete: actions.onDelete,
  }
  handlers[id]?.()
}

function SelectionSpacer({ width }: Readonly<{ width: number }>) {
  if (width <= 0) return null
  return <span aria-hidden="true" data-habit-row-trailing-slot="" className="shrink-0" style={{ width, minHeight: TOUCH_TARGET_MIN, pointerEvents: 'none' }} />
}

function supportingControlsClass(leading: boolean) {
  return `pointer-events-none *:pointer-events-auto relative ${leading ? 'col-start-3' : 'col-start-2'} row-start-1 flex items-start`
}

function HabitRowSelection({ label, selected, onToggle }: Readonly<{ label: string; selected: boolean; onToggle?: () => void }>) {
  return (
    <button type="button" data-habit-row-control="selection" aria-label={label} aria-pressed={selected} onClick={() => onToggle?.()}
      className="press-hit-layer col-start-1 row-start-1 -ms-3 flex min-h-[48px] w-[48px] shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 transition-[background-color,scale] [transition-duration:var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-out)] motion-safe:active:scale-[0.96]">
      <Checkbox checked={selected} onChange={() => onToggle?.()} as="span" />
    </button>
  )
}

function HabitRowStructuralColumn({
  hasChildren,
  drillInsteadOfExpand,
  expanded,
  onToggleExpand,
  collapseLabel,
  expandLabel,
  drillLabel,
}: Readonly<{
  hasChildren: boolean
  drillInsteadOfExpand: boolean
  expanded: boolean
  onToggleExpand?: () => void
  collapseLabel: string
  expandLabel: string
  drillLabel: string
}>) {
  if (!hasChildren) return null
  return (
    <button
      type="button"
      onClick={() => onToggleExpand?.()}
      data-habit-row-control="disclosure"
      aria-label={drillInsteadOfExpand ? drillLabel : expanded ? collapseLabel : expandLabel}
      aria-expanded={drillInsteadOfExpand ? undefined : expanded}
      className="press-hit-layer flex min-h-[48px] w-[48px] shrink-0 appearance-none items-center justify-center rounded-full border-0 bg-transparent text-[var(--fg-3)] transition-[background-color,scale] [transition-duration:var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-out)] cursor-pointer motion-safe:active:scale-[0.96]"
    >
      <ChevronDown
        size={20}
        strokeWidth={2}
        aria-hidden="true"
        style={{ transform: expanded ? 'rotate(0deg)' : 'rotate(-90deg)' }}
      />
    </button>
  )
}

export const HabitRow = memo(function HabitRow(props: Readonly<HabitRowProps>) {
  return props.habit.nextReminderAtUtc ? <RepeatHabitRow {...props} /> : <HabitRowView {...props} />
})

function RepeatHabitRow(props: Readonly<HabitRowProps>) {
  'use memo'
  const t = useTranslations()
  const { displayReminderClock: displayClock } = useTimeFormat()
  const next = props.habit.nextReminderAtUtc
  return <HabitRowView {...props} meta={[...(props.meta ?? EMPTY_META), ...(next ? [agreeHourArticle(t('habits.nextReminder', { time: displayClock(next) }))] : [])]} />
}

function rowTitleLook(isBadHabit: boolean, done: boolean, loggedParent: boolean, isChild: boolean): { struck: boolean; titleTone: 'fg1' | 'fg2' | 'meta' } {
  const struck = done && !isBadHabit
  if (struck || (loggedParent && isBadHabit)) return { struck, titleTone: 'meta' }
  return { struck, titleTone: isChild ? 'fg2' : 'fg1' }
}

function HabitRowView({
  habit,
  state = 'empty',
  meta: supplementalMeta = EMPTY_META,
  canLog = true,
  completionReadOnly = false,
  completionReason,
  completionStatusUnavailable = false,
  fillsCheckAtPress = false,
  leavesAtSkip = false,
  child = false,
  depth = Number(child),
  drillInsteadOfExpand = false,
  structuralColumn = false,
  selectMode = false,
  selected = false,
  hasChildren = false,
  hasSubHabits = false,
  expanded = false,
  childProgress,
  reorderInstructionsId,
  actions = EMPTY_ACTIONS,
}: Readonly<HabitRowProps>) {
  'use memo'
  const t = useTranslations()
  const meta = buildHabitRowMetaTokens(habit, supplementalMeta, t)
  const { supportingMeta: depthSupportingMeta, measureRef, largeText } = useHabitRowSupportingMeta(depth)
  const description = useRowDescription(habit.description)
  const {
    onDetail,
    onToggleSelection,
    onToggleExpand,
    onDrillInto,
  } = actions
  const canDrillInto = hasSubHabits && !!onDrillInto
  const isDone = state === 'done' || isHabitDoneForRange(habit)
  const graphicState = habit.isBadHabit ? 'bad' : state
  const loggedParent = isLoggedParentHabitRow(habit, hasChildren)
  const visibleMeta = visibleHabitRowMetaTokens(meta, loggedParent)
  const hiddenNextDue = loggedParent ? undefined : meta.find((token): token is Extract<HabitRowMetaToken, { kind: 'future' }> => typeof token !== 'string' && token.kind === 'future')
  const menuItems = buildMenuItems(t, actions, canDrillInto, completionReadOnly, habit.isGeneral, graphicState)
  const { rowRef, narrow } = useHabitRowMetadataFit(JSON.stringify([habit.id, meta, selectMode, selected, structuralColumn, hasChildren, menuItems.length > 0, child, depth, depthSupportingMeta]), largeText, measureRef, description !== undefined)
  const supportingMeta = !selectMode && (depthSupportingMeta || narrow)
  const isChild = child || depth > 0
  const titleSize = isChild ? 'sm' : 'md'
  const fullTitle = structuralColumn && hasChildren && !largeText

  const rowPadding = habitRowPadding(supportingMeta, largeText)
  const rowPrimaryAction = selectMode ? onToggleSelection : onDetail

  function handleRowClick() {
    rowPrimaryAction?.()
  }

  const check = useCheckPress(habit, isDone)
  function handleToggleStatus() {
    if (completionReadOnly || (!canLog && !isDone)) return
    check.toggle(actions, fillsCheckAtPress)
  }

  const skipPress = useSkipPress(habit)
  function handleMenuPress(id: string) {
    if (id === 'skip' && leavesAtSkip) skipPress.show()
  }
  function handleMenuClose() {
    skipPress.release()
  }
  function handleMenuSelect(id: string) {
    const { onSkip } = actions
    if (id === 'skip' && leavesAtSkip && onSkip) skipPress.write(onSkip)
    else runMenuAction(actions, id)
  }

  const { struck, titleTone } = rowTitleLook(habit.isBadHabit, check.done, loggedParent, isChild)

  const primaryContent = (
    <>
      <HabitMark emoji={habit.emoji} title={habit.title} size={isChild ? 'small' : 'row'} />

      <HabitRowContent expanded={selectMode && selected}
        fullTitle={fullTitle}
        description={description}
        typeOnSupportingLine={supportingMeta}
        largeText={largeText}
        habit={habit}
        titleSize={titleSize}
        titleTone={titleTone}
        visibleMeta={visibleMeta}
        hiddenNextDueLabel={hiddenNextDue?.label}
      />
    </>
  )
  const controls = (
    <>
      {structuralColumn ? (
        <HabitRowStructuralColumn
          hasChildren={hasChildren}
          drillInsteadOfExpand={drillInsteadOfExpand}
          drillLabel={t('habits.actions.openSubHabits')}
          expanded={expanded}
          onToggleExpand={onToggleExpand}
          collapseLabel={t('common.collapse')}
          expandLabel={t('common.expand')}
        />
      ) : null}

      {selectMode ? <SelectionSpacer width={getHabitRowSelectionSpacerWidth(false, structuralColumn)} /> : (
        <HabitRowTrailing
          habit={habit}
          hasChildren={hasChildren}
          childProgress={childProgress}
          state={shownCheckState(graphicState, isDone, check.done)}
          isDone={check.done}
          canLog={canLog}
          menuItems={menuItems}
          onMenuPress={handleMenuPress}
          onMenuSelect={handleMenuSelect}
          onMenuClose={handleMenuClose}
          actions={actions}
          onToggleStatus={handleToggleStatus}
          completionReadOnly={completionReadOnly}
          completionReason={completionReason}
          completionStatusUnavailable={completionStatusUnavailable}
        />
      )}
    </>
  )
  const selectionLabel = [`${habit.title}, ${t(getHabitRowTypeLabelKey(habit))}`, ...meta.flatMap((token) => typeof token !== 'string' && token.kind === 'checklist' ? [token.label] : [])].join(' ')
  const leadControl = structuralColumn && selectMode ? <HabitRowSelection label={selectionLabel} selected={selected} onToggle={onToggleSelection} /> : null
  const rowContents = (
    <>
      {leadControl}
      <HabitRowPrimaryButton onClick={handleRowClick} supportingMeta={supportingMeta}
        description={description}
        largeText={largeText} isChild={isChild} rowPadding={rowPadding} meta={meta} visibleMeta={visibleMeta} independentText={selectMode} leading={Boolean(leadControl)} label={`${habit.title}, ${t(getHabitRowTypeLabelKey(habit))}`}
        onReorder={actions.onReorder} reorderInstructionsId={reorderInstructionsId}>
        {primaryContent}
      </HabitRowPrimaryButton>
      {supportingMeta ? <div data-habit-row-controls="" className={supportingControlsClass(Boolean(leadControl))} style={{ gap: SPACING.s4, paddingBlockStart: isChild ? SPACING.s4 : SPACING.s8 }}>{controls}</div> : <div data-habit-row-controls="" className="flex shrink-0 items-center" style={{ gap: SPACING.s4 }}>{controls}</div>}
    </>
  )

  return (
    <HabitRowLayout measureRef={rowRef} habitId={habit.id} habitTitle={habit.title} depth={depth} state={graphicState}
      isChild={isChild} done={struck} compact={selectMode} supportingMeta={supportingMeta} leading={Boolean(leadControl)} leaving={skipPress.leaving}>
      {rowContents}
    </HabitRowLayout>
  )
}

function useRowDescription(description: NormalizedHabit['description']): HabitRowDescription | undefined {
  const id = useId()
  const text = stripInlineMarkdown(description ?? '')
  return text ? { id, text } : undefined
}

function selectTextClass(supportingMeta: boolean, leading: boolean) {
  if (!supportingMeta) return 'grid flex-1 self-stretch'
  return `${leading ? 'col-start-2 col-end-[-1]' : 'col-start-1 col-span-full'} row-start-1 row-span-2 grid grid-cols-subgrid grid-rows-subgrid`
}

function HabitRowPrimaryButton({ onClick, supportingMeta, largeText, isChild, rowPadding, meta, visibleMeta, onReorder, reorderInstructionsId, children, independentText, leading, label, description }: Readonly<{
  onClick: () => void
  leading: boolean
  independentText: boolean
  label: string
  description?: HabitRowDescription
  supportingMeta: boolean
  largeText: boolean
  isChild: boolean
  rowPadding: CSSProperties
  meta: HabitRowMetaToken[]
  visibleMeta: HabitRowMetaToken[]
  onReorder?: (direction: -1 | 1) => void
  reorderInstructionsId?: string
  children: ReactNode
}>) {
  const t = useTranslations()
  const contentId = useId()
  const activation = useHabitRowActivation(onClick)
  const reorder = habitRowReorderProps(onReorder)
  const accessibleLabel = [label, meta.filter((token) => typeof token === 'string' || token.kind !== 'type').map((token) => typeof token === 'string' ? token : token.label).join('·')].filter(Boolean).join(' ')
  const layoutClass = supportingMeta ? 'grid grid-cols-subgrid grid-rows-subgrid' : 'flex'
  const control = (
      <button
        type="button"
        {...reorder}
        {...activation}
        onKeyDown={(event) => {
          reorder.onKeyDown?.(event)
          if (!event.defaultPrevented) activation.onKeyDown(event)
        }}
        data-habit-row-body=""
        aria-label={accessibleLabel}
        aria-roledescription={onReorder ? t('dragAndDrop.roleDescription') : undefined}
        aria-describedby={[description?.id, reorderInstructionsId].filter(Boolean).join(' ')}
        className={`${layoutClass} col-start-1 col-span-full row-start-1 row-span-2 min-w-0 flex-1 items-center self-stretch overflow-hidden rounded-[20px] appearance-none border-0 bg-transparent text-left`}
        style={rowPadding}
      >
        {supportingMeta ? (
          <div data-habit-row-heading="" className="col-start-1 row-start-1 flex min-w-0 items-start" style={{ gap: 12, minHeight: `var(--habit-row-heading, ${isChild ? 52 : 68}px)`, paddingBlockStart: isChild ? SPACING.s4 : SPACING.s8 }}>
            {children}
          </div>
        ) : children}
        {supportingMeta ? <HabitRowSupportingFooter visibleMeta={visibleMeta} largeText={largeText} description={description} /> : null}
      </button>
  )
  return independentText ? <PersonalTextAction label={accessibleLabel} contentId={contentId} className={selectTextClass(supportingMeta, leading)} contentClassName={`${layoutClass} col-start-1 col-span-full row-start-1 row-span-2 min-w-0 items-center self-stretch rounded-[20px] text-left`} contentStyle={rowPadding} control={control} /> : control
}

function HabitRowSupportingFooter({ visibleMeta, largeText, description }: Readonly<{
  largeText: boolean
  visibleMeta: HabitRowMetaToken[]
  description?: HabitRowDescription
}>) {
  return (
    <div className="col-span-full row-start-2 flex min-w-0" style={{ gap: 12, paddingInlineEnd: SPACING.s8, paddingBlockStart: SPACING.s4, paddingBlockEnd: SPACING.s8 }}>
      <span className="w-6 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1"><MetaStrip tokens={visibleMeta} description={description} largeText={largeText} supportingLine /></div>
    </div>
  )
}

function HabitRowLayout({ measureRef, habitId, habitTitle, depth, state, isChild, done, compact, supportingMeta, leading, leaving, children }: Readonly<{
  compact: boolean
  done: boolean
  measureRef: RefCallback<HTMLDivElement>
  habitId: string
  habitTitle: string
  depth: number
  state: HabitStatus
  isChild: boolean
  supportingMeta: boolean
  leading: boolean
  leaving: boolean
  children: ReactNode
}>) {
  const minHeight = compact || isChild ? HABIT_ROW_MIN_HEIGHT : 56
  const contentLayoutClass = supportingMeta ? `${leading ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]'} gap-x-[4px]` : 'items-center gap-0'
  return (
    <div ref={measureRef} data-leaving={leaving || undefined} className={leaving ? 'pointer-events-none opacity-0 transition-[opacity,translate] duration-[var(--dur-fast)] ease-[var(--motion-ease-exit)] motion-safe:translate-y-[10px]' : undefined}>
      <div data-testid="habit-row" data-habit-id={habitId} data-habit-title={habitTitle} data-depth={depth} data-status={state} data-done={done || undefined} data-selecting={compact || undefined} tabIndex={-1}
        role="group" aria-label={habitTitle}
        className={`habit-row relative rounded-[20px] ${supportingMeta ? 'grid' : 'flex'} ${contentLayoutClass}`}
        style={{ minHeight, '--habit-row-heading': compact ? `${HABIT_ROW_MIN_HEIGHT}px` : undefined, '--habit-row-indent': `${depth * SPACING.s16}px` } as CSSProperties}>
        {children}
      </div>
    </div>
  )
}

function habitRowReorderProps(onReorder: ((direction: -1 | 1) => void) | undefined) {
  if (!onReorder) return {}
  return {
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
      event.preventDefault()
      onReorder(event.key === 'ArrowUp' ? -1 : 1)
    },
    'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
  }
}

function habitRowPadding(supportingMeta: boolean, largeText: boolean): CSSProperties {
  return {
    paddingBlock: supportingMeta ? SPACING.s0 : SPACING.s4,
    paddingInlineStart: SPACING.s0,
    paddingInlineEnd: supportingMeta ? SPACING.s0 : SPACING.s4,
    gap: supportingMeta ? undefined : 12,
    rowGap: supportingMeta ? 0 : undefined,
    alignItems: largeText ? 'flex-start' : undefined,
  }
}
