import { describe, expect, it, vi } from 'vitest'
import {
  getCalendarEntryMutationKey,
  type createUseCalendarEntryMutationLock,
} from '../hooks/calendar-entry-mutation-lock-core'

type UseLock = ReturnType<typeof createUseCalendarEntryMutationLock>
type MutationLock = ReturnType<UseLock>

export function describeCalendarEntryMutationLockSuite<
  TElement,
  TRenderer extends { update: (el: TElement) => void },
>({
  createElement,
  useLayoutEffect,
  act,
  create,
  dispose,
  useCalendarEntryMutationLock,
}: {
  createElement: <P extends Record<string, unknown>>(type: (props: P) => TElement | null, props?: P | null) => TElement
  useLayoutEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  act: {
    (callback: () => Promise<void>): unknown
    (callback: () => void): unknown
  }
  create: (element: TElement) => TRenderer
  dispose: (renderer: TRenderer) => void
  useCalendarEntryMutationLock: UseLock
}): void {
  async function renderMutationLock(initialSourceState: boolean) {
    const entryKey = getCalendarEntryMutationKey('2025-06-15', 'habit-1')
    let sourceEntryStates = new Map([[entryKey, initialSourceState]])
    let current: MutationLock | undefined
    let renderer!: TRenderer

    function Harness() {
      current = useCalendarEntryMutationLock(sourceEntryStates)
      return null
    }

    await act(() => {
      renderer = create(createElement(Harness))
    })

    return {
      current: () => {
        if (!current) throw new Error('Expected calendar entry mutation lock to initialize')
        return current
      },
      entryKey,
      reconcile: async (checked: boolean) => {
        sourceEntryStates = new Map([[entryKey, checked]])
        await act(() => {
          renderer.update(createElement(Harness))
        })
      },
      dispose: () => dispose(renderer),
    }
  }

  describe('calendar entry mutation lock', () => {
    it('keeps a settled mutation locked until its source entry reconciles', async () => {
      let resolveMutation: (() => void) | undefined
      const mutationPromise = new Promise<void>((resolve) => {
        resolveMutation = resolve
      })
      const mutation = vi.fn(() => mutationPromise)
      const lock = await renderMutationLock(false)

      let firstRequest: Promise<unknown> | null = null
      await act(() => {
        firstRequest = lock.current().startEntryMutation(lock.entryKey, true, mutation)
      })
      expect(lock.current().pendingEntryStates.get(lock.entryKey)).toBe(true)
      expect(lock.current().startEntryMutation(lock.entryKey, false, mutation)).toBeNull()

      await act(async () => {
        resolveMutation?.()
        await firstRequest
      })

      expect(lock.current().pendingEntryStates.get(lock.entryKey)).toBe(true)
      expect(lock.current().startEntryMutation(lock.entryKey, false, mutation)).toBeNull()

      await lock.reconcile(true)
      expect(lock.current().pendingEntryStates.has(lock.entryKey)).toBe(false)
      lock.dispose()
    })

    it('uses the committed source when a child starts a mutation in a layout effect', async () => {
      const oldKey = getCalendarEntryMutationKey('2025-06-15', 'old-habit')
      const newKey = getCalendarEntryMutationKey('2025-06-15', 'new-habit')
      let sourceEntryStates = new Map([[oldKey, false]])
      let probeEnabled = false
      const observations: { accepted: boolean; rejected: boolean }[] = []
      const mutation = vi.fn(() => Promise.resolve())
      let renderer!: TRenderer

      function Probe({ enabled, startEntryMutation }: {
        enabled: boolean
        startEntryMutation: MutationLock['startEntryMutation']
      }) {
        useLayoutEffect(() => {
          if (!enabled) return
          const accepted = startEntryMutation(newKey, true, mutation)
          const rejected = startEntryMutation(oldKey, true, mutation)
          observations.push({ accepted: accepted !== null, rejected: rejected === null })
        }, [enabled, startEntryMutation])
        return null
      }

      function Harness() {
        const lock = useCalendarEntryMutationLock(sourceEntryStates)
        return createElement(Probe, { enabled: probeEnabled, startEntryMutation: lock.startEntryMutation })
      }

      await act(() => {
        renderer = create(createElement(Harness))
      })
      sourceEntryStates = new Map([[newKey, false]])
      probeEnabled = true
      await act(() => {
        renderer.update(createElement(Harness))
      })

      expect(observations).toEqual([{ accepted: true, rejected: true }])
    })

    it('releases a rejected mutation when the source identity stays unchanged', async () => {
      const lock = await renderMutationLock(false)
      const mutation = vi.fn().mockRejectedValue(new Error('write failed'))
      let rejection!: Promise<void>
      await act(() => {
        const request = lock.current().startEntryMutation(lock.entryKey, true, mutation)
        rejection = expect(request).rejects.toThrow('write failed')
      })
      await act(async () => {
        await rejection
      })

      expect(lock.current().pendingEntryStates.has(lock.entryKey)).toBe(false)
      lock.dispose()
    })
  })
}
