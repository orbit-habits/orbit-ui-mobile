import type { AgentOperationResult, HabitPlacement, PendingAgentOperation, PendingOperationChange, PendingOperationPlacement } from '../types/ai'
import { HABIT_CREATE_ACTION_KEYS, marksExistingHabit, outcomeText, PENDING_OPERATION_WEEKDAYS, pendingOperationOutcome, PREVIEW_ACTION_KEYS, type OutcomeLine } from './pending-operation-item-summary'
import { getAgentCapabilityActionLabelKey, getAgentCapabilityLabelKey, getAgentOperationCopyKeys } from '../utils/agent-pending-operation'
import type { PendingOperationItemGroupType } from './pending-operation-item-groups'

export { PENDING_OPERATION_WEEKDAYS } from './pending-operation-item-summary'
export const PENDING_OPERATION_ITEM_SEARCH_THRESHOLD = 8

export interface PendingOperationCardLabels {
  itemGroup: (habitType: PendingOperationItemGroupType) => string
  placementGroup: (name: string) => string
  placementOption: (value: HabitPlacement, destination: string) => string
  placementRecommended: string
  placementRecommendation: (placement: PendingOperationPlacement) => string
  placementChecklistNote: string
  formatTime: (value: string) => string
  approve: (count: number) => string
  approveName?: (count: number) => string
  parentChoiceRequired: string
  noParent: string
  acting: string
  empty: string
  cancel: string
  edit: string
  recordedOutcome?: { approved: string; edited: string; expired: string }
  edited: string
  editTitle: string
  reject: string
  remove: string
  rejected: (count: number) => string
  staysInside: string
  staysAlone: string
  comesIn: (count: number) => string
  newIcon: string
  outcome: (fields: readonly PendingOperationChange[], actionKey?: string) => OutcomeLine[]
  outcomeText: (lines: readonly OutcomeLine[]) => string
  summarize: (fields: readonly PendingOperationChange[], actionKey?: string) => string
  save: string
  search: string
  invalid: string
  stale: string
  refresh: string
  refreshFailed: string
  staleUnavailable: string
  fieldLabels: Readonly<Record<string, string>>
  dayLabels: Readonly<Record<string, string>>
  yes: string
  no: string
  addListRow: string
  checklistLimit: string
  scheduledLimit: string
  checked: string
  confirm: string
  reminderWhen: string
  reminderSameDay: string
  reminderDayBefore: string
  reminderTime: string
  confirmBody: (count: number) => string
  confirmNote: string
  confirmTitle: (count: number) => string
  irreversible: string
  name: string
  pending: string
  pendingTitle: string
  proposed: string
  open: string
  openNamed: (name: string) => string
  failed: string
  retry: string
  batchFailed: string
  unavailableRecovery: string
  partialApplied: (applied: number, total: number) => string
  denied: (operation: AgentOperationResult) => string
  unsupported: string
  more: (count: number) => string
  stepUpAction: string
  stepUpMessage: string
}

const COUNTED_ACTIONS = ['createHabits', 'logHabits', 'skipHabits', 'updateHabits', 'rescheduleHabits', 'deleteHabits', 'restoreHabits', 'updateHabitEmojis']
const ACTIONS_THAT_NAME_THE_CARD = ['logHabits', 'skipHabits', 'rescheduleHabits', 'updateHabitEmojis']
const COMPACT_ACTIONS = ['openBillingPortal', 'setCalendarSync', 'dismissCalendarImport', 'dismissCalendarSuggestion', 'manageCalendarSync', 'linkGoalsToHabit', 'markAllNotificationsRead', 'unsubscribePush', 'setProactiveAi']

function hasReusedSubHabit(proposal: unknown): boolean {
  if (Array.isArray(proposal)) return proposal.some(hasReusedSubHabit)
  return typeof proposal === 'object' && proposal !== null
    && ('habit_id' in proposal || ('sub_habits' in proposal && hasReusedSubHabit(proposal.sub_habits)))
}

function getToggleOutcome(actionKey: string | null | undefined, fields: readonly PendingOperationChange[]): 'turnOn' | 'turnOff' | null {
  if (!actionKey || !PREVIEW_ACTION_KEYS.includes(actionKey)
    || !['setProactiveAi', 'setAiSummary', 'setAiMemory'].includes(actionKey)) return null
  const enabled = fields.find((field) => field.field === 'enabled')
  if (typeof enabled?.proposedValue === 'boolean') return enabled.proposedValue ? 'turnOn' : 'turnOff'
  const value = enabled?.newValue?.toLowerCase()
  return value === 'true' ? 'turnOn' : value === 'false' ? 'turnOff' : null
}

