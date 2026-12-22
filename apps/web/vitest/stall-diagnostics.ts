import path from 'node:path'
import { createRequire } from 'node:module'
import type { PoolOptions, PoolRunnerInitializer, WorkerRequest, WorkerResponse } from 'vitest/node'

const requireVitest = createRequire(import.meta.url)
const HEARTBEAT_MS = 100

function createPoolWorker(options: PoolOptions, timeoutMs: number) {
  const { ForksPoolWorker } = requireVitest('vitest/node') as typeof import('vitest/node')
  class BoundedFork extends ForksPoolWorker {
    readonly name = 'bounded-forks'
    private files: string[] = []
    private phase = 'worker startup'
    private phaseStartedAt = performance.now()
    private readonly timers = new Set<ReturnType<typeof setTimeout>>()
    private heartbeat?: ReturnType<typeof setInterval>
    private blockedMs = 0
    private stopping = false
    private failed = false
    private generation = 0
    private readonly listeners = {
      error: new Set<(message: unknown) => void>(),
      message: new Set<(message: unknown) => void>(),
    }

    constructor(private readonly options: PoolOptions, private readonly timeoutMs: number) {
      super(options)
    }

    override async start(): Promise<void> {
      await super.start()
      let beat = performance.now()
      this.heartbeat = setInterval(() => {
        const now = performance.now()
        if (now - beat > 2 * HEARTBEAT_MS) this.blockedMs += now - beat - HEARTBEAT_MS
        beat = now
      }, HEARTBEAT_MS).unref()
      super.on('message', (message: unknown) => {
        if (typeof message === 'object' && message !== null && 'orbitPhase' in message
          && typeof message.orbitPhase === 'string') this.update(message.orbitPhase)
        else if (typeof message === 'object' && message !== null && '__vitest_worker_response__' in message && 'type' in message
          && (message.type === 'testfileFinished' || message.type === 'stopped')) {
          // WHY: a stop that passes prints no other line, and Chromium runs one file at a time, so this adds one line for each file. https://github.com/thomasluizon/orbit-tickets/issues/2634
          if (message.type === 'stopped' && this.options.project.name === 'chromium') this.options.project.vitest.logger.log(this.describe('stopped'))
          this.clearTimers()
        }
      })
    }

    override on(event: string, callback: (message: unknown) => void): void {
      if (event === 'error' || event === 'message') this.listeners[event].add(callback)
      super.on(event, callback)
    }

    override off(event: string, callback: (message: unknown) => void): void {
      if (event === 'error' || event === 'message') this.listeners[event].delete(callback)
      super.off(event, callback)
    }

    override send(message: WorkerRequest): void {
      if (message.type === 'run' || message.type === 'collect') {
        this.files = message.context.files.map((file) => file.filepath)
        this.update('module import (including setup files)')
      } else if (message.type === 'stop') {
        this.stopping = true
        this.update('teardown')
      }
      super.send(message)
    }

    private update(phase: string): void {
      if (this.failed) return
      this.clearTimers()
      this.phase = phase
      this.phaseStartedAt = performance.now()
      this.expire(Math.min(10_000, this.timeoutMs / 2), () => {
        this.options.project.vitest.logger.error(this.describe('still running'))
      })
      const timeoutMs = this.stopping ? this.options.project.config.teardownTimeout : this.timeoutMs
      this.expire(timeoutMs, () => this.fail(timeoutMs))
    }

    // WHY: an expired timer runs before the poll phase reads a queued worker reply, and libuv truncates timer deadlines to integer milliseconds so setTimeout can wake up sub-millisecond early relative to performance.now(). https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick https://nodejs.org/api/timers.html#settimeoutcallback-delay-args
    private expire(delayMs: number, callback: () => void, generation = this.generation): void {
      const armedAt = performance.now()
      const blockedAtArm = this.blockedMs
      const timer = setTimeout(() => {
        this.timers.delete(timer)
        setImmediate(() => {
          if (generation !== this.generation || this.failed) return
          const blockedMs = this.blockedMs - blockedAtArm
          const remainingMs = Math.max(blockedMs, delayMs - (performance.now() - armedAt))
          if (remainingMs > 0) this.expire(remainingMs, callback, generation)
          else callback()
        })
      }, Math.ceil(delayMs)).unref()
      this.timers.add(timer)
    }

    private describe(status: string): string {
      const elapsedMs = Math.round(performance.now() - this.phaseStartedAt)
      return `[vitest phase] ${status}: [${this.options.project.name}] ${this.files.join(', ')} > ${this.phase} (${elapsedMs}ms elapsed)`
    }

    private fail(timeoutMs: number): void {
      this.failed = true
      process.exitCode = 1
      this.clearTimers()
      const error = new Error(this.describe(`unfinished after ${timeoutMs}ms`))
      this.options.project.vitest.logger.error(error.message)
      if (this.stopping) {
        const response: WorkerResponse = { __vitest_worker_response__: true, type: 'stopped', error }
        for (const listener of this.listeners.message) listener(response)
      } else {
        for (const listener of this.listeners.error) listener(error)
      }
    }

    private clearTimers(): void {
      this.generation += 1
      for (const timer of this.timers) clearTimeout(timer)
      this.timers.clear()
    }

    override async stop(): Promise<void> {
      try {
        await super.stop()
      } finally {
        this.clearTimers()
        clearInterval(this.heartbeat)
      }
    }
  }
  return new BoundedFork(options, timeoutMs)
}

export function createStallDiagnostics(timeoutMs = 300_000): { pool: PoolRunnerInitializer; runner: string } {
  return {
    pool: { name: 'bounded-forks', createPoolWorker: (options) => createPoolWorker(options, timeoutMs) },
    runner: path.resolve(import.meta.dirname, 'phase-runner.ts'),
  }
}
