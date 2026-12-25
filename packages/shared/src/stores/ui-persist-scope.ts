import { getPersistedUIState, migratePersistedUIState, type PersistedUIState, type UIStoreState } from './ui-store'

interface UIPersistScopeInput {
  getInitialState: () => UIStoreState
  setReady: (ready: boolean) => void
}

export interface UIPersistScope {
  readAccountGeneration: () => number
  /** The options of the persisted store. Each app adds its own storage. */
  persistOptions: {
    name: string
    version: number
    migrate: (persisted: unknown) => PersistedUIState
    partialize: (state: UIStoreState) => PersistedUIState
    skipHydration: true
    onRehydrateStorage: () => () => void
    merge: (persisted: unknown, current: UIStoreState) => UIStoreState
  }
  /** Starts the preferences of an account and gives the name of their storage. The app rehydrates the store after it. */
  requestAccount: (accountId: string | null) => string
}

/** Keeps the saved preferences of one account away from the next account of the same device. */
export function createUIPersistScope({ getInitialState, setReady }: UIPersistScopeInput): UIPersistScope {
  let accountGeneration = 0
  let requestedAccountId: string | null | undefined
  let hydratedAccountId: string | null | undefined
  let preferencesMerged = false
  return {
    readAccountGeneration: () => accountGeneration,
    persistOptions: {
      name: 'orbit-ui-store',
      version: 9,
      migrate: migratePersistedUIState,
      partialize: getPersistedUIState,
      skipHydration: true,
      onRehydrateStorage: () => {
        preferencesMerged = false
        setReady(false)
        const generation = accountGeneration
        return () => {
          if (generation !== accountGeneration) return
          setReady(preferencesMerged)
        }
      },
      merge: (persisted, current) => {
        const state = hydratedAccountId !== undefined && hydratedAccountId !== requestedAccountId
          ? getInitialState()
          : current
        hydratedAccountId = requestedAccountId
        preferencesMerged = true
        return { ...state, ...migratePersistedUIState(persisted) }
      },
    },
    requestAccount: (accountId) => {
      if (requestedAccountId !== accountId) accountGeneration += 1
      requestedAccountId = accountId
      return `orbit-ui-store:${accountId ?? 'signed-out'}`
    },
  }
}
