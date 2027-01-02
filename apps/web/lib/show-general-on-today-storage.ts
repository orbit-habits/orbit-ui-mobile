import { parseShowGeneralOnTodayPreference } from '@orbit/shared/utils'
import { formatAccountStorageKey } from '@orbit/shared/stores'
import { getAccountId } from './account-scope'

const STORAGE_KEY = 'orbit_show_general_on_today'
const listeners = new Set<() => void>()

export function showGeneralOnTodayStorage(accountId = getAccountId()) {
  const key = formatAccountStorageKey(STORAGE_KEY, accountId)
  return {
    read: () => typeof localStorage !== 'undefined' && parseShowGeneralOnTodayPreference(localStorage.getItem(key)),
    write(value: boolean) {
      localStorage.setItem(key, String(value))
      for (const listener of listeners) listener()
    },
    clear() {
      localStorage.removeItem(key)
      for (const listener of listeners) listener()
    },
  }
}

export function subscribeToShowGeneralOnToday(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === formatAccountStorageKey(STORAGE_KEY, getAccountId())) listener()
  }
  globalThis.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    globalThis.removeEventListener('storage', onStorage)
  }
}
