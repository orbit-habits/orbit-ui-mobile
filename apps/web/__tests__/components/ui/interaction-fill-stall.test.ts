import { describe, expect, it, vi } from 'vitest'
import { ACTION_TIMEOUT_MS, runAction } from '@/e2e/layout/interaction-fill-states'
import vitestConfig from '@/vitest.config'

const MEASURED_RUNNER_STALL_MS = 2500
const VITEST_CASE_TIMEOUT_MS = 15_000
const FAILED_CASE_CONTEXT = '/r/invalid, 412px, en, control 0, button[Talk to Orbit] hover'

describe('interaction fill stall budget', () => {
  it('keeps ACTION_TIMEOUT_MS at least 4x a 2500 ms runner stall and below the 15000 ms case timeout', () => {
    const configuredCaseTimeout = vitestConfig.test?.testTimeout
    expect(configuredCaseTimeout).toBeTypeOf('number')
    expect(ACTION_TIMEOUT_MS).toBeGreaterThanOrEqual(4 * MEASURED_RUNNER_STALL_MS)
    expect(ACTION_TIMEOUT_MS).toBeLessThan(configuredCaseTimeout!)
    expect(ACTION_TIMEOUT_MS).toBeLessThan(VITEST_CASE_TIMEOUT_MS)
  })

  it('resolves an action step that stalls for 2500 ms and clears its deadline timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const outcome = runAction(
        FAILED_CASE_CONTEXT,
        'measure paint',
        () => new Promise<string>((resolve) => {
          setTimeout(() => { resolve('clear') }, MEASURED_RUNNER_STALL_MS)
        }),
      ).then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }))

      await vi.advanceTimersByTimeAsync(MEASURED_RUNNER_STALL_MS)
      expect(await outcome).toEqual({ ok: true, value: 'clear' })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects a step that never settles with the context and step name before the case timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const outcome = runAction(
        FAILED_CASE_CONTEXT,
        'measure paint',
        () => new Promise<never>(() => undefined),
      ).then(() => 'settled', (error: unknown) => error)

      await vi.advanceTimersByTimeAsync(ACTION_TIMEOUT_MS - 1)
      await expect(Promise.race([outcome, Promise.resolve('pending')])).resolves.toBe('pending')

      await vi.advanceTimersByTimeAsync(1)
      const failure = await outcome
      expect(failure).toBeInstanceOf(Error)
      if (!(failure instanceof Error)) throw new Error('Expected Error rejection')
      expect(failure.message).toBe(`${FAILED_CASE_CONTEXT} measure paint: action exceeded ${ACTION_TIMEOUT_MS}ms`)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('retries a timed-out read once when retryRead is enabled and fails with the step name if the retry also hangs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let attempts = 0
      const recovered = runAction(
        FAILED_CASE_CONTEXT,
        'read active control',
        () => {
          attempts += 1
          return attempts === 1 ? new Promise<boolean>(() => undefined) : Promise.resolve(true)
        },
        true,
      ).then((value) => value, (error: unknown) => error)

      await vi.advanceTimersByTimeAsync(ACTION_TIMEOUT_MS)
      expect(await recovered).toBe(true)
      expect(attempts).toBe(2)
      expect(vi.getTimerCount()).toBe(0)

      let hungAttempts = 0
      const exhausted = runAction(
        FAILED_CASE_CONTEXT,
        'read active control',
        () => {
          hungAttempts += 1
          return new Promise<boolean>(() => undefined)
        },
        true,
      ).then(() => 'settled', (error: unknown) => error)

      await vi.advanceTimersByTimeAsync(ACTION_TIMEOUT_MS * 2 - 1)
      await expect(Promise.race([exhausted, Promise.resolve('pending')])).resolves.toBe('pending')

      await vi.advanceTimersByTimeAsync(1)
      const failure = await exhausted
      expect(failure).toBeInstanceOf(Error)
      if (!(failure instanceof Error)) throw new Error('Expected Error rejection')
      expect(failure.message).toBe(`${FAILED_CASE_CONTEXT} read active control: action exceeded ${ACTION_TIMEOUT_MS}ms`)
      expect(hungAttempts).toBe(2)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
