import {
  clearCreationDraftsOnSignOut,
  clearOtherAccountCreationDrafts,
  type CreationDraftStorage,
} from '@orbit/shared/utils/creation-draft-keys'

export const webCreationDraftStorage: CreationDraftStorage = {
  getItem(key) {
    try {
      return globalThis.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem(key, value) {
    try {
      globalThis.localStorage.setItem(key, value)
    } catch {
      return
    }
  },
  removeItem(key) {
    try {
      globalThis.localStorage.removeItem(key)
    } catch {
      return
    }
  },
  keys() {
    try {
      const storage = globalThis.localStorage
      return Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key): key is string => key !== null)
    } catch {
      return []
    }
  },
}

export function forgetCreationDraftsOnSignOut(accountId?: string | null): void {
  clearCreationDraftsOnSignOut(webCreationDraftStorage, accountId)
}

export function forgetOtherAccountCreationDrafts(activeAccountId: string): void {
  clearOtherAccountCreationDrafts(webCreationDraftStorage, activeAccountId)
}
