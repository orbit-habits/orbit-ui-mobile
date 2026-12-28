import { marksExistingHabit, type OutcomeLine } from './pending-operation-item-summary'
import { pendingOperationSubItemIds, pendingOperationSubRows, type PendingOperationSubRow } from './pending-operation-sub-habits'
import { groupPendingOperationItems } from './pending-operation-item-groups'
import type { AgentOperationResult, HabitPlacement, PendingAgentOperation, PendingOperationChange, PendingOperationItem, PendingOperationFieldOptions, PendingOperationPlacement } from '../types/ai'
import type {
  PendingOperationCardStatus,
  PreparedPendingOperationStepUp,
  PendingOperationExecutionResult,
} from '../hooks/pending-operation-card-core'
import { getCreatedApiKeySecret, getPendingOperationCardPresentation, getPendingOperationItemResults, getPendingOperationPartialMutation } from '../hooks/pending-operation-card-core'
import { isPendingOperationEditableField } from '../hooks/pending-operation-revision-core'
import type { PendingOperationCardLabels } from './pending-operation-card'
import { getActionChipNavigation } from './action-chips'
import type { AiNextAction } from '../types/ai-offer'

export interface PreviewItemTitleProps {
  meta?: string
  detail?: string
  title: string
  icon?: string
  /** The line is a habit, so it starts with its mark. */
  habit?: boolean
  proposed?: boolean
  rename?: { label: string; disabled: boolean; onSave: (title: string) => Promise<boolean>; onDraftChange?: (title: string | undefined) => void }
}


export interface PendingOperationButtonSpec {
  icon?: 'refresh' | 'close' | 'edit'
  disabled?: boolean
  focusRequest?: number
  shouldFocus?: () => boolean
  label: string
  hint?: string
  accessibleName?: string
  loading?: boolean
  onClick: () => void
  variant?: 'destructive' | 'ghost' | 'primary' | 'secondary'
}

export interface PendingOperationConfirmSheetProps {
  confirmLabel: string
  destructive: boolean
  message: string
  onCancel: () => void
  onConfirm: () => void
  open: boolean
  title: string
}

export interface PendingOperationVerificationProps {
  open: boolean
  onClosed: () => void
  onClose: () => void
  onCompleted: (result: PendingOperationExecutionResult) => void
  onVerify: (
    id: string,
    challengeId: string,
    code: string,
    confirmationToken: string,
  ) => Promise<PendingOperationExecutionResult>
  pendingOperationId: string
  prepared: PreparedPendingOperationStepUp
}

export interface PendingOperationEditSheetProps {
  item: PendingOperationItem
  draft: Readonly<Record<string, string>>
  labels: PendingOperationCardLabels
  busy: boolean
  stale: boolean
  error: string | undefined
  items: readonly PendingOperationItem[]
  onSelectItem: (itemId: string) => void
  onChange: (field: string, value: string) => void
  onClose: () => void
  onSave: () => Promise<boolean>
  fieldRemovals?: readonly { field: string; label: string; disabled: boolean; onRemove: () => void }[]
}

interface PendingOperationFrameBase<Node> {
  title: string
  wrapTitle?: boolean
  focusTitleOnMount?: boolean
  stackSettledRows: true
  body?: Node
  count?: number
  items: readonly {
    id: string
    groupHeading?: string
    label: string | Node
    detail?: string
    meta: string
    lines?: readonly OutcomeLine[]
    editedLabel?: string
    named?: boolean
    status: PendingOperationCardStatus
    irreversible: boolean
    proposed?: boolean
    wrapLabel?: boolean
    wrapMeta?: boolean
    depth?: number
    stays?: boolean
    editable?: boolean
    body?: Node
    control?: Node
    icon?: string
    habit?: boolean
    rename?: NonNullable<PreviewItemTitleProps['rename']>
  }[]
  proposedLabel?: string
  irreversibleLabel: string
  confirmNote: string
  actions: Node | undefined
}

export type PendingOperationFrame<Node> = PendingOperationFrameBase<Node> & (
  | { state: 'stale'; staleMessage: string; onRefresh?: () => void; refreshLabel?: string }
  | { state: 'acting' | 'partiallyFailed' | 'resting' | 'loading'; staleMessage?: never; onRefresh?: never }
)

