import type {
  PendingAgentOperation,
  PendingOperationItem,
  PendingOperationChangePreview,
  PendingOperationRevisionResult,
  RevisePendingOperationRequest,
} from '../types/ai'
import type { PendingOperationMessageState } from '../chat/pending-operation-message-state'
import { createUsePendingOperationPlacement, type PendingOperationPlacementEdit } from './pending-operation-placement-core'
import type { StateSetter } from './state-adapter'

export interface PendingOperationRevisionState {
  sourceId: string
  sourceFingerprint: string | null | undefined
  operation: PendingAgentOperation
  editingItemId: string | undefined
  drafts: Readonly<Record<string, Readonly<Record<string, string>>>>
  editedItemIds: readonly string[]
  originalItemIds: readonly string[]
  authorizationVersion: number
}

export function createPendingOperationRevisionState(operation: PendingAgentOperation): PendingOperationRevisionState {
  return {
    sourceId: operation.id, sourceFingerprint: operation.previewFingerprint,
    operation, editingItemId: undefined, drafts: {}, editedItemIds: [],
    originalItemIds: operation.items?.map(item => item.itemId) ?? [], authorizationVersion: 0,
  }
}

export function reconcilePendingOperationRevisionState(
  current: PendingOperationRevisionState,
  incoming: PendingAgentOperation,
): PendingOperationRevisionState {
  if (current.sourceId === incoming.id && current.sourceFingerprint === incoming.previewFingerprint) return current
  if (current.sourceId === incoming.id && current.operation.previewFingerprint === incoming.previewFingerprint) {
    return { ...current, sourceFingerprint: incoming.previewFingerprint, operation: incoming }
  }
  return createPendingOperationRevisionState(incoming)
}

export function selectPendingOperationRevisionItem(
  current: PendingOperationRevisionState,
  itemId: string,
): PendingOperationRevisionState {
  const item = current.operation.items?.find((entry) => entry.itemId === itemId)
  if (!item || !item.fields.some(isPendingOperationEditableField)) return current
  return {
    ...current,
    editingItemId: itemId,
    drafts: current.drafts[itemId] ? current.drafts : { ...current.drafts, [itemId]: pendingOperationDraft(item) },
  }
}

export function changePendingOperationRevisionDraft(
  current: PendingOperationRevisionState,
  field: string,
  value: string,
): PendingOperationRevisionState {
  const itemId = current.editingItemId
  if (!itemId) return current
  return { ...current, drafts: {
    ...current.drafts,
    [itemId]: { ...current.drafts[itemId], [field]: value },
  } }
}

function omitDraftPath(value: unknown, [key, ...rest]: readonly string[]): unknown {
  if (Array.isArray(value)) return value.map((entry: unknown, index) => String(index) === key ? omitDraftPath(entry, rest) : entry)
  if (typeof value !== 'object' || value === null) return value
  const record = { ...value } as Record<string, unknown>
  if (rest.length) record[key!] = omitDraftPath(record[key!], rest)
  else delete record[key!]
  return record
}

function rebaseRemovedDraftFields(draft: Readonly<Record<string, string>>, removed: readonly string[]): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(draft)
    .filter(([field]) => !removed.some(path => field === path || field.startsWith(`${path}/`)))
    .map(([field, value]) => {
      const nested = removed.filter(path => path.startsWith(`${field}/`))
      if (!nested.length) return [field, value]
      const parsed: unknown = JSON.parse(value)
      return [field, JSON.stringify(nested.reduce((current, path) => omitDraftPath(current, path.slice(field.length + 1).split('/')), parsed))]
    }))
}

export function revisedPendingOperation(operation: PendingAgentOperation, preview: PendingOperationChangePreview): PendingAgentOperation {
  return { ...operation, ...preview, nextAction: null }
}

