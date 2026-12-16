import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { createAccountPool, poolKeysOf } from '../core/account-pool.mjs'
import { afterEach as afterEachAttempt, beforeAll as beforeRun, beforeEach as beforeAttempt } from '../core/hooks.mjs'
import { resetFixture } from '../fixtures/reset.mjs'
import { readCredentials, updateCredentials } from '../credentials.mjs'

const { apiCommit } = parse(readFileSync(new URL('../catalog.yaml', import.meta.url), 'utf8'))

vi.mock('../fixtures/reset.mjs', async (original) => ({ ...await original(), resetFixture: vi.fn() }))
vi.mock('../core/report.mjs', () => ({ summarize: vi.fn(() => ({ status: 'pass' })), writeReport: vi.fn(() => ''), writeResults: vi.fn() }))

const directories = []
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  resetFixture.mockReset()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const accounts = (...keys) => Object.fromEntries(keys.map((key) => [key, { refreshToken: `refresh-${key}` }]))
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

it('names each pool account of the file, or the first ORBIT_EVAL_POOL_SIZE of them', () => {
  const file = accounts('ORBIT_EVAL_TOKEN_3', 'ORBIT_EVAL_FREE_TOKEN', 'ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_TOKEN_2', 'ORBIT_EVAL_TOKEN_9', 'ORBIT_EVAL_BUDGET_TOKEN')
  expect(poolKeysOf(file, {})).toEqual(['ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_TOKEN_2', 'ORBIT_EVAL_TOKEN_3'])
  expect(poolKeysOf(file, { ORBIT_EVAL_POOL_SIZE: '2' })).toEqual(['ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_TOKEN_2'])
  expect(poolKeysOf(accounts('ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_FREE_TOKEN'), {})).toEqual(['ORBIT_EVAL_TOKEN'])
})

it.each(['0', '9', '1.5', 'four', ''])('refuses the pool size "%s"', (size) => {
  expect(() => poolKeysOf(accounts('ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_TOKEN_2'), { ORBIT_EVAL_POOL_SIZE: size })).toThrow('must be a whole number from 1 to 8')
})

it('refuses a pool size that the file cannot fill, and a file without the first account', () => {
  expect(() => poolKeysOf(accounts('ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_TOKEN_2'), { ORBIT_EVAL_POOL_SIZE: '3' })).toThrow('holds 2 pool accounts')
  expect(() => poolKeysOf(accounts('ORBIT_EVAL_TOKEN_2'), {})).toThrow('requires the account ORBIT_EVAL_TOKEN')
})

it('lends each account to one holder, and hands a released account to the oldest waiter', async () => {
  const pool = createAccountPool(['a', 'b'])
  const [first, second] = [await pool.acquire(), await pool.acquire()]
  expect([first, second].toSorted()).toEqual(['a', 'b'])
  const order = []
  const waiters = [pool.acquire().then((key) => order.push(['one', key])), pool.acquire().then((key) => order.push(['two', key]))]
  await settle()
  expect(order).toEqual([])
  pool.release(first)
  await settle()
  expect(order).toEqual([['one', first]])
  pool.release(second)
  await waiters[1]
  expect(order).toEqual([['one', first], ['two', second]])
})

it('never lends an account twice, also when a holder releases it twice', async () => {
  const pool = createAccountPool(['a', 'b'])
  const mine = await pool.acquire()
  const other = await pool.acquire()
  pool.release(mine)
  pool.release(mine)
  const again = await pool.acquire()
  expect(again).toBe(mine)
  let third = null
  pool.acquire().then((key) => { third = key })
  await settle()
  expect(third).toBeNull()
  pool.release(other)
  await settle()
  expect(third).toBe(other)
})

it('releases the account when the leased work throws', async () => {
  const pool = createAccountPool(['a'])
  await expect(pool.lease(async () => { throw new Error('reset failed') })).rejects.toThrow('reset failed')
  await expect(pool.lease(async (key) => key)).resolves.toBe('a')
})