export interface PendingOperationCardRenderers<Node> {
  offer?: (action: AiNextAction, disabled: boolean) => Node
  apiKeyReveal: (key: string) => Node
  blockFrame: (props: PendingOperationFrame<Node>) => Node
  button: (spec: PendingOperationButtonSpec) => Node
  confirmSheet: (props: PendingOperationConfirmSheetProps) => Node
  stepUp: (props: { message: string; actionLabel: string; onAction: () => void; busy: boolean }) => Node
  verification: (props: PendingOperationVerificationProps) => Node
  editSheet: (props: PendingOperationEditSheetProps) => Node
  parentChoice: (props: { itemId: string; focusRequest?: number; shouldFocus?: () => boolean; itemName: string; field: PendingOperationFieldOptions; labels: PendingOperationCardLabels; disabled: boolean; onSelect: (value: unknown, ownsFocus?: () => boolean) => void }) => Node
  placementChoice: (props: { itemId: string; itemName: string; placement: PendingOperationPlacement; labels: PendingOperationCardLabels; disabled: boolean; busy: boolean; onSelect: (value: HabitPlacement) => void }) => Node
  removeItem: (label: string, disabled: boolean, onClick: () => void) => Node
  notice: (message: string) => Node
  fragment: (...children: (Node | null | undefined)[]) => Node
  rejected: (message: string) => Node
}

export interface PendingOperationCardActions {
  recordedOutcome?: 'approved' | 'edited' | 'expired'
  busy: boolean
  parentChoiceFocus?: { request: number; shouldFocus: () => boolean }
  hasRequiredChoices?: boolean
  confirmOpen: boolean
  dismissed: boolean
  preparedStepUp: PreparedPendingOperationStepUp | undefined
  closingStepUp: PreparedPendingOperationStepUp | undefined
  status: PendingOperationCardStatus
  completedOperation?: AgentOperationResult
  completedNextAction?: AiNextAction | null
  canRetry?: boolean
  focusTitleOnMount?: boolean
  openableCapability?: boolean
  onOpenTarget?: (entityId: string, actionType: string) => void
  completeStepUp: (result: PendingOperationExecutionResult) => void
  closeStepUp: () => void
  clearClosingStepUp: () => void
  dismiss: () => void
  execute: () => Promise<void>
  setConfirmOpen: (open: boolean) => void
  startStepUp: () => Promise<void>
  revision?: {
    operation: PendingAgentOperation
    canRevise: boolean
    items: readonly PendingOperationItem[]
    editingItem: PendingOperationItem | undefined
    draft: Readonly<Record<string, string>>
    editedItemIds: readonly string[]
    busy: boolean
    stale: boolean
    canRefresh: boolean
    refresh: () => Promise<void>
    rejected: boolean
    error: string | undefined
    errorSource?: 'revision' | 'refresh'
    setDraftField: (field: string, value: string) => void
    closeEdit: () => void
    startEdit: (itemId: string) => void
    saveEdit: () => Promise<boolean>
    hasRequiredChoices?: boolean
    chooseParent?: (itemId: string, value: unknown, ownsFocus?: () => boolean) => Promise<boolean>
    switchPlacement?: (itemId: string, value: HabitPlacement) => Promise<boolean>
    hasTitleDrafts?: boolean
    setTitleDraft?: (itemId: string, title: string | undefined) => void
    renameItem?: (itemId: string, title: string) => Promise<boolean>
    rejectSubHabit?: (itemId: string, index: number) => Promise<boolean>
    rejectItem: (itemId: string) => Promise<boolean>
    removeField?: (itemId: string, field: PendingOperationChange) => Promise<boolean>
    rejectAll: () => Promise<boolean>
  }
}

type CardRevision = NonNullable<PendingOperationCardActions['revision']>
type PreviewItem = Pick<PendingOperationItem, 'itemId' | 'entityId' | 'entityName' | 'entityDetail' | 'entityEmoji' | 'habitType' | 'fields' | 'removesData' | 'fieldOptions' | 'placement' | 'subItems'>