function getApprovalLabel(actionKey: string | null | undefined, toggleOutcome: 'turnOn' | 'turnOff' | null,
  translate: (key: string) => string): string {
  if (toggleOutcome) return translate(`chat.operation.toggleApprove.${toggleOutcome}`)
  return actionKey && PREVIEW_ACTION_KEYS.includes(actionKey)
    ? translate(`chat.operation.${COMPACT_ACTIONS.includes(actionKey) ? 'approveAction' : 'source'}.${actionKey}`)
    : translate('chat.operation.approve')
}

const DELETION_SUBJECTS: Readonly<Record<string, string>> = {
  'habits.write': 'habits', 'habits.delete': 'habits', 'habits.bulk.write': 'habits', 'habits.bulk.delete': 'habits',
  'goals.write': 'goals', 'goals.delete': 'goals', 'tags.write': 'tags', 'tags.delete': 'tags',
  'notifications.write': 'alerts', 'notifications.delete': 'alerts', 'user-facts.delete': 'memories',
  'checklist-templates.write': 'templates',
}

function changesKnownValue(operation: PendingAgentOperation): boolean {
  if (!['updateHabit', 'updateHabits'].includes(operation.actionKey ?? '') || operation.items?.length !== 1) return false
  return operation.items[0]!.fields.some((field) => Boolean(field.oldValue))
}

function changesName(operation: PendingAgentOperation): boolean {
  return operation.items![0]!.fields.some((field) => field.field === 'title' && Boolean(field.oldValue) && Boolean(field.newValue) && field.oldValue !== field.newValue)
}

function pendingOperationTitle(
  operation: PendingAgentOperation,
  createsHabits: boolean,
  groupsExistingHabits: boolean,
  translate: (key: string, values?: Record<string, string | number>) => string,
): string {
  const count = operation.changeTargetCount ?? operation.items?.length ?? 1
  const item = operation.items?.[0]
  if (createsHabits && !groupsExistingHabits && count === 1 && (item?.habitType === 'Task'
    || (item?.fields ?? operation.changes ?? []).some(field => field.field === 'frequency_unit' && field.newValue === 'OneTime'))) {
    return translate('habits.form.newTask')
  }
  if (createsHabits) return translate(groupsExistingHabits ? 'chat.operation.newHabitsWithExisting' : 'chat.operation.newHabits', { count })
  if (['updateHabit', 'updateHabits'].includes(operation.actionKey ?? '') && operation.items?.length === 1) {
    if (changesName(operation)) return translate('chat.operation.source.updateHabit')
    if (changesKnownValue(operation)) return operation.items[0]!.entityName
    return translate('chat.operation.editHabit', { name: operation.items[0]!.entityName })
  }
  if (operation.capabilityId === 'habits.bulk.write') {
    return translate(ACTIONS_THAT_NAME_THE_CARD.includes(operation.actionKey ?? '') ? `chat.operation.approveCount.${operation.actionKey}` : 'chat.operation.changeHabits', { count })
  }
  if (operation.capabilityId === 'chat.changes') return translate('chat.operation.changes', { count })
  return translate(getAgentCapabilityLabelKey(operation.capabilityId) ?? 'chat.operation.unknown')
}

function isHabitUpdate(actionKey: string | null | undefined): boolean {
  return ['updateHabit', 'updateHabits'].includes(actionKey ?? '')
}

