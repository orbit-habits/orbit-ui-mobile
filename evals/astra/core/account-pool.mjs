import { POOL_MAX, isPoolKey } from '../credentials.mjs'

// Each attempt of the core set resets the fixture of its account and then runs its conversation in that account, so two
// attempts never share one. The pool holds the eval accounts of a run, and an attempt leases one for its whole run: the
// fixture reset, the conversation and the readbacks. promptfoo then runs as many attempts together as the pool has accounts.
export const POOL_SIZE_VARIABLE = 'ORBIT_EVAL_POOL_SIZE'
export const POOL_WAIT_VARIABLE = 'ORBIT_EVAL_POOL_WAIT_MS'
const DEFAULT_WAIT_MS = 15 * 60 * 1000

// The accounts of a run: each pool key of the private file, or the first ORBIT_EVAL_POOL_SIZE of them (1 to POOL_MAX).
export function poolKeysOf(accounts, environment = process.env) {
  const present = Object.keys(accounts).filter(isPoolKey).toSorted()
  if (!present.includes('ORBIT_EVAL_TOKEN')) throw new Error('The eval pool requires the account ORBIT_EVAL_TOKEN in the private credentials file.')
  const named = environment[POOL_SIZE_VARIABLE]
  if (named === undefined) return present
  const size = Number(named)
  if (!Number.isInteger(size) || size < 1 || size > POOL_MAX) throw new Error(`${POOL_SIZE_VARIABLE} must be a whole number from 1 to ${POOL_MAX}.`)
  if (present.length < size) throw new Error(`${POOL_SIZE_VARIABLE} is ${size}, and the private credentials file holds ${present.length} pool accounts.`)
  return present.slice(0, size)
}

export function createAccountPool(keys, { waitMs = DEFAULT_WAIT_MS } = {}) {
  if (!keys.length || new Set(keys).size !== keys.length) throw new Error('The eval pool requires one or more distinct accounts.')
  const free = [...keys]
  const waiting = []
  const leased = new Set()
  const lend = (key) => { leased.add(key); return key }
  return {
    size: keys.length,
    keys: [...keys],
    // The oldest waiting attempt gets the account that a release frees, so attempts take accounts in turn.
    acquire() {
      if (free.length) return Promise.resolve(lend(free.shift()))
      return new Promise((resolve, reject) => {
        const waiter = { resolve: (key) => { clearTimeout(waiter.timer); resolve(lend(key)) } }
        waiter.timer = setTimeout(() => {
          waiting.splice(waiting.indexOf(waiter), 1)
          reject(new Error(`No eval account became free within ${Math.round(waitMs / 1000)} seconds.`))
        }, waitMs)
        waiting.push(waiter)
      })
    },
    // A release of an account that no attempt holds changes nothing, so a second release never frees an account of another attempt.
    release(key) {
      if (!leased.delete(key)) return
      const next = waiting.shift()
      if (next) next.resolve(key)
      else free.push(key)
    },
    async lease(use) {
      const key = await this.acquire()
      try { return await use(key) } finally { this.release(key) }
    },
  }
}