const NAVIGABLE_OPERATION_ACTIONS: Readonly<Record<string, string | null>> = {
  create_habit: 'CreateHabit', update_habit: 'UpdateHabit', create_sub_habit: 'CreateSubHabit',
  duplicate_habit: 'DuplicateHabit', move_habit: 'MoveHabit', move_habit_parent: 'MoveHabit',
  log_habit: 'LogHabit', skip_habit: 'SkipHabit', update_checklist: 'UpdateHabit',
  link_goals_to_habit: 'UpdateHabit', reorder_habits: 'ReorderHabits',
  bulk_update_habit_emojis: 'UpdateHabit', bulk_update_habits: 'UpdateHabit',
  bulk_reschedule_habits: 'UpdateHabit', bulk_log_habits: 'BulkLogHabits',
  bulk_skip_habits: 'BulkSkipHabits', bulk_create_habits: 'CreateHabit',
  create_goal: 'CreateGoal', update_goal: 'UpdateGoal', update_goal_status: 'UpdateGoalStatus',
  update_goal_progress: 'UpdateGoalProgress', link_habits_to_goal: 'LinkHabitsToGoal',
  reorder_goals: 'ReorderGoals',
  suggest_breakdown: null, delete_habit: null, bulk_delete_habits: null, delete_goal: null,
  assign_tags: null, create_tag: null, update_tag: null, delete_tag: null,
  update_profile_preferences: null, set_ai_memory: null, set_ai_summary: null,
  update_notifications: null, delete_notifications: null, manage_calendar_sync: null,
  create_checklist_template: null, delete_checklist_template: null,
  delete_user_facts: null, manage_subscription: null, manage_api_keys: null,
  send_support_request: null, manage_account: null,
  CreateHabit: 'CreateHabit', UpdateHabit: 'UpdateHabit', CreateGoal: 'CreateGoal', UpdateGoal: 'UpdateGoal',
}

function completedTargetControl<Node>(
  targetId: string | null | undefined,
  entityName: string,
  card: PendingOperationCardActions,
  labels: PendingOperationCardLabels,
  render: PendingOperationCardRenderers<Node>,
  status = card.status,
): Node | undefined {
  const operation = card.completedOperation
  if (status !== 'done' || !card.openableCapability || !operation || !targetId) return undefined
  const actionType = NAVIGABLE_OPERATION_ACTIONS[operation.sourceName]
  if (!actionType) return undefined
  const navigation = getActionChipNavigation({ type: actionType, status: 'Success', entityId: targetId }, Boolean(card.onOpenTarget))
  return navigation.navigable
    ? render.button({ label: labels.open, accessibleName: labels.openNamed(entityName), variant: 'ghost', onClick: () => card.onOpenTarget?.(navigation.entityId, navigation.actionType) })
    : undefined
}

function itemControl<Node>(
  item: PreviewItem,
  itemCount: number,
  revision: CardRevision,
  card: PendingOperationCardActions,
  labels: PendingOperationCardLabels,
  render: PendingOperationCardRenderers<Node>,
  status: PendingOperationCardStatus,
  completedTargetId?: string | null,
): Node | undefined {
  const targetId = completedTargetId ?? (itemCount === 1
    ? card.completedOperation?.targetId ?? item.entityId
    : item.entityId)
  const open = completedTargetControl(targetId, item.entityName, card, labels, render, status)
  if (open || card.status != null || revision.stale) return open
  return render.removeItem(`${labels.remove} ${item.entityName}`, card.busy || revision.busy, () => void revision.rejectItem(item.itemId))
}

function pendingActions<Node>(
  action: 'none' | 'stepUp' | 'buttons',
  destructive: boolean,
  count: number,
  card: PendingOperationCardActions,
  revision: CardRevision | undefined,
  labels: PendingOperationCardLabels,
  render: PendingOperationCardRenderers<Node>,
): Node | undefined {
  if (action === 'stepUp') return render.stepUp({
    message: labels.stepUpMessage,
    actionLabel: labels.stepUpAction,
    onAction: () => void card.startStepUp(),
    busy: card.busy || revision?.busy === true || revision?.hasTitleDrafts === true || card.hasRequiredChoices === true,
  })
  if (action !== 'buttons') return undefined
  if (card.status === 'failed') return render.fragment(render.button({
    label: labels.retry,
    icon: 'refresh',
    disabled: card.busy || revision?.busy === true || card.hasRequiredChoices === true,
    variant: 'primary',
    onClick: () => (destructive ? card.setConfirmOpen(true) : void card.execute()),
  }))
  const approve = render.button({
    label: labels.approve(count),
    accessibleName: labels.approveName?.(count),
    focusRequest: card.hasRequiredChoices ? undefined : card.parentChoiceFocus?.request,
    shouldFocus: card.parentChoiceFocus?.shouldFocus,
    hint: card.hasRequiredChoices ? labels.parentChoiceRequired : undefined,
    variant: 'primary',
    disabled: card.busy || revision?.busy === true || revision?.hasTitleDrafts === true || card.hasRequiredChoices === true || (revision?.canRevise === true && revision.items.length === 0),
    onClick: () => (destructive ? card.setConfirmOpen(true) : void card.execute()),
  })
  const reject = render.button({
    label: labels.reject,
    disabled: card.busy || revision?.busy === true,
    variant: 'ghost',
    onClick: revision?.canRevise ? () => void revision.rejectAll() : card.dismiss,
  })
  if (!revision?.canRevise) return render.fragment(approve, reject)
  const firstEditableItem = revision.items.find((item) => item.fields.some(isPendingOperationEditableField))
  if (!firstEditableItem) return render.fragment(approve, reject)
  return render.fragment(
    approve,
    reject,
    render.button({
      label: labels.edit,
      icon: 'edit',
      disabled: card.busy || revision.busy,
      variant: 'ghost',
      onClick: () => revision.startEdit(firstEditableItem.itemId),
    }),
  )
}

