import type { StateHook, StateSetter } from './state-adapter'

interface SessionResetAdapters {
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  useEffect: (effect: () => void | (() => void), dependencies?: readonly unknown[]) => void
  useRef: <Value>(initial: Value) => { current: Value }
  useState: StateHook
  useSyncExternalStore: <Snapshot>(
    subscribe: (onStoreChange: () => void) => () => void,
    getSnapshot: () => Snapshot,
    getServerSnapshot?: () => Snapshot,
  ) => Snapshot
  getAccountGeneration: () => number
  subscribeToAccountGeneration: (onAccountChange: () => void) => () => void
}

export function createSessionResetHooks({
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  getAccountGeneration,
  subscribeToAccountGeneration,
}: SessionResetAdapters) {
  function useAccountGeneration(): number {
    return useSyncExternalStore(
      subscribeToAccountGeneration,
      getAccountGeneration,
      getAccountGeneration,
    )
  }

  function useResetOnAccountChange(reset: () => void): void {
    const accountGeneration = useAccountGeneration()
    const latestReset = useRef(reset)
    const resetAccountGeneration = useRef(accountGeneration)

    useEffect(() => {
      latestReset.current = reset
    })

    useEffect(() => {
      if (resetAccountGeneration.current === accountGeneration) return
      resetAccountGeneration.current = accountGeneration
      latestReset.current()
    }, [accountGeneration])
  }

  function useAccountScopedState<S>(initialState: S | (() => S)): [S, StateSetter<S>] {
    const accountGeneration = useAccountGeneration()
    const [value, setValue] = useState(initialState)
    const [valueAccountGeneration, setValueAccountGeneration] = useState(accountGeneration)

    if (valueAccountGeneration !== accountGeneration) {
      setValueAccountGeneration(accountGeneration)
      setValue(initialState)
    }

    const setAccountValue = useCallback<StateSetter<S>>((nextValue) => {
      if (getAccountGeneration() !== accountGeneration) return
      setValue(nextValue)
    }, [accountGeneration])

    return [value, setAccountValue]
  }

  function useAccountBoundRouteRequest(requestKey: string): boolean {
    const accountGeneration = useAccountGeneration()
    const [observed, setObserved] = useState({ requestKey, accountGeneration })
    if (observed.requestKey !== requestKey) {
      setObserved({ requestKey, accountGeneration })
    }
    return requestKey !== '' && observed.accountGeneration === accountGeneration
  }

  return {
    useAccountGeneration,
    useResetOnAccountChange,
    useAccountScopedState,
    useAccountBoundRouteRequest,
  }
}
