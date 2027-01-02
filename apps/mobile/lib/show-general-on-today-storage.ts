import { useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { formatAccountStorageKey } from '@orbit/shared/stores'
import { parseShowGeneralOnTodayPreference } from '@orbit/shared/utils'
import { getAccountId, useAccountId } from './account-scope'

const STORAGE_KEY = 'orbit_show_general_on_today'
const writeListeners = new Set<() => void>()

export function showGeneralOnTodayStorage(accountId = getAccountId()) {
  const key = formatAccountStorageKey(STORAGE_KEY, accountId)
  return {
    read: async () => parseShowGeneralOnTodayPreference(await AsyncStorage.getItem(key)),
    async write(value: boolean) {
      await AsyncStorage.setItem(key, String(value))
      for (const listener of writeListeners) listener()
    },
    async clear() {
      await AsyncStorage.removeItem(key)
      for (const listener of writeListeners) listener()
    },
  }
}

export function writeShowGeneralOnToday(value: boolean): Promise<void> {
  return showGeneralOnTodayStorage().write(value)
}

export function useLegacyShowGeneralOnToday(): boolean {
  const accountId = useAccountId()
  const [snapshot, setSnapshot] = useState({ accountId, value: false })
  useEffect(() => {
    let active = true
    const storage = showGeneralOnTodayStorage(accountId)
    function keep(value: boolean) {
      if (!active || getAccountId() !== accountId) return
      setSnapshot((previous) => previous.accountId === accountId && previous.value === value ? previous : { accountId, value })
    }
    function load() {
      void storage.read().then(keep, () => keep(false))
    }
    writeListeners.add(load)
    load()
    return () => {
      active = false
      writeListeners.delete(load)
    }
  }, [accountId])
  return snapshot.accountId === accountId && snapshot.value
}
