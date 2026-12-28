import { buildAccountScopedStorageKey } from './account-scoped-storage'
import { readDraftEnvelope, serializeCreationDraft } from './creation-draft-storage'
import { EDIT_DRAFT_STORAGE_KEY, type CreationDraftStorage } from './creation-draft-keys'
import { isRecord } from './is-record'

/** The edits that keep a draft on the device: a habit, a goal, the progress of a goal and the name. */
export type EditDraftFlow = 'habit-edit' | 'goal-edit' | 'goal-progress' | 'profile-name'

/** The values of an edit as one flat record, so a draft holds one entry for each changed field. */
export type EditDraftValues = object

export function editDraftStorageKey(accountId: string, flow: EditDraftFlow, entityId: string): string {
  return `${buildAccountScopedStorageKey(EDIT_DRAFT_STORAGE_KEY, accountId)}:${flow}:${entityId}`
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

/** The fields of the current values that differ from the stored values. Only they go to the draft. */
export function collectChangedEditFields<Values extends EditDraftValues>(stored: Values, current: Values): Partial<Values> {
  const changed: Partial<Values> = {}
  for (const key of Object.keys(current) as (keyof Values)[]) {
    if (!sameValue(stored[key], current[key])) changed[key] = current[key]
  }
  return changed
}

function kindOf(value: unknown): string {
  if (value === null || value === undefined) return 'empty'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function readKnownFields<Values extends EditDraftValues>(raw: Record<string, unknown>, stored: Values): Partial<Values> {
  const fields: Partial<Values> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(stored, key)) continue
    const storedKind = kindOf((stored as Record<string, unknown>)[key])
    const draftKind = kindOf(value)
    if (storedKind === draftKind || storedKind === 'empty' || draftKind === 'empty') fields[key as keyof Values] = value as Values[keyof Values]
  }
  return fields
}

/**
 * The draft fields on top of the newest stored values. A field that equals the stored value
 * is left out, so a change that the server made since then shows its new value.
 */
export function parseEditDraft<Values extends EditDraftValues>(raw: string | null, stored: Values, now = Date.now()): Partial<Values> | null {
  const envelope = readDraftEnvelope(raw, now)
  if (envelope.status !== 'ok' || !isRecord(envelope.draft.fields)) return null
  const fields = collectChangedEditFields(stored, { ...stored, ...readKnownFields(envelope.draft.fields, stored) })
  return Object.keys(fields).length > 0 ? fields : null
}

export function writeEditDraft<Values extends EditDraftValues>(storage: CreationDraftStorage, key: string, stored: Values, current: Values, now = Date.now()): void {
  const fields = collectChangedEditFields(stored, current)
  if (Object.keys(fields).length === 0) {
    storage.removeItem(key)
    return
  }
  storage.setItem(key, serializeCreationDraft({ fields }, now))
}

/** Reads the draft of one edit, and drops a draft that cannot be read or that has nothing left to restore. */
export function readEditDraft<Values extends EditDraftValues>(storage: CreationDraftStorage, key: string, stored: Values, now = Date.now()): Partial<Values> | null {
  const raw = storage.getItem(key)
  const fields = parseEditDraft(raw, stored, now)
  if (!fields && raw !== null) storage.removeItem(key)
  return fields
}
