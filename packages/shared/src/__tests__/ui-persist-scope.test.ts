import { describe, expect, it } from 'vitest'
import { createUIPersistScope } from '../stores/ui-persist-scope'
import { createUIStoreState, type UIStoreState } from '../stores/ui-store'

function mountScope() {
  const ready: boolean[] = []
  const initial: UIStoreState = createUIStoreState(() => undefined, () => initial)
  const scope = createUIPersistScope({ getInitialState: () => initial, setReady: (value) => ready.push(value) })
  return { scope, ready, initial }
}

describe('createUIPersistScope', () => {
  it('names the storage of each account and counts only the changes of account', () => {
    const { scope } = mountScope()
    expect(scope.requestAccount(null)).toBe('orbit-ui-store:signed-out')
    expect(scope.requestAccount('first')).toBe('orbit-ui-store:first')
    expect(scope.requestAccount('first')).toBe('orbit-ui-store:first')
    expect(scope.readAccountGeneration()).toBe(2)
  })

  it('keeps the open form for the first account and drops it for the next one', () => {
    const { scope, initial } = mountScope()
    scope.requestAccount('first')
    expect(scope.persistOptions.merge(undefined, { ...initial, showCreateModal: true }).showCreateModal).toBe(true)
    scope.requestAccount('second')
    expect(scope.persistOptions.merge(undefined, { ...initial, showCreateModal: true }).showCreateModal).toBe(false)
  })

  it('is ready only after a read that merged for the account of now', () => {
    const { scope, ready, initial } = mountScope()
    scope.requestAccount('first')
    const lateRead = scope.persistOptions.onRehydrateStorage()
    scope.requestAccount('second')
    const read = scope.persistOptions.onRehydrateStorage()
    lateRead()
    expect(ready).toEqual([false, false])
    scope.persistOptions.merge(undefined, initial)
    read()
    expect(ready).toEqual([false, false, true])
  })
})