function parentChoiceBody<Node>(
  item: PreviewItem,
  field: PendingOperationFieldOptions | undefined,
  firstParentChoiceId: string | undefined,
  card: PendingOperationCardActions,
  labels: PendingOperationCardLabels,
  render: PendingOperationCardRenderers<Node>,
): Node | undefined {
  if (!field || card.status != null) return undefined
  const revision = card.revision
  return render.parentChoice({
    itemId: item.itemId, itemName: item.entityName, field, labels,
    focusRequest: item.itemId === firstParentChoiceId ? card.parentChoiceFocus?.request : undefined,
    shouldFocus: card.parentChoiceFocus?.shouldFocus,
    disabled: card.busy || revision?.busy === true || revision?.stale === true || !revision?.canRevise,
    onSelect: (value, ownsFocus) => { void revision?.chooseParent?.(item.itemId, value, ownsFocus) },
  })
}

function settledApiKeyBody<Node>(
  card: PendingOperationCardActions,
  render: PendingOperationCardRenderers<Node>,
  status = card.status,
  index = 0,
): Node | undefined {
  const key = index === 0 && status === 'done' ? getCreatedApiKeySecret(card.completedOperation) : undefined
  return key ? render.apiKeyReveal(key) : undefined
}

function previewItemBody<Node>(
  item: PreviewItem, parentChoice: PendingOperationFieldOptions | undefined, firstParentChoiceId: string | undefined,
  card: PendingOperationCardActions, labels: PendingOperationCardLabels, render: PendingOperationCardRenderers<Node>,
  status: PendingOperationCardStatus, index: number,
): Node | undefined {
  const revealed = settledApiKeyBody(card, render, status, index)
  if (revealed) return revealed
  const parent = parentChoiceBody(item, parentChoice, firstParentChoiceId, card, labels, render)
  if (!item.placement || card.status != null) return parent
  const revision = card.revision
  return render.fragment(parent, render.placementChoice({
    itemId: item.itemId, itemName: item.entityName, placement: item.placement, labels,
    busy: card.busy || revision?.busy === true,
    disabled: card.busy || !revision?.canRevise || revision.busy || revision.stale
      || revision.hasTitleDrafts === true || Boolean(revision.editingItem),
    onSelect: (value) => { void revision?.switchPlacement?.(item.itemId, value) },
  }))
}

function itemsInsideOthers(items: readonly PreviewItem[]): Map<string, number> {
  const inside = new Set(items.flatMap((item) => pendingOperationSubItemIds(item.subItems).filter((id) => id !== item.entityId)))
  const single = (id: string) => items.filter((item) => item.entityId === id).length === 1
  return new Map(items.flatMap((item, index) => item.entityId && inside.has(item.entityId) && single(item.entityId) ? [[item.entityId, index] as const] : []))
}