it('holds at most one attempt on each account while many attempts run together', async () => {
  const pool = createAccountPool(['a', 'b', 'c'])
  const running = new Map()
  let peak = 0
  const attempts = await Promise.allSettled(Array.from({ length: 30 }, (_, index) => pool.lease(async (key) => {
    running.set(key, (running.get(key) ?? 0) + 1)
    peak = Math.max(peak, [...running.values()].reduce((sum, count) => sum + count, 0))
    expect(running.get(key)).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, index % 3))
    if (index % 7 === 0) { running.set(key, 0); throw new Error('attempt failed') }
    running.set(key, 0)
  })))
  expect(attempts.filter((attempt) => attempt.status === 'rejected').map((attempt) => attempt.reason.message)).toEqual(Array(5).fill('attempt failed'))
  expect(peak).toBe(3)
})

it('stops waiting for an account after the wait limit and keeps the pool whole', async () => {
  const pool = createAccountPool(['a'], { waitMs: 20 })
  const held = await pool.acquire()
  await expect(pool.acquire()).rejects.toThrow('No eval account became free within 0 seconds')
  pool.release(held)
  await expect(pool.acquire()).resolves.toBe('a')
})

// Producer: orbit-api ConfigController.GetConfig returns each flag of the account under features.
const poolKeys = ['ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_TOKEN_2', 'ORBIT_EVAL_TOKEN_3']
function offlinePool() {
  const directory = mkdtempSync(join(tmpdir(), 'astra-pool-'))
  directories.push(directory)
  const path = join(directory, 'accounts.json')
  writeFileSync(path, JSON.stringify(Object.fromEntries(poolKeys.map((key) => [key, { refreshToken: `refresh-${key}`, habitId: `water-${key}`, secondHabitId: `walk-${key}` }]))), { mode: 0o600 })
  vi.stubEnv('ORBIT_EVAL_CREDENTIALS_FILE', path)
  vi.stubEnv('ORBIT_EVAL_BASE_URL', 'https://orbit-api-staging-uqu2.onrender.com')
  vi.stubEnv('ORBIT_EVAL_HOLD_DIR', directory)
  const refreshed = []
  vi.stubGlobal('fetch', async (url, options) => {
    const path = new URL(url).pathname
    if (path === '/health') return Response.json({ status: 'Healthy', commit: apiCommit, checks: [] })
    if (path === '/api/auth/refresh') {
      const key = JSON.parse(options.body).refreshToken.replace('refresh-', '')
      refreshed.push(key)
      return Response.json({ token: `token-${key}`, refreshToken: `refresh-${key}` })
    }
    return Response.json({ features: { astra_eval_unmetered: { enabled: true }, astra_eval_trace: { enabled: true }, ai_change_plan: { enabled: false } } })
  })
  return refreshed
}

const attempt = (id) => ({ metadata: { id, mustPass: true, fixture: 'pro', locale: 'en', platform: 'web' },
  vars: { credentialKey: 'ORBIT_EVAL_TOKEN', rubric: '', core: { expected: {} } } })

// promptfoo runs the attempt on the test object that beforeEach returns.
const prepare = async (test) => (await beforeAttempt({ test })).test

