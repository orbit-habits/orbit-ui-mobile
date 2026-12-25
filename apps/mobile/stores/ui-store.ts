import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import {
  createUIPersistScope,
  createUIStoreState,
  type PersistedUIState,
  type UIPersistScope,
  type UIStoreState,
} from '@orbit/shared/stores'

export const useUIPreferencesReadiness = create(() => ({ ready: false }))

const accountScope: UIPersistScope = createUIPersistScope({
  getInitialState: () => useUIStore.getInitialState(),
  setReady: (ready) => useUIPreferencesReadiness.setState({ ready }),
})

export const useUIStore = create<UIStoreState>()(
  persist(
    (persistSet, persistGet) =>
      createUIStoreState(
        persistSet,
        persistGet,
        accountScope.readAccountGeneration,
      ),
    {
      ...accountScope.persistOptions,
      storage: createJSONStorage<PersistedUIState>(() => AsyncStorage),
    },
  ),
)

export async function setUIAccountScope(accountId: string | null): Promise<void> {
  useUIStore.persist.setOptions({ name: accountScope.requestAccount(accountId) })
  await useUIStore.persist.rehydrate()
}