function previewRows<Node>(
  pendingOperation: PendingAgentOperation,
  card: PendingOperationCardActions,
  labels: PendingOperationCardLabels,
  render: PendingOperationCardRenderers<Node>,
): PendingOperationFrame<Node>['items'] | null {
  type Row = PendingOperationFrame<Node>['items'][number]
  const revision = card.revision
  const items: readonly PreviewItem[] = pendingOperation.items?.length ? pendingOperation.items : groupedChanges(pendingOperation.changes ?? [])
  if (!items.length) return null
  const firstParentChoiceId = items.find((item) => item.fieldOptions?.some((field) => field.field === 'parent_habit_id'))?.itemId
  const results = getPendingOperationItemResults(card.completedOperation)
  const resultsByIndex = new Map(results?.map((result) => [result.index, result]))
  const inside = itemsInsideOthers(items)
  const opened = new Set([...inside].filter(([, index]) => items[index]!.subItems?.length).map(([id]) => id))
  const placed = new Set(inside.values())
  const shown = new Set<number>()
  const itemRow = (index: number, depth: number): Row => {
    shown.add(index)
    const item = items[index]!
    const result = resultsByIndex.get(index)
    const status: PendingOperationCardStatus = result ? result.status === 'Success' ? 'done' : 'failed'
      : results || card.status === 'failed' ? undefined : card.status
    const edited = revision?.editedItemIds.includes(item.itemId) === true
    const parentChoice = item.fieldOptions?.find((field) => field.field === 'parent_habit_id')
    const outcome = rowOutcome(itemOutcome(item, pendingOperation, labels, Boolean(parentChoice), card.status != null, depth > 0), edited, labels)
    return {
      id: item.itemId,
      depth: depth || undefined,
      label: item.fields.find((field) => ['title', 'name'].includes(field.field))?.newValue || item.entityName || labels.name,
      detail: item.entityDetail || undefined,
      icon: item.fields.find((field) => field.field === 'emoji')?.newValue || item.entityEmoji || undefined,
      habit: pendingOperation.capabilityId.startsWith('habits.') || Boolean(item.habitType),
      rename: revision?.canRevise && revision.renameItem && card.status == null && !revision.stale
        && item.fields.some((field) => field.field === 'title' && isPendingOperationEditableField(field))
        ? { label: labels.fieldLabels.title!, disabled: card.busy || revision.busy,
            onSave: (title: string) => revision.renameItem!(item.itemId, title),
            onDraftChange: (title: string | undefined) => revision.setTitleDraft?.(item.itemId, title) } : undefined,
      body: previewItemBody(item, parentChoice, firstParentChoiceId, card, labels, render, status, index),
      ...outcome,
      status: depth && status === 'done' ? undefined : status,
      irreversible: item.removesData === true && card.status == null,
      proposed: card.status == null && !edited,
      wrapLabel: true,
      wrapMeta: true,
      editable: false,
      control: revision?.canRevise
        ? itemControl(item, items.length, revision, card, labels, render, status, result?.habitId)
        : completedTargetControl(result?.habitId ?? (items.length === 1 ? card.completedOperation?.targetId ?? item.entityId : item.entityId), item.entityName, card, labels, render, status),
    }
  }
  const childRow = (parent: PreviewItem, parentRow: Row, child: PendingOperationSubRow, depth: number): Row => ({
    id: `${parent.itemId}-child-${child.path}`, label: child.title, icon: child.icon, habit: true, depth, stays: child.stays || undefined,
    meta: child.stays ? child.opensStays ? labels.staysInside : '' : labels.summarize(child.fields, 'createHabit'),
    status: child.stays || parentRow.status === 'done' ? undefined : parentRow.status, irreversible: false, proposed: parentRow.proposed, wrapLabel: true, wrapMeta: true, editable: false,
    control: child.rejectIndex !== undefined && revision?.canRevise && revision.rejectSubHabit && card.status == null && !revision.stale
      && parent.fields.some((field) => field.field === 'sub_habits' && field.isEditable === true)
      ? render.removeItem(`${labels.remove} ${child.title}`, card.busy || revision.busy,
        () => { void revision.rejectSubHabit!(parent.itemId, child.rejectIndex!) }) : undefined,
  })
  const itemRows = (index: number, depth: number, meta = '', control?: Node): Row[] => {
    const item = items[index]!
    const own = itemRow(index, depth)
    const row = { ...own, meta: [meta, own.meta].filter(Boolean).join(' · '), control: control ?? own.control }
    const children = item.placement?.selected === 'checklist_item' ? [] : pendingOperationSubRows(item, opened)
    return [row, ...children.flatMap((child) => {
      const change = child.entityId === undefined ? undefined : inside.get(child.entityId)
      const line = childRow(item, row, child, depth + child.depth)
      return change === undefined || shown.has(change) ? [line] : itemRows(change, depth + child.depth, line.meta, line.control)
    })]
  }
  const top = items.map((item, index) => ({ index, habitType: item.habitType })).filter(({ index }) => !placed.has(index))
  const rows: Row[] = groupPendingOperationItems(top).flatMap((group) => group.items.flatMap(({ index }, groupIndex) => {
    const [first, ...rest] = itemRows(index, 0)
    return [{ ...first!, groupHeading: groupIndex === 0 && group.habitType ? labels.itemGroup(group.habitType) : undefined }, ...rest]
  }))
  rows.push(...[...placed].filter((index) => !shown.has(index)).flatMap((index) => itemRows(index, 0)))
  const remaining = Math.max(0, (pendingOperation.changeTargetCount ?? items.length) - items.length)
  if (remaining > 0) rows.push({
    id: 'remaining', label: labels.more(remaining), meta: '', status: undefined,
    irreversible: false, proposed: false, wrapLabel: true, wrapMeta: true, editable: false, control: undefined,
  })
  if (card.status == null) rows.push(...(pendingOperation.staysAlone ?? []).map((task, index): Row => ({
    id: `alone-${task.entityId ?? index}`, label: task.name, icon: task.emoji || undefined, habit: true, stays: true, meta: index === 0 ? labels.staysAlone : '',
    status: undefined, irreversible: false, proposed: false, wrapLabel: true, wrapMeta: true, editable: false, control: undefined,
  })))
  if (rows.length === 1) rows[0] = { ...rows[0]!, named: showsNameElsewhere(rows[0]!, labels.name) }
  return rows
}