it('checks each pool account once before a run, and runs each attempt in an account of its own', async () => {
  const refreshed = offlinePool()
  const attempts = Array.from({ length: 12 }, (_, index) => attempt(`case-${index}`))
  await beforeRun({ suite: { tests: [attempts[0]] } })
  expect(refreshed.toSorted()).toEqual(poolKeys)
  const running = new Map()
  const used = new Set()
  resetFixture.mockImplementation(async (test) => {
    const key = test.vars.credentialKey
    expect(running.get(key) ?? 0).toBe(0)
    running.set(key, 1)
    await new Promise((resolve) => setTimeout(resolve, 5))
    running.set(key, 0)
    used.add(key)
    test.vars.fixtureEvidence = { habits: [{ id: `habit-${key}` }] }
  })
  const results = await Promise.all(attempts.map(async (planned) => {
    const test = await prepare(planned)
    expect(test.vars.preconditionFailure).toBeUndefined()
    expect(test.vars.core.records.water).toBe(`water-${test.vars.credentialKey}`)
    expect(test.vars.core.baseline).toEqual([{ id: `habit-${test.vars.credentialKey}` }])
    await new Promise((resolve) => setTimeout(resolve, 10))
    const key = test.vars.credentialKey
    afterEachAttempt({ test, result: { id: test.metadata.id } })
    return key
  }))
  expect([...used].toSorted()).toEqual(poolKeys)
  expect(results).toHaveLength(12)
})

it('gives each repeat of a case its own copy of the case state', async () => {
  offlinePool()
  const shared = attempt('case')
  await beforeRun({ suite: { tests: [shared] } })
  resetFixture.mockImplementation(async (test) => { test.vars.fixtureEvidence = { habits: [{ id: `habit-${test.vars.credentialKey}` }] } })
  const repeats = []
  for (const planned of [0, 1, 2].map(() => ({ ...shared, vars: { ...shared.vars } }))) repeats.push(await prepare(planned))
  expect(repeats.map((test) => test.vars.core.baseline[0].id).toSorted()).toEqual(poolKeys.map((key) => `habit-${key}`))
  expect(shared.vars.core).toEqual({ expected: {} })
  for (const test of repeats) afterEachAttempt({ test, result: {} })
})

it('leases a different account to each repeat of one case when promptfoo gives the repeats one test object', async () => {
  offlinePool()
  const shared = attempt('case')
  await beforeRun({ suite: { tests: [shared] } })
  resetFixture.mockImplementation(async (test) => { test.vars.fixtureEvidence = { habits: [{ id: `habit-${test.vars.credentialKey}` }] } })
  const repeats = await Promise.all([0, 1, 2].map(() => prepare(shared)))
  expect(repeats.map((test) => test.vars.credentialKey).toSorted()).toEqual(poolKeys)
  expect(repeats.map((test) => test.vars.core.baseline[0].id).toSorted()).toEqual(poolKeys.map((key) => `habit-${key}`))
  expect(shared.vars.credentialKey).toBe('ORBIT_EVAL_TOKEN')
  expect(shared.vars.fixtureEvidence).toBeUndefined()
  for (const test of repeats) afterEachAttempt({ test, result: {} })
  const next = await prepare(shared)
  expect(poolKeys).toContain(next.vars.credentialKey)
  afterEachAttempt({ test: next, result: {} })
})

it('releases the account of an attempt whose reset fails', async () => {
  offlinePool()
  vi.stubEnv('ORBIT_EVAL_POOL_SIZE', '1')
  const test = attempt('case')
  await beforeRun({ suite: { tests: [test] } })
  resetFixture.mockRejectedValueOnce(new Error('reset unavailable'))
  const failed = await prepare(attempt('failing'))
  expect(failed.vars.preconditionFailure).toBe('reset unavailable')
  afterEachAttempt({ test: failed, result: {} })
  resetFixture.mockImplementationOnce(async (next) => { next.vars.fixtureEvidence = { habits: [] } })
  const next = await prepare(attempt('next'))
  expect(next.vars.preconditionFailure).toBeUndefined()
  expect(next.vars.credentialKey).toBe('ORBIT_EVAL_TOKEN')
  afterEachAttempt({ test: next, result: {} })
})

it('records the habits of several accounts in the private file one update at a time', async () => {
  offlinePool()
  await Promise.all(poolKeys.map((key, index) => updateCredentials(async (file) => {
    await new Promise((resolve) => setTimeout(resolve, 5 - index))
    file[key].recorded = index
  })))
  expect(poolKeys.map((key) => readCredentials()[key].recorded)).toEqual([0, 1, 2])
})