export function applyPendingOperationRevisionPreview(
  current: PendingOperationRevisionState,
  preview: PendingOperationChangePreview,
  editedItemId?: string,
  selected: readonly PendingOperationItem[] = current.operation.items ?? [],
  removal?: { itemId: string; fields: readonly string[] },
): PendingOperationRevisionState {
  const items = preview.items ?? []
  const itemIds = new Set(items.map((item) => item.itemId))
  const selectedIds = new Set(selected.map(item => item.itemId))
  const savedEditor = editedItemId !== undefined && editedItemId === current.editingItemId
    ? items.find((item) => item.itemId === editedItemId) : undefined
  const editingItemId = savedEditor?.itemId
    ?? (editedItemId || !current.editingItemId || !itemIds.has(current.editingItemId) ? undefined : current.editingItemId)
  return {
    ...current,
    operation: revisedPendingOperation(current.operation, preview),
    authorizationVersion: current.authorizationVersion + 1,
    originalItemIds: (current.operation.items ?? []).flatMap((item, index) => selectedIds.has(item.itemId) ? [current.originalItemIds[index]!] : []),
    drafts: {
      ...Object.fromEntries(Object.entries(current.drafts)
        .filter(([id]) => id !== editedItemId && itemIds.has(id))
        .map(([id, draft]) => [id, removal?.itemId === id ? rebaseRemovedDraftFields(draft, removal.fields) : draft])),
      ...(savedEditor ? { [savedEditor.itemId]: pendingOperationDraft(savedEditor) } : {}),
    },
    editedItemIds: [...new Set([...current.editedItemIds, ...(editedItemId ? [editedItemId] : [])])]
      .filter((id) => itemIds.has(id)),
    editingItemId,
  }
}

export type PendingOperationRevisionResponse =
  | { ok: true; result: PendingOperationRevisionResult }
  | { ok: false; error: string; stale?: boolean }

export type RevisePendingOperation = (
  id: string,
  request: RevisePendingOperationRequest,
) => Promise<PendingOperationRevisionResponse>
export type RefreshPendingOperation = (id: string) => Promise<PendingOperationRevisionResponse>

const structuredFields = new Set([
  'frequency_quantity', 'interval_weeks', 'days', 'is_bad_habit',
  'is_general', 'is_flexible', 'checklist_items', 'sub_habits',
  'reminder_times', 'scheduled_reminders',
])
const listFields = new Set(['checklist_items', 'sub_habits', 'reminder_times', 'scheduled_reminders'])

export function isPendingOperationEditableField(field: { field: string; valueType: string; isEditable?: boolean; proposedValue?: unknown }): boolean {
  const name = field.field.split('/').at(-1)!
  if (field.isEditable === true) return field.valueType !== 'action' && (!listFields.has(name) || Array.isArray(field.proposedValue))
  return field.isEditable !== false && field.valueType !== 'action'
    && !listFields.has(name)
}

export function pendingOperationListRows(value: string): readonly unknown[] {
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) throw new Error('Invalid preview list')
  return parsed
}

export function changePendingOperationListRow(
  value: string, index: number, key: string, next: string | boolean,
): string {
  const rows = [...pendingOperationListRows(value)]
  const row = rows[index]
  rows[index] = typeof row !== 'object' || row === null ? next : { ...row, [key]: next }
  return JSON.stringify(rows)
}

export function removePendingOperationListRow(value: string, index: number): string {
  return JSON.stringify(pendingOperationListRows(value).filter((_, rowIndex) => rowIndex !== index))
}

export function addPendingOperationListRow(value: string, field: string): string {
  const row = field === 'checklist_items' ? { text: '', is_checked: false }
    : field === 'scheduled_reminders' ? { when: 'same_day', time: '' } : ''
  return JSON.stringify([...pendingOperationListRows(value), row])
}