function rowOutcome(lines: OutcomeLine[], edited: boolean, labels: PendingOperationCardLabels) {
  const summary = labels.outcomeText(lines)
  return edited ? { lines, editedLabel: labels.edited, meta: [labels.edited, summary].filter(Boolean).join(' · ') } : { lines, meta: summary }
}

function bandTitle<Node>(rows: PendingOperationFrame<Node>['items'] | null, waits: boolean, labels: PendingOperationCardLabels): string {
  if (!rows) return labels.pendingTitle
  const only = rows[0]
  return waits && only?.named && only.label === labels.name && only.icon ? `${only.icon} ${labels.name}` : labels.name
}

function showsNameElsewhere<Node>(row: PendingOperationFrame<Node>['items'][number], title: string): boolean {
  if (row.detail || row.groupHeading) return false
  if (row.lines?.some((line) => line.renames)) return true
  return !row.rename && row.label === title && row.lines?.some((line) => line.before) === true
}

const HABIT_ONLY_PREVIEW_FIELDS = new Set([
  'frequency_unit', 'frequency_quantity', 'is_bad_habit', 'is_general', 'is_flexible', 'parent_habit_id', 'checklist_items', 'sub_habits',
  'days', 'due_date', 'due_time', 'due_end_time', 'end_date', 'reminder_enabled', 'reminder_times', 'scheduled_reminders', 'slip_alert_enabled',
])

function itemOutcome(item: PreviewItem, operation: PendingAgentOperation, labels: PendingOperationCardLabels, parentChoice: boolean, settled: boolean, inside: boolean): OutcomeLine[] {
  const placement = item.placement
  const creating = operation.actionKey === 'applyAccountChanges' && operation.capabilityId === 'chat.changes'
    && item.fields.some((field) => HABIT_ONLY_PREVIEW_FIELDS.has(field.field))
    && !item.fields.some(marksExistingHabit)
  const filled = Boolean(item.subItems?.length) && item.fields.some(marksExistingHabit)
  const lines = labels.outcome(item.fields.filter((field) => (!(parentChoice || placement || inside) || field.field !== 'parent_habit_id')
    && (!filled || field.field !== 'sub_habits')), creating ? 'createHabit' : undefined)
  const comesIn = filled ? item.subItems!.filter((child) => child.state !== 'stays').length : 0
  if (!placement && comesIn) return [{ after: [labels.comesIn(comesIn), ...lines.map((line) => line.after)].filter(Boolean).join(' · ') }]
  if (!placement) return lines.length || settled || inside ? lines : [{ after: isNewIcon(item) ? labels.newIcon : labels.pending }]
  const selected = labels.placementOption(placement.selected, placement.destinationName)
  if (placement.selected === 'checklist_item' || !lines.length) return [{ after: selected }]
  return lines.some((line) => line.before) ? [{ after: selected }, ...lines] : [{ after: [selected, ...lines.map((line) => line.after)].join(' · ') }]
}

