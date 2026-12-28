'use client'

import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { memo, useId, type CSSProperties, type KeyboardEvent, type ReactNode, type RefCallback } from 'react'
import { agreeHourArticle, buildHabitRowMenuItems, getHabitRowSelectionSpacerWidth, getHabitRowTypeLabelKey, HABIT_ROW_MIN_HEIGHT, isHabitDoneForRange, isLoggedParentHabitRow, runHabitRowMenuAction, stripInlineMarkdown, visibleHabitRowMetaTokens } from '@orbit/shared/utils'
import { PersonalTextAction } from '@/components/ui/personal-text-action'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useTranslations } from 'next-intl'
import type { HabitRowBase, HabitStatus } from '@orbit/shared/contracts/lists'
import type { SkipChoice } from '@orbit/shared/hooks'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import { ChevronDown } from '@/components/ui/icons'
import { Checkbox } from '@/components/ui/checkbox'
import { buildHabitRowMetaTokens, HabitRowContent, MetaStrip, type HabitRowDescription, type HabitRowMetaToken } from './habit-row-content'
import { HabitMark } from '@/components/kit/habit-mark'
import { HabitRowCompletion, HabitRowTrailing } from './habit-row-trailing'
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
  /** `onStart` runs when the skip begins: at once, or after the person answered what to skip. */
  onSkip?: (onStart?: (choice: SkipChoice) => void) => unknown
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
  leadCheck?: boolean
  moves?: { earlier: boolean; later: boolean }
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

function SelectionSpacer({ width }: Readonly<{ width: number }>) {
  if (width <= 0) return null
  return <span aria-hidden="true" data-habit-row-trailing-slot="" className="shrink-0" style={{ width, minHeight: TOUCH_TARGET_MIN, pointerEvents: 'none' }} />
}

function supportingControlsClass(leading: boolean) {
  return `pointer-events-none *:pointer-events-auto relative ${leading ? 'col-start-3' : 'col-start-2'} row-start-1 flex items-start`
}

const MOVE_MENU = { earlier: 'move-earlier', later: 'move-later' } as const

function withMoves(items: MenuItem[], moves: { earlier: boolean; later: boolean } | undefined, canReorder: boolean, t: ReturnType<typeof useTranslations>): MenuItem[] {
  if (!moves || !canReorder) return items
  const extra: MenuItem[] = [
    { id: MOVE_MENU.earlier, label: t('today.dial.moveEarlier'), icon: 'chevrons-up', disabled: !moves.earlier },
    { id: MOVE_MENU.later, label: t('today.dial.moveLater'), icon: 'chevrons-down', disabled: !moves.later },
  ]
  const at = items.findIndex((item) => item.id === 'delete')
  return at < 0 ? [...items, ...extra] : [...items.slice(0, at), ...extra, ...items.slice(at)]
}

const LEAD_CLASS = 'col-start-1 row-start-1 -ms-3 flex min-h-[48px] w-[48px] shrink-0 items-center justify-center'