function editedValue(change: PendingOperationItem['fields'][number], value: string): unknown {
  const field = change.field.split('/').at(-1)!
  if (typeof change.proposedValue === 'boolean' || field.startsWith('is_') || field === 'enabled' || field === 'reminder_enabled') {
    if (value !== 'true' && value !== 'false') throw new Error('Invalid boolean')
    return value === 'true'
  }
  if (field === 'days') return value.split(',').map((day) => day.trim()).filter(Boolean)
  if (field === 'reminder_times') return pendingOperationListRows(value).map((row) => {
    if (row === '' || !Number.isInteger(Number(row))) throw new Error('Invalid reminder offset')
    return Number(row)
  })
  if (structuredFields.has(field) || typeof change.proposedValue === 'object' && change.proposedValue !== null) return JSON.parse(value)
  if (typeof change.proposedValue === 'number') {
    if (!value.trim() || !Number.isFinite(Number(value))) throw new Error('Invalid number')
    return Number(value)
  }
  return value === '' && field !== 'title' ? null : value
}

export function pendingOperationDraft(item: PendingOperationItem): Record<string, string> {
  return Object.fromEntries(item.fields
    .filter(isPendingOperationEditableField)
    .map((field) => [field.field, pendingOperationFieldDraft(field)]))
}

function pendingOperationFieldDraft(field: PendingOperationItem['fields'][number]): string {
  if (Array.isArray(field.proposedValue)) return field.field.split('/').at(-1) === 'days'
    ? field.proposedValue.join(', ') : JSON.stringify(field.proposedValue)
  if (field.proposedValue === null) return ''
  if (typeof field.proposedValue === 'boolean' || typeof field.proposedValue === 'number')
    return String(field.proposedValue)
  if (typeof field.proposedValue === 'string') return field.proposedValue
  if (typeof field.proposedValue === 'object') return JSON.stringify(field.proposedValue)
  return field.newValue ?? ''
}

export function pendingOperationEdits(
  item: PendingOperationItem,
  draft: Readonly<Record<string, string>>,
): Record<string, unknown> {
  return Object.fromEntries(item.fields
    .filter((field) => isPendingOperationEditableField(field)
      && draft[field.field] !== pendingOperationFieldDraft(field))
    .map((field) => [field.field, editedValue(field, draft[field.field] ?? '')]))
}

export function pendingOperationRevisionRequest(
  previewFingerprint: string,
  selected: readonly PendingOperationItem[],
  edits?: { itemId: string; values: Record<string, unknown> },
  placement?: PendingOperationPlacementEdit,
  removal?: { itemId: string; fields: readonly string[] },
): RevisePendingOperationRequest {
  return {
    previewFingerprint,
    items: selected.map((item) => ({
      itemId: item.itemId,
      ...(edits?.itemId === item.itemId ? { edits: edits.values } : {}),
      ...(placement?.itemId === item.itemId ? { placement: placement.value } : {}),
      ...(removal?.itemId === item.itemId ? { removeSuggestedFields: [...removal.fields] } : {}),
    })),
  }
}

export interface PendingOperationRevisionHookAdapters {
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  useLayoutEffect: (effect: () => void, dependencies: readonly unknown[]) => void
  useMemo: <Value>(factory: () => Value, dependencies: readonly unknown[]) => Value
  useRef: <Value>(initial: Value) => { current: Value }
  useState: <Value>(initial: Value | (() => Value)) => [Value, StateSetter<Value>]
}

interface RevisionError {
  fingerprint: string
  message: string
  source: 'revision' | 'refresh'
}

interface RevisionDispatchContext {
  operation: PendingAgentOperation
  operationRef: { current: PendingAgentOperation }
  synchronized: PendingOperationRevisionState
  setRevision: StateSetter<PendingOperationRevisionState>
  setStaleFingerprint: StateSetter<string | undefined>
  setRefreshUnavailableFingerprint: StateSetter<string | undefined>
  setRejectedFingerprint: StateSetter<string | undefined>
  setRevisionError: StateSetter<RevisionError | undefined>
  setTitleDrafts: StateSetter<Record<string, string | undefined>>
  onSettled: ((patch: PendingOperationMessageState) => void) | undefined
}

