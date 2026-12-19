import { useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { parseShowGeneralOnTodayPreference } from '@orbit/shared/utils'
import { getAccountId, useAccountId } from './account-scope'
import { accountStorageKey } from './account-storage-key'

const STORAGE_KEY = 'orbit_show_general_on_today'
const writeListeners = new Set<() => void>()

export async function readShowGeneralOnToday(): Promise<boolean> {
  return parseShowGeneralOnTodayPreference(await AsyncStorage.getItem(accountStorageKey(STORAGE_KEY)))
}

export async function writeShowGeneralOnToday(value: boolean): Promise<void> {
  await AsyncStorage.setItem(accountStorageKey(STORAGE_KEY), String(value))
  for (const listener of writeListeners) listener()
}

export function useShowGeneralOnToday(): boolean {
  const accountId = useAccountId()
  const [snapshot, setSnapshot] = useState({ accountId, value: false })
  useEffect(() => {
    let active = true
    function keep(value: boolean) {
      if (!active || getAccountId() !== accountId) return
      setSnapshot((previous) => previous.accountId === accountId && previous.value === value ? previous : { accountId, value })
    }
    function load() {
      void readShowGeneralOnToday().then(keep, () => keep(false))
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
