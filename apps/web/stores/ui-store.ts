import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import {
  createUIPersistScope,
  createUIStoreState,
  type PersistedUIState,
  type UIPersistScope,
  type UIStoreState,
} from '@orbit/shared/stores'
import { getPersistStorage } from '@/lib/persist-storage'

export const useUIPreferencesReadiness = create(() => ({ ready: false }))

const accountScope: UIPersistScope = createUIPersistScope({
  getInitialState: () => useUIStore.getInitialState(),
  setReady: (ready) => useUIPreferencesReadiness.setState({ ready }),
})

export const useUIStore = create<UIStoreState>()(
  persist(
    (set, get) =>
      createUIStoreState(
        set,
        get,
        accountScope.readAccountGeneration,
      ),
    {
      ...accountScope.persistOptions,
      storage: createJSONStorage<PersistedUIState>(getPersistStorage),
    },
  ),
)

export function setUIAccountScope(accountId: string | null): void {
  useUIStore.persist.setOptions({ name: accountScope.requestAccount(accountId) })
  void useUIStore.persist.rehydrate()
}
