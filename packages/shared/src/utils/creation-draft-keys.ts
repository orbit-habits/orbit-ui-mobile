import { buildAccountScopedStorageKey } from './account-scoped-storage'

/** The storage names of the create drafts, and the clean-up that a sign-in or a sign-out needs, without the draft rules themselves. */
export const HABIT_CREATION_DRAFT_STORAGE_KEY = 'orbit-habit-create-draft'
export const GOAL_CREATION_DRAFT_STORAGE_KEY = 'orbit-goal-create-draft'
/** The storage name of every draft of an edit of something that exists. Its keys add the flow and the id after the account. */
export const EDIT_DRAFT_STORAGE_KEY = 'orbit-edit-draft'

export interface CreationDraftStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
  keys?: () => readonly string[]
}

export function habitCreationDraftStorageKey(accountId: string): string {
  return buildAccountScopedStorageKey(HABIT_CREATION_DRAFT_STORAGE_KEY, accountId)
}

export function goalCreationDraftStorageKey(accountId: string): string {
  return buildAccountScopedStorageKey(GOAL_CREATION_DRAFT_STORAGE_KEY, accountId)
}

/** A draft of a create or of an edit. A sign-out by the person deletes them all, and a session that ends by itself keeps them. */
export function isCreationDraftKey(key: string): boolean {
  return key.startsWith(`${HABIT_CREATION_DRAFT_STORAGE_KEY}:`) || key.startsWith(`${GOAL_CREATION_DRAFT_STORAGE_KEY}:`) || key.startsWith(`${EDIT_DRAFT_STORAGE_KEY}:`)
}

export function isOtherAccountCreationDraftKey(key: string, activeAccountId: string): boolean {
  if (!isCreationDraftKey(key)) return false
  if (key.startsWith(`${EDIT_DRAFT_STORAGE_KEY}:`)) return !key.startsWith(`${buildAccountScopedStorageKey(EDIT_DRAFT_STORAGE_KEY, activeAccountId)}:`)
  return key !== habitCreationDraftStorageKey(activeAccountId) && key !== goalCreationDraftStorageKey(activeAccountId)
}

export function clearCreationDraftsOnSignOut(storage: CreationDraftStorage, accountId?: string | null): void {
  if (accountId) {
    storage.removeItem(habitCreationDraftStorageKey(accountId))
    storage.removeItem(goalCreationDraftStorageKey(accountId))
  }
  if (!storage.keys) return
  for (const key of [...storage.keys()]) {
    if (isCreationDraftKey(key)) storage.removeItem(key)
  }
}

export function clearOtherAccountCreationDrafts(storage: CreationDraftStorage, activeAccountId: string): void {
  if (!storage.keys) return
  for (const key of [...storage.keys()]) {
    if (isOtherAccountCreationDraftKey(key, activeAccountId)) {
      storage.removeItem(key)
    }
  }
}
