import type { StateHook } from './state-adapter'

export interface PendingCalendarEntryMutation {
  checked: boolean
  settled: boolean
}

export interface CalendarEntryMutationLock {
  pendingEntryStates: ReadonlyMap<string, boolean>
  startEntryMutation: (
    entryKey: string,
    checked: boolean,
    mutation: () => Promise<unknown>,
  ) => Promise<unknown> | null
}

interface CalendarEntryMutationLockAdapters {
  useState: StateHook
  useRef: <Value>(initial: Value) => { current: Value }
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useLayoutEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
}

export function getCalendarEntryMutationKey(date: string, habitId: string): string {
  return `${date}:${habitId}`
}

export function pendingCalendarEntryStates(
  mutations: ReadonlyMap<string, PendingCalendarEntryMutation>,
): ReadonlyMap<string, boolean> {
  return new Map([...mutations].map(([entryKey, mutation]) => [entryKey, mutation.checked]))
}

export function canStartCalendarEntryMutation(
  mutations: ReadonlyMap<string, PendingCalendarEntryMutation>,
  sourceEntryStates: ReadonlyMap<string, boolean>,
  entryKey: string,
): boolean {
  return !mutations.has(entryKey) && sourceEntryStates.has(entryKey)
}

export function reconciledCalendarEntryMutations(
  mutations: ReadonlyMap<string, PendingCalendarEntryMutation>,
  sourceEntryStates: ReadonlyMap<string, boolean>,
): Map<string, PendingCalendarEntryMutation> {
  return new Map([...mutations].filter(([entryKey, mutation]) =>
    !mutation.settled || sourceEntryStates.get(entryKey) !== mutation.checked))
}

export function createUseCalendarEntryMutationLock({
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
}: CalendarEntryMutationLockAdapters) {
  return function useCalendarEntryMutationLock(
    sourceEntryStates: ReadonlyMap<string, boolean>,
  ): CalendarEntryMutationLock {
    const sourceEntryStatesRef = useRef(sourceEntryStates)
    useLayoutEffect(() => {
      sourceEntryStatesRef.current = sourceEntryStates
    }, [sourceEntryStates])
    const pendingEntryMutationsRef = useRef(new Map<string, PendingCalendarEntryMutation>())
    const [pendingEntryStates, setPendingEntryStates] = useState<ReadonlyMap<string, boolean>>(
      () => new Map(),
    )

    const publishPendingEntryStates = useCallback(() => {
      setPendingEntryStates(pendingCalendarEntryStates(pendingEntryMutationsRef.current))
    }, [])

    const releaseReconciledEntries = useCallback(() => {
      const remaining = reconciledCalendarEntryMutations(
        pendingEntryMutationsRef.current,
        sourceEntryStatesRef.current,
      )
      if (remaining.size !== pendingEntryMutationsRef.current.size) {
        pendingEntryMutationsRef.current = remaining
        publishPendingEntryStates()
      }
    }, [publishPendingEntryStates])

    useEffect(() => {
      releaseReconciledEntries()
    }, [releaseReconciledEntries, sourceEntryStates])

    const startEntryMutation = useCallback((
      entryKey: string,
      checked: boolean,
      mutation: () => Promise<unknown>,
    ): Promise<unknown> | null => {
      if (!canStartCalendarEntryMutation(pendingEntryMutationsRef.current, sourceEntryStates, entryKey)) return null

      pendingEntryMutationsRef.current.set(entryKey, {
        checked,
        settled: false,
      })
      publishPendingEntryStates()

      return mutation().then(
        (result) => {
          const pendingMutation = pendingEntryMutationsRef.current.get(entryKey)
          if (pendingMutation) pendingMutation.settled = true
          releaseReconciledEntries()
          return result
        },
        (error: unknown) => {
          pendingEntryMutationsRef.current.delete(entryKey)
          publishPendingEntryStates()
          throw error
        },
      )
    }, [publishPendingEntryStates, releaseReconciledEntries, sourceEntryStates])

    return { pendingEntryStates, startEntryMutation }
  }
}