function HabitRowSelection({ label, selected, onToggle }: Readonly<{ label: string; selected: boolean; onToggle?: () => void }>) {
  return (
    <button type="button" data-habit-row-control="selection" aria-label={label} aria-pressed={selected} onClick={() => onToggle?.()}
      className={`press-hit-layer ${LEAD_CLASS} cursor-pointer justify-center rounded-full border-0 bg-transparent p-0 transition-[background-color,scale] [transition-duration:var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-out)] motion-safe:active:scale-[0.96]`}>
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

type RowLead = 'selection' | 'check' | 'none'

function rowLead(structuralColumn: boolean, selectMode: boolean, leadCheck: boolean): RowLead {
  if (!structuralColumn) return 'none'
  if (selectMode) return 'selection'
  return leadCheck ? 'check' : 'none'
}

function RowLeadControl({ lead, selection, check }: Readonly<{ lead: RowLead; selection: Parameters<typeof HabitRowSelection>[0]; check: Parameters<typeof HabitRowCompletion>[0] }>) {
  if (lead === 'selection') return <HabitRowSelection {...selection} />
  if (lead === 'check') return <span data-habit-row-lead="" className={`${LEAD_CLASS} [&>.k-check]:h-12`}><HabitRowCompletion {...check} /></span>
  return null
}

function useRowMenuPress(habit: NormalizedHabit, actions: HabitRowActions, leavesAtSkip: boolean) {
  const skipPress = useSkipPress(habit)
  function handleMenuPress(id: string) {
    if (id === 'skip' && leavesAtSkip) skipPress.show()
  }
  function handleMenuClose() {
    skipPress.release()
  }
  function handleMenuSelect(id: string) {
    const { onSkip } = actions
    if (id === MOVE_MENU.earlier || id === MOVE_MENU.later) actions.onReorder?.(id === MOVE_MENU.earlier ? -1 : 1)
    else if (id === 'skip' && leavesAtSkip && onSkip) skipPress.write(() => onSkip())
    else runHabitRowMenuAction(actions, id)
  }
  return { skipPress, handleMenuPress, handleMenuClose, handleMenuSelect }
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
  leadCheck = false,
  moves,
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
  const menuItems = withMoves(buildHabitRowMenuItems(t, { actions, completionReadOnly, isGeneral: habit.isGeneral, isDone: graphicState === 'done', canDrillInto }), moves, Boolean(actions.onReorder), t)
  const compact = selectMode || leadCheck
  const { rowRef, narrow } = useHabitRowMetadataFit(JSON.stringify([habit.id, meta, compact, selected, structuralColumn, hasChildren, menuItems.length > 0, child, depth, depthSupportingMeta]), largeText, measureRef, description !== undefined)
  const supportingMeta = !compact && (depthSupportingMeta || narrow)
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

  const { skipPress, handleMenuPress, handleMenuClose, handleMenuSelect } = useRowMenuPress(habit, actions, leavesAtSkip)

  const { struck, titleTone } = rowTitleLook(habit.isBadHabit, check.done, loggedParent, isChild)

  const trailing = {
    habit, hasChildren, childProgress, canLog, menuItems, actions, completionReadOnly, completionReason, completionStatusUnavailable,
    state: shownCheckState(graphicState, isDone, check.done),
    isDone: check.done,
    onMenuPress: handleMenuPress,
    onMenuSelect: handleMenuSelect,
    onMenuClose: handleMenuClose,
    onToggleStatus: handleToggleStatus,
  }
  const lead = rowLead(structuralColumn, selectMode, leadCheck)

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

      {selectMode ? <SelectionSpacer width={getHabitRowSelectionSpacerWidth(false, structuralColumn)} /> : <HabitRowTrailing {...trailing} completion={lead !== 'check'} />}
    </>
  )
  const selectionLabel = [`${habit.title}, ${t(getHabitRowTypeLabelKey(habit))}`, ...meta.flatMap((token) => typeof token !== 'string' && token.kind === 'checklist' ? [token.label] : [])].join(' ')
  const leadControl = lead === 'none' ? null : <RowLeadControl lead={lead} selection={{ label: selectionLabel, selected, onToggle: onToggleSelection }} check={trailing} />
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
      isChild={isChild} done={struck} compact={compact} selecting={selectMode} supportingMeta={supportingMeta} leading={Boolean(leadControl)} leaving={skipPress.leaving}>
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

function HabitRowLayout({ measureRef, habitId, habitTitle, depth, state, isChild, done, compact, selecting, supportingMeta, leading, leaving, children }: Readonly<{
  compact: boolean
  selecting: boolean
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
      <div data-testid="habit-row" data-habit-id={habitId} data-habit-title={habitTitle} data-depth={depth} data-status={state} data-done={done || undefined} data-selecting={selecting || undefined} tabIndex={-1}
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