function isSameOperationPreview(
  current: PendingAgentOperation,
  id: string,
  fingerprint: string,
): boolean {
  return current.id === id && current.previewFingerprint === fingerprint
}

function applyRevisionOutcome(
  context: RevisionDispatchContext,
  requestFingerprint: string,
  response: PendingOperationRevisionResponse,
  selected: readonly PendingOperationItem[],
  edits: { itemId: string; values: Record<string, unknown> } | undefined,
  removal: { itemId: string; fields: readonly string[] } | undefined,
): boolean {
  if (!response.ok) {
    context.setStaleFingerprint(response.stale ? requestFingerprint : undefined)
    if (response.stale) context.onSettled?.({ stale: true })
    context.setRevisionError(response.stale ? undefined : { fingerprint: requestFingerprint, message: response.error, source: 'revision' })
    return false
  }
  if (response.result.cancelled) {
    context.setRejectedFingerprint(requestFingerprint)
    context.onSettled?.({ rejected: true })
    return true
  }
  const preview = response.result.preview
  if (!preview) {
    context.setRevisionError({ fingerprint: requestFingerprint, message: 'invalid', source: 'revision' })
    return false
  }
  const next = applyPendingOperationRevisionPreview(context.synchronized, preview, edits?.itemId, selected, removal)
  context.setRevision((current) => current.operation.previewFingerprint === requestFingerprint
    ? applyPendingOperationRevisionPreview(current, preview, edits?.itemId, selected, removal) : current)
  context.setStaleFingerprint(undefined)
  context.setRefreshUnavailableFingerprint(undefined)
  context.onSettled?.({
    operation: next.operation,
    editedItemIds: [...next.editedItemIds],
    originalItemIds: [...next.originalItemIds],
    stale: false,
    refreshUnavailable: false,
    status: undefined,
    completedOperation: undefined,
    canRetry: false,
  })
  return true
}

function applyRefreshOutcome(
  context: RevisionDispatchContext,
  requestFingerprint: string,
  response: PendingOperationRevisionResponse,
): void {
  if (!response.ok) {
    if (response.stale) {
      context.setRefreshUnavailableFingerprint(requestFingerprint)
      context.onSettled?.({ refreshUnavailable: true })
    } else {
      context.setRevisionError({ fingerprint: requestFingerprint, message: response.error, source: 'refresh' })
    }
    return
  }
  const preview = response.result.preview
  if (!preview) return
  context.setRevision((current) => current.operation.previewFingerprint === requestFingerprint
    ? {
        ...createPendingOperationRevisionState(revisedPendingOperation(current.operation, preview)),
        sourceFingerprint: current.sourceFingerprint,
        originalItemIds: current.originalItemIds,
        authorizationVersion: current.authorizationVersion + 1,
      }
    : current)
  context.setTitleDrafts({})
  context.setStaleFingerprint(undefined)
  context.setRefreshUnavailableFingerprint(undefined)
  context.onSettled?.({
    operation: revisedPendingOperation(context.operation, preview),
    editedItemIds: [],
    originalItemIds: [...context.synchronized.originalItemIds],
    stale: false,
    refreshUnavailable: false,
    status: undefined,
    completedOperation: undefined,
    canRetry: false,
  })
}