function isNewIcon(item: PreviewItem): boolean {
  const [change, ...others] = item.fields.filter((field) => field.oldValue !== field.newValue)
  return change?.field === 'emoji' && Boolean(change.newValue) && others.length === 0
}

function suggestedFieldRemovals(item: PreviewItem, card: PendingOperationCardActions, labels: PendingOperationCardLabels): PendingOperationEditSheetProps['fieldRemovals'] {
  const revision = card.revision
  if (card.status != null || !revision?.canRevise || !revision.removeField) return []
  const groups = new Map<string, PendingOperationChange>()
  for (const field of item.fields) {
    if (field.provenance !== 'suggested' || !field.removal || !isPendingOperationEditableField(field)) continue
    const key = JSON.stringify([...(field.removal.fields?.length ? field.removal.fields : [field.removal.field])].sort((first, second) => first.localeCompare(second)))
    const existing = groups.get(key)
    if (!existing || existing.field.split('/').at(-1) === 'reminder_enabled') groups.set(key, field)
  }
  return [...groups.values()].flatMap(field => {
    const name = labels.fieldLabels[field.field.split('/').at(-1)!]
    return name ? [{ field: field.field, label: `${labels.remove} ${name}`,
      disabled: card.busy || revision.busy || revision.stale,
      onRemove: () => { void revision.removeField!(item.itemId, field) } }] : []
  })
}

function groupedChanges(changes: readonly PendingOperationChange[]): PreviewItem[] {
  const groups = new Map<string, PreviewItem>()
  for (const change of changes) {
    const item = groups.get(change.entityId)
    if (item) {
      item.fields.push(change)
      item.entityEmoji ||= change.entityEmoji
    }
    else groups.set(change.entityId, {
      itemId: change.entityId, entityId: change.entityId, entityName: change.entityName, entityEmoji: change.entityEmoji,
      fields: [change],
    })
  }
  return [...groups.values()]
}

function previewBody<Node>(
  card: PendingOperationCardActions,
  labels: PendingOperationCardLabels,
  render: PendingOperationCardRenderers<Node>,
): Node | undefined {
  if (card.status == null && card.hasRequiredChoices) return render.notice(labels.parentChoiceRequired)
  if (card.status !== 'failed') return undefined
  if (card.completedOperation?.status === 'Denied') return render.notice(labels.denied(card.completedOperation))
  if (card.completedOperation?.status === 'UnsupportedByPolicy') return render.notice(labels.unsupported)
  if (card.canRetry) return render.notice(labels.failed)
  if (getPendingOperationItemResults(card.completedOperation)?.length) return render.notice(labels.batchFailed)
  const partial = getPendingOperationPartialMutation(card.completedOperation)
  return render.notice(partial ? labels.partialApplied(partial.applied_count + (partial.unchanged_count ?? 0), partial.total_matched) : labels.unavailableRecovery)
}

function targetCount(operation: PendingAgentOperation): number {
  return operation.changeTargetCount ?? operation.items?.length
    ?? Math.max(1, new Set(operation.changes?.map((change) => change.entityId)).size)
}

function frameBody<Node>(operation: PendingAgentOperation, card: PendingOperationCardActions, labels: PendingOperationCardLabels, render: PendingOperationCardRenderers<Node>): Node | undefined {
  if (card.revision?.stale) return undefined
  const offer = card.status === 'done' ? card.completedNextAction : card.status == null ? operation.nextAction : undefined
  return render.fragment(previewBody(card, labels, render), offer
    ? render.offer?.(offer, card.busy || card.revision?.busy === true) : undefined)
}