export function buildPendingOperationCardLabels(
  pendingOperation: PendingAgentOperation,
  translate: (key: string, values?: Record<string, string | number>) => string,
  formatTime: (value: string) => string,
  locale = 'en',
  today?: string,
): PendingOperationCardLabels {
  const hasMixedDeletion = pendingOperation.items?.some((item) => item.removesData === true)
    && pendingOperation.items.some((item) => item.removesData !== true)
  const actionKey = pendingOperation.actionKey
  const createsHabits = HABIT_CREATE_ACTION_KEYS.includes(actionKey ?? '')
    && !hasMixedDeletion && !pendingOperation.items?.some((item) => item.removesData === true
      || item.fields.some(marksExistingHabit))
  const items = pendingOperation.items ?? []
  const groupsExistingHabits = createsHabits && items.length > 0 && items.length === (pendingOperation.changeTargetCount ?? items.length)
    && items.every((item) => item.fields.some((field) => field.field === 'sub_habits' && hasReusedSubHabit(field.proposedValue)))
  const toggleOutcome = getToggleOutcome(actionKey, pendingOperation.items?.length
    ? pendingOperation.items.flatMap((item) => item.fields) : pendingOperation.changes ?? [])
  const actionLabel = getApprovalLabel(actionKey, toggleOutcome, translate)
  const deletionSubject = DELETION_SUBJECTS[pendingOperation.capabilityId]
  const confirm = deletionSubject && pendingOperation.items?.some((item) => item.removesData === true)
    ? translate(`chat.operation.deleteAction.${deletionSubject}`)
    : toggleOutcome ? translate(`chat.operation.toggleSource.${actionKey}.${toggleOutcome}`)
    : translate(actionKey && PREVIEW_ACTION_KEYS.includes(actionKey)
      ? `chat.operation.source.${actionKey}`
      : getAgentCapabilityActionLabelKey(pendingOperation.capabilityId) ?? 'chat.pendingOp.action.applyChanges')
  const approve = (count: number) => createsHabits ? translate('chat.operation.create')
    : isHabitUpdate(actionKey) ? translate(changesKnownValue(pendingOperation) ? 'chat.operation.approve' : 'common.save')
    : hasMixedDeletion ? translate('chat.pendingOp.action.applyChanges')
    : actionKey && COUNTED_ACTIONS.includes(actionKey)
      ? translate(`chat.operation.approveCount.${actionKey}`, { count }) : actionLabel
  // A habit update shows the plain word Approve or Save, so its spoken name is that word too: https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html
  const approveName = (count: number) => isHabitUpdate(actionKey) ? approve(count)
    : hasMixedDeletion ? translate('chat.pendingOp.action.applyChanges')
    : actionKey && COUNTED_ACTIONS.includes(actionKey) ? translate(`chat.operation.approveCount.${actionKey}`, { count }) : actionLabel
  const outcome: PendingOperationCardLabels['outcome'] = (fields, summaryActionKey = actionKey ?? undefined) => {
    const toggle = getToggleOutcome(actionKey, fields)
    return toggle ? [{ after: translate(`chat.operation.toggleSource.${actionKey}.${toggle}`) }]
      : pendingOperationOutcome(fields, translate, formatTime, locale, summaryActionKey, today)
  }
  return {
    itemGroup: (habitType) => translate(`chat.preview.itemGroup.${habitType}`),
    placementGroup: (name) => translate('chat.placement.group', { name }),
    placementOption: (value, name) => translate(`chat.placement.option.${value}`, { name }),
    placementRecommended: translate('chat.placement.recommended'),
    placementRecommendation: (placement) => `${translate('chat.placement.recommendation', {
      placement: translate(`chat.placement.option.${placement.recommended}`, { name: placement.destinationName }),
    })} ${placement.reason[locale.startsWith('pt') ? 'pt-BR' : 'en']}`,
    placementChecklistNote: translate('chat.placement.checklistNote'),
    formatTime,
    approve,
    approveName,
    parentChoiceRequired: translate('chat.operation.parentChoiceRequired'),
    noParent: translate('habits.moveParent.toRoot'),
    acting: translate('blockFrame.status.acting'),
    empty: translate('chat.operation.empty'),
    cancel: translate('common.cancel'),
    edit: translate('chat.operation.edit'),
    edited: translate('chat.operation.edited'),
    recordedOutcome: { approved: translate('chat.conversation.approved'), edited: translate('chat.operation.edited'), expired: translate('chat.conversation.expired') },
    editTitle: translate('chat.operation.editTitle'),
    reject: translate('chat.operation.reject'),
    remove: translate('chat.operation.remove'),
    rejected: (count) => translate('chat.operation.rejected', { count }),
    staysInside: translate('chat.operation.staysInside'),
    staysAlone: translate('chat.operation.staysAlone'),
    comesIn: (count) => translate('chat.operation.comesIn', { count }),
    newIcon: translate('chat.operation.newIcon'),
    outcome,
    outcomeText: (lines) => outcomeText(lines, translate),
    summarize: (fields, summaryActionKey) => outcomeText(outcome(fields, summaryActionKey), translate),
    save: translate('common.save'),
    search: translate('common.search'),
    invalid: translate('chat.operation.invalid'),
    stale: translate('chat.operation.stale'),
    refresh: translate('chat.operation.refresh'),
    refreshFailed: translate('chat.operation.refreshFailed'),
    staleUnavailable: translate('chat.operation.staleUnavailable'),
    fieldLabels: { ...Object.fromEntries([
      'title', 'description', 'emoji', 'frequency_unit', 'frequency_quantity',
      'interval_weeks', 'days', 'month_days', 'due_date', 'end_date', 'due_time',
      'is_bad_habit', 'is_general', 'is_flexible', 'checklist_items',
      'sub_habits', 'date', 'enabled', 'is_completed', 'reminder_enabled',
      'repeat_reminder', 'interval_minutes', 'start_at_utc', 'items', 'text',
      'reminder_times', 'scheduled_reminders', 'delete', 'dismiss_import', 'run_sync', 'color', 'positions',
      'subject', 'message', 'scopes', 'expires_at_utc', 'code',
      'active_start', 'active_end', 'relative_reminders', 'due_end_time',
    ].map((field) => [field, translate(`chat.operation.field.${field}`)])),
      parent_habit_id: translate('habits.form.parentHabit'),
      minutes_before: translate('habits.form.reminderMinutes'),
      start_date: translate('habits.form.startDate'),
      slip_alert_enabled: translate('habits.form.slipAlert'),
      tag_ids: translate('habits.form.tags'), tag_names: translate('habits.form.tags'),
      goal_ids: translate('habits.form.goals'), habit_ids: translate('habits.sectionLabel'),
      target_value: translate('goals.form.targetValue'), unit: translate('goals.form.unit'),
      current_value: translate('goals.progress'), note: translate('goals.progressNote'),
      goal_type: translate('goals.form.type'), status: translate('goals.detail.statusLabel'),
      clear_parent: translate('chat.operation.leavesGroup'),
      timezone: translate('chat.account.row.timeZone'), language: translate('chat.account.row.language'),
      week_start_day: translate('chat.account.row.weekStartDay'), uses_24_hour_clock: translate('settings.clock.title'),
      theme_preference: translate('chat.account.row.themePreference'),
      email: translate('profile.support.email'), is_read_only: translate('orbitMcp.readOnlyKeyLabel'),
      interval: translate('chat.account.row.interval'),
      deadline: translate('goals.form.deadline'), name: translate('chat.account.row.name'),
      habit_id: translate('habits.form.typeHabit'), is_checked: translate('chat.operation.list.checked'),
      when: translate('chat.operation.list.when'), time: translate('chat.operation.list.time'),
    },
    dayLabels: Object.fromEntries(PENDING_OPERATION_WEEKDAYS.map((day) => [day, translate(`dates.daysLong.${day.toLowerCase()}`)])),
    yes: translate('common.yes'),
    no: translate('common.no'),
    addListRow: translate('chat.operation.list.add'),
    checklistLimit: translate('chat.operation.list.checklistLimit'),
    scheduledLimit: translate('chat.operation.list.scheduledLimit'),
    checked: translate('chat.operation.list.checked'),
    confirm,
    reminderWhen: translate('chat.operation.list.when'),
    reminderSameDay: translate('chat.operation.list.sameDay'),
    reminderDayBefore: translate('chat.operation.list.dayBefore'),
    reminderTime: translate('chat.operation.list.time'),
    confirmBody: (count) => translate(deletionSubject
      ? `chat.operation.deleteBody.${deletionSubject}` : 'chat.operation.confirmNote', { count }),
    confirmNote: translate('chat.operation.confirmNote'),
    confirmTitle: (count) => deletionSubject
      ? translate(`chat.operation.deleteTitle.${deletionSubject}`, { count })
      : translate('chat.operation.confirmActionTitle', { action: confirm }),
    irreversible: translate('chat.operation.irreversible'),
    name: pendingOperationTitle(pendingOperation, createsHabits, groupsExistingHabits, translate),
    pending: translate('chat.operation.pending'),
    pendingTitle: translate('chat.operation.pendingTitle'),
    proposed: translate('chat.preview.proposed'),
    open: translate('chat.action.open'),
    openNamed: (name) => translate('chat.action.openEntity', { name }),
    failed: translate('chat.operationFailed'),
    retry: translate('common.retry'),
    batchFailed: translate('chat.operation.batchFailed'),
    unavailableRecovery: translate('chat.operation.unavailableRecovery'),
    partialApplied: (applied, total) => translate('chat.operation.partialApplied', { applied, total }),
    denied: (operation) => translate(getAgentOperationCopyKeys(operation).statusKey),
    unsupported: translate('chat.operation.status.UnsupportedByPolicy'),
    more: (count) => translate('chat.preview.more', { count }),
    stepUpAction: translate('chat.operation.stepUpAction'),
    stepUpMessage: translate('chat.operation.stepUpMessage'),
  }
}

function bindsNumber(previous: string, word: string): boolean {
  return (/\p{L}$/u.test(previous) && /^\d/.test(word)) || (/\d$/.test(previous) && /^\p{L}/u.test(word))
}

export function formatPreviewMeta(meta: string): string {
  const words = meta.split(' ')
  let boundWords = 1
  return words.map((word, index) => {
    if (index === 0) return word
    const bind = boundWords < 3 && bindsNumber(words[index - 1]!, word)
    boundWords = bind ? boundWords + 1 : 1
    return `${bind ? '\u00a0' : ' '}${word}`
  }).join('')
}