export function createUsePendingOperationRevision(adapters: PendingOperationRevisionHookAdapters) {
  const usePendingOperationPlacement = createUsePendingOperationPlacement(adapters.useCallback)

  return function usePendingOperationRevision(
    initialOperation: PendingAgentOperation,
    onRevise: RevisePendingOperation | undefined,
    onRefresh?: RefreshPendingOperation,
    onSettled?: (patch: PendingOperationMessageState) => void,
    savedState?: PendingOperationMessageState,
  ) {
    const [revision, setRevision] = adapters.useState<PendingOperationRevisionState>(() => ({
      ...createPendingOperationRevisionState(initialOperation),
      editedItemIds: savedState?.editedItemIds ?? [],
      originalItemIds: savedState?.originalItemIds ?? initialOperation.items?.map(item => item.itemId) ?? [],
    }))
    const synchronized = reconcilePendingOperationRevisionState(revision, initialOperation)
    if (synchronized !== revision) setRevision(synchronized)
    const { operation, editingItemId, editedItemIds } = synchronized
    const draft = adapters.useMemo(
      () => editingItemId ? synchronized.drafts[editingItemId] ?? {} : {},
      [editingItemId, synchronized.drafts],
    )
    const [busy, setBusy] = adapters.useState(false)
    const [titleDrafts, setTitleDrafts] = adapters.useState<Record<string, string | undefined>>({})
    const [staleFingerprint, setStaleFingerprint] = adapters.useState<string | undefined>(
      savedState?.stale ? initialOperation.previewFingerprint ?? undefined : undefined,
    )
    const [refreshUnavailableFingerprint, setRefreshUnavailableFingerprint] = adapters.useState<string | undefined>(
      savedState?.refreshUnavailable ? initialOperation.previewFingerprint ?? undefined : undefined,
    )
    const [rejectedFingerprint, setRejectedFingerprint] = adapters.useState<string | undefined>(
      savedState?.rejected ? initialOperation.previewFingerprint ?? undefined : undefined,
    )
    const [revisionError, setRevisionError] = adapters.useState<RevisionError | undefined>(undefined)
    const stale = Boolean(staleFingerprint && staleFingerprint === operation.previewFingerprint)
    const refreshUnavailable = refreshUnavailableFingerprint === operation.previewFingerprint
    const rejected = Boolean(rejectedFingerprint && rejectedFingerprint === operation.previewFingerprint)
    const currentError = revisionError && revisionError.fingerprint === operation.previewFingerprint ? revisionError : undefined
    const items = adapters.useMemo(() => operation.items ?? [], [operation.items])
    const editingItem = items.find((item) => item.itemId === editingItemId)
    const canRevise = Boolean(onRevise && operation.previewFingerprint && operation.items)
    const inFlight = adapters.useRef(false)
    const operationRef = adapters.useRef(operation)
    adapters.useLayoutEffect(() => { operationRef.current = operation }, [operation])

    const revise = adapters.useCallback(async (
      selected: readonly PendingOperationItem[],
      edits?: { itemId: string; values: Record<string, unknown> },
      placement?: PendingOperationPlacementEdit,
      removal?: { itemId: string; fields: readonly string[] },
    ): Promise<boolean> => {
      const requestFingerprint = operation.previewFingerprint
      if (!onRevise || !requestFingerprint || busy || inFlight.current) return false
      inFlight.current = true
      setBusy(true)
      setRevisionError(undefined)
      try {
        const response = await onRevise(operation.id, pendingOperationRevisionRequest(requestFingerprint, selected, edits, placement, removal))
        if (!isSameOperationPreview(operationRef.current, operation.id, requestFingerprint)) return false
        return applyRevisionOutcome(
          { operation, operationRef, synchronized, setRevision, setStaleFingerprint, setRefreshUnavailableFingerprint, setRejectedFingerprint, setRevisionError, setTitleDrafts, onSettled },
          requestFingerprint,
          response,
          selected,
          edits,
          removal,
        )
      } catch {
        setRevisionError({ fingerprint: requestFingerprint, message: 'invalid', source: 'revision' })
        return false
      } finally {
        inFlight.current = false
        setBusy(false)
      }
    }, [busy, onRevise, onSettled, operation, synchronized])

    const refresh = adapters.useCallback(async (): Promise<void> => {
      const requestFingerprint = operation.previewFingerprint
      if (!onRefresh || busy || !requestFingerprint || refreshUnavailable || inFlight.current) return
      inFlight.current = true
      setBusy(true)
      setRevisionError(undefined)
      try {
        const response = await onRefresh(operation.id)
        if (!isSameOperationPreview(operationRef.current, operation.id, requestFingerprint)) return
        applyRefreshOutcome(
          { operation, operationRef, synchronized, setRevision, setStaleFingerprint, setRefreshUnavailableFingerprint, setRejectedFingerprint, setRevisionError, setTitleDrafts, onSettled },
          requestFingerprint,
          response,
        )
      } catch {
        setRevisionError({ fingerprint: requestFingerprint, message: 'invalid', source: 'refresh' })
      } finally {
        inFlight.current = false
        setBusy(false)
      }
    }, [busy, onRefresh, onSettled, operation, refreshUnavailable, synchronized])

    const startEdit = adapters.useCallback((itemId: string) => {
      setRevision((current) => selectPendingOperationRevisionItem(current, itemId))
      setRevisionError(undefined)
    }, [])

    const saveEdit = adapters.useCallback(async (): Promise<boolean> => {
      if (!editingItem) return false
      try {
        const values = pendingOperationEdits(editingItem, draft)
        if (Object.keys(values).length === 0) return true
        return await revise(items, { itemId: editingItem.itemId, values })
      } catch {
        if (operation.previewFingerprint) setRevisionError({ fingerprint: operation.previewFingerprint, message: 'invalid', source: 'revision' })
        return false
      }
    }, [draft, editingItem, items, operation.previewFingerprint, revise])

    const hasTitleDrafts = items.some((item) => titleDrafts[item.itemId] !== undefined
      && titleDrafts[item.itemId] !== item.fields.find((field) => field.field === 'title')?.newValue)
    const switchPlacement = usePendingOperationPlacement(items, revise, busy || stale || rejected || hasTitleDrafts || Boolean(editingItem))

    return {
      switchPlacement,
      operation,
      items,
      canRevise,
      editingItem,
      draft,
      editedItemIds,
      authorizationVersion: synchronized.authorizationVersion,
      busy,
      stale,
      rejected,
      error: currentError?.message,
      errorSource: currentError?.source,
      hasTitleDrafts,
      setTitleDraft: (itemId: string, title: string | undefined) => setTitleDrafts((current) => ({ ...current, [itemId]: title })),
      canRefresh: Boolean(onRefresh && !refreshUnavailable),
      refresh,
      markStale: () => {
        setRevisionError(undefined)
        if (operation.previewFingerprint) setStaleFingerprint(operation.previewFingerprint)
      },
      setDraftField: (field: string, value: string) => setRevision((current) => changePendingOperationRevisionDraft(current, field, value)),
      closeEdit: () => setRevision((current) => ({ ...current, editingItemId: undefined })),
      startEdit,
      saveEdit,
      hasRequiredChoices: items.some((item) => item.fieldOptions?.some((field) => field.required)),
      chooseParent: (itemId: string, value: unknown) => {
        const field = items.find((item) => item.itemId === itemId)?.fieldOptions?.find((entry) => entry.field === 'parent_habit_id')
        if (!field?.options.some((option) => option.value === value)) return Promise.resolve(false)
        return revise(items, { itemId, values: { parent_habit_id: value } })
      },
      renameItem: (itemId: string, title: string) => revise(items, { itemId, values: { title } }),
      rejectSubHabit: (itemId: string, index: number) => {
        const field = items.find((item) => item.itemId === itemId)?.fields.find((entry) => entry.field === 'sub_habits')
        if (field?.isEditable !== true || !Array.isArray(field.proposedValue) || index < 0 || index >= field.proposedValue.length) return Promise.resolve(false)
        return revise(items, { itemId, values: { sub_habits: field.proposedValue.filter((_, childIndex) => childIndex !== index) } })
      },
      removeField: (itemId: string, field: PendingOperationItem['fields'][number]) => {
        if (field.provenance !== 'suggested' || !field.removal) return Promise.resolve(false)
        return revise(items, undefined, undefined, { itemId, fields: field.removal.fields?.length ? field.removal.fields : [field.removal.field] })
      },
      rejectItem: (itemId: string) => revise(items.filter((item) => item.itemId !== itemId)),
      rejectAll: () => revise([]),
    }
  }
}