function previewFrame<Node>(
  pendingOperation: PendingAgentOperation,
  card: PendingOperationCardActions,
  labels: PendingOperationCardLabels,
  render: PendingOperationCardRenderers<Node>,
  presentation: ReturnType<typeof getPendingOperationCardPresentation>,
): Node {
  const revision = card.revision
  const actions = pendingActions(presentation.action, presentation.destructive, targetCount(pendingOperation), card, revision, labels, render)
  const previewItems = previewRows(pendingOperation, card, labels, render)
  const frameBase: PendingOperationFrameBase<Node> = {
    title: bandTitle(previewItems, card.status == null, labels),
    wrapTitle: true,
    focusTitleOnMount: card.focusTitleOnMount,
    stackSettledRows: true,
    body: frameBody(pendingOperation, card, labels, render),
    count: pendingOperation.changeTargetCount ?? undefined,
    items: previewItems ?? [{
      id: pendingOperation.id, label: labels.name, meta: card.status == null ? labels.pending : '',
      body: settledApiKeyBody(card, render),
      status: card.status === 'failed' ? undefined : card.status, irreversible: false,
    }],
    proposedLabel: labels.proposed,
    irreversibleLabel: labels.irreversible,
    confirmNote: labels.confirmNote,
    actions: revision?.stale ? undefined : actions,
  }
  if (revision?.stale && !revision.busy) return render.blockFrame({
    ...frameBase, state: 'stale',
    staleMessage: revision.errorSource === 'refresh' ? labels.refreshFailed : revision.canRefresh ? labels.stale : labels.staleUnavailable,
    refreshLabel: labels.refresh,
    onRefresh: revision.canRefresh ? () => void revision.refresh() : undefined,
  })
  return render.blockFrame({ ...frameBase, state: revision?.stale ? 'loading' : presentation.frameState })
}

export function renderPendingOperationCard<Node>({
  card,
  labels,
  onVerifyStepUp,
  pendingOperation,
  render,
}: {
  card: PendingOperationCardActions
  labels: PendingOperationCardLabels
  onVerifyStepUp: PendingOperationVerificationProps['onVerify']
  pendingOperation: PendingAgentOperation
  render: PendingOperationCardRenderers<Node>
}): Node | null {
  const revision = card.revision
  if (card.recordedOutcome && labels.recordedOutcome) {
    return render.notice(labels.recordedOutcome[card.recordedOutcome])
  }
  if (card.dismissed || revision?.rejected) return render.fragment(render.rejected(labels.rejected(targetCount(pendingOperation))))

  if (card.status == null && (pendingOperation.changeTargetCount === 0 || (pendingOperation.changeTargetCount == null
    && pendingOperation.items?.length === 0 && !pendingOperation.changes?.length))) return render.notice(labels.empty)

  const deletionCount = pendingOperation.items?.filter((item) => item.removesData === true).length ?? 0
  const presentation = getPendingOperationCardPresentation(
    deletionCount > 0, pendingOperation.confirmationRequirement,
    card.busy || revision?.busy === true, card.status, card.canRetry,
  )
  const openableCapability = pendingOperation.capabilityId === 'habits.write'
    || pendingOperation.capabilityId === 'habits.bulk.write'
    || pendingOperation.capabilityId === 'goals.write'
  const blockFrame = previewFrame(pendingOperation, { ...card, openableCapability, hasRequiredChoices: pendingOperation.items?.some((item) => item.fieldOptions?.some((field) => field.required)) }, labels, render, presentation)
  const confirmSheet = render.confirmSheet({
    open: card.confirmOpen && presentation.destructive,
    title: labels.confirmTitle(deletionCount),
    message: labels.confirmBody(deletionCount),
    confirmLabel: labels.confirm,
    destructive: presentation.destructive,
    onCancel: () => card.setConfirmOpen(false),
    onConfirm: () => {
      card.setConfirmOpen(false)
      void card.execute()
    },
  })
  const verificationPreparation = card.preparedStepUp ?? card.closingStepUp
  const verification = verificationPreparation
    ? render.verification({
        pendingOperationId: pendingOperation.id,
        prepared: verificationPreparation,
        open: card.preparedStepUp !== undefined,
        onClosed: card.clearClosingStepUp,
        onClose: card.closeStepUp,
        onCompleted: card.completeStepUp,
        onVerify: onVerifyStepUp,
      })
    : null

  const editSheet = revision?.editingItem
    ? render.editSheet({
        item: revision.editingItem,
        draft: revision.draft,
        labels,
        busy: revision.busy,
        stale: revision.stale,
        error: revision.error,
        items: revision.items,
        onSelectItem: revision.startEdit,
        onChange: revision.setDraftField,
        onClose: revision.closeEdit,
        onSave: revision.saveEdit,
        fieldRemovals: suggestedFieldRemovals(revision.editingItem, card, labels),
      })
    : null
  return render.fragment(render.rejected(''), blockFrame, confirmSheet, verification, editSheet,
    revision?.error && !revision.editingItem && !revision.stale ? render.notice(labels.invalid) : null)
}
