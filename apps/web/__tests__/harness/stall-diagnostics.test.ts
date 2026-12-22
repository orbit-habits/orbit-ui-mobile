import { execFile } from 'node:child_process'
import { cp, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, expect, it } from 'vitest'

const execute = promisify(execFile)
const directories: string[] = []
const webRoot = path.resolve(import.meta.dirname, '../..')
const repositoryRoot = path.resolve(webRoot, '../..')

async function runFixture(source: string, environment?: string, reporterOverride = false, phaseTimeoutMs = 2000, blockingHook?: string, testOptions: Record<string, unknown> = {}) {
  const directory = await mkdtemp(path.join(webRoot, '.tmp-vitest-stall-'))
  directories.push(directory)
  await writeFile(path.join(directory, 'stalled.test.ts'), source)
  await writeFile(path.join(directory, 'environment.mjs'), `export default {
    name: 'stalled-environment', viteEnvironment: 'ssr',
    setup() { return { teardown() { return new Promise(() => {}) } } }
  }`)
  await writeFile(path.join(directory, 'slow-environment.mjs'), `export default {
    name: 'slow-environment', viteEnvironment: 'ssr',
    setup() { return { teardown() { return new Promise((resolve) => setTimeout(resolve, 6000)) } } }
  }`)
  await writeFile(path.join(directory, 'blocking-reporter.mjs'), `export default class {
    ${blockingHook}() { const until = Date.now() + ${phaseTimeoutMs + 1000}; while (Date.now() < until) {} }
  }`)
  const reporters = blockingHook ? { reporters: ['default', './blocking-reporter.mjs'] } : {}
  await writeFile(path.join(directory, 'vitest.config.mts'), `
    import webConfig from ${JSON.stringify(path.join(webRoot, 'vitest.config.ts'))}
    import { createStallDiagnostics } from ${JSON.stringify(path.join(webRoot, 'vitest/stall-diagnostics.ts'))}
    const diagnostics = createStallDiagnostics(${phaseTimeoutMs})
    export default {
      ...webConfig,
      test: {
        ...webConfig.test, root: ${JSON.stringify(directory)}, projects: undefined,
        name: 'chromium', include: ['*.test.ts'], setupFiles: [], maxWorkers: 1,
        environment: ${JSON.stringify(environment ?? 'node')},
        testTimeout: 5000, hookTimeout: 5000, ...diagnostics, ...${JSON.stringify(reporters)}, ...${JSON.stringify(testOptions)},
      }
    }
  `)
  try {
    const result = await execute(process.execPath, [
      path.join(repositoryRoot, 'node_modules/vitest/vitest.mjs'),
      'run', '--config', path.join(directory, 'vitest.config.mts'),
      ...(reporterOverride ? ['--reporter=dot'] : []),
    ], { cwd: directory, timeout: 25_000, maxBuffer: 1024 * 1024 })
    return { code: 0, output: result.stdout + result.stderr, killed: false }
  } catch (cause) {
    const failure = cause as Error & { code: number | string; stdout: string; stderr: string; killed: boolean }
    return { code: failure.code, output: failure.stdout + failure.stderr, killed: failure.killed }
  }
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

it('loads the web config through tsx for tooling without starting a worker', async () => {
  const result = await execute(process.execPath, [
    '--import', 'tsx', '--input-type=module', '-e',
    `import config from './apps/web/vitest.config.ts';
      if ((config.default ?? config).test.pool.name !== 'bounded-forks') process.exitCode = 1`,
  ], { cwd: repositoryRoot, timeout: 10_000 }).catch((failure: { stdout: string; stderr: string }) => {
    throw new Error(failure.stdout + failure.stderr)
  })
  expect(result.stderr).toBe('')
}, 15_000)

it('type-checks the config and its harness without the Docker-excluded tests', async () => {
  const directory = await mkdtemp(path.join(webRoot, '.tmp-vitest-stall-'))
  directories.push(directory)
  for (const entry of await readdir(webRoot)) {
    if (entry === 'vitest.config.ts' || entry === 'vitest') {
      await cp(path.join(webRoot, entry), path.join(directory, entry), { recursive: true })
    }
  }
  const result = await execute(process.execPath, [
    path.join(repositoryRoot, 'node_modules/typescript/bin/tsc'),
    '--ignoreConfig', '--noEmit', '--skipLibCheck', '--module', 'esnext',
    '--moduleResolution', 'bundler', '--target', 'es2022', '--esModuleInterop',
    path.join(directory, 'vitest.config.ts'),
  ], { cwd: directory, timeout: 20_000 }).catch((failure: { stdout: string; stderr: string }) => {
    throw new Error(failure.stdout + failure.stderr)
  })
  expect(result.stdout).toBe('')
}, 25_000)

it('bounds a module import stall and names its unfinished phase', async () => {
  const result = await runFixture(`import { it } from 'vitest'
    await new Promise(() => {})
    it('never collected', () => {})`)
  expect(result.killed).toBe(false)
  expect(result.code).toBe(1)
  expect(result.output).toContain('stalled.test.ts')
  expect(result.output).toContain('module import')
  expect(result.output).toContain('unfinished')
}, 15_000)

for (const phase of ['beforeAll', 'afterAll', 'beforeEach', 'afterEach']) {
  it(`bounds a pending ${phase} hook and names it even with a reporter override`, async () => {
    const result = await runFixture(`import { it, ${phase} } from 'vitest'
      ${phase}(async () => { await new Promise(() => {}) })
      it('hook owner', () => {})`, undefined, true)
    expect(result.killed).toBe(false)
    expect(result.code).toBe(1)
    expect(result.output).toContain('stalled.test.ts')
    expect(result.output).toContain(`> ${phase}`)
    expect(result.output).toContain('unfinished')
  }, 15_000)
}

it('bounds a pending test body independently of fake timers', async () => {
  const result = await runFixture(`import { it, vi } from 'vitest'
    it('pending body', async () => { vi.useFakeTimers(); await new Promise(() => {}) })`)
  expect(result.killed).toBe(false)
  expect(result.code).toBe(1)
  expect(result.output).toContain('stalled.test.ts > test body: pending body')
  expect(result.output).toContain('unfinished')
}, 15_000)

it('fails when tests pass but environment teardown never settles', async () => {
  const result = await runFixture(`import { it } from 'vitest'
    it('passed before teardown', () => {})`, './environment.mjs')
  expect(result.killed).toBe(false)
  expect(result.code).toBe(1)
  expect(result.output).toContain('stalled.test.ts > teardown')
  expect(result.output).toContain('unfinished after 10000ms')
  expect(result.output).toMatch(/still running: .* > teardown \(\d{4,}ms elapsed\)/)
  expect(result.output).toMatch(/unfinished after 10000ms: .* > teardown \(\d{5,}ms elapsed\)/)
  expect(result.output).toContain('1 passed')
}, 30_000)

it('passes a teardown that settles after 6 s and prints how long the worker took to stop', async () => {
  const result = await runFixture(`import { it } from 'vitest'
    it('passed before a slow teardown', () => {})`, './slow-environment.mjs')
  expect(result.killed).toBe(false)
  expect(result.output).not.toContain('unfinished')
  expect(result.output).toContain('1 passed')
  expect(result.code).toBe(0)
  expect(result.output).toMatch(/stopped: \[chromium\] .*stalled\.test\.ts > teardown \([6-9]\d{3}ms elapsed\)/)
}, 30_000)

it('lets completed files exit green without an unfinished phase', async () => {
  const result = await runFixture(`import { it, expect } from 'vitest'
    it('completes', () => { expect(2 + 2).toBe(4) })`)
  expect(result.killed).toBe(false)
  expect(result.code).toBe(0)
  expect(result.output).toContain('1 passed')
  expect(result.output).not.toContain('unfinished')
}, 15_000)

it('names a test body even when its event loop is blocked', async () => {
  const result = await runFixture(`import { it } from 'vitest'
    it('blocked body', () => { while (true) {} })`)
  expect(result.killed).toBe(false)
  expect(result.code).toBe(1)
  expect(result.output).toContain('stalled.test.ts > test body: blocked body')
  expect(result.output).toContain('unfinished')
}, 15_000)

it('takes the worker shutdown budget from teardownTimeout and not from the phase budget', async () => {
  const result = await runFixture(`import { it } from 'vitest'
    it('passed before shutdown', () => {})`, './environment.mjs', false, 300_000, undefined, { teardownTimeout: 3000 })
  expect(result.killed).toBe(false)
  expect(result.code).toBe(1)
  expect(result.output).toContain('stalled.test.ts > teardown')
  expect(result.output).toContain('unfinished after 3000ms')
}, 15_000)

for (const blockingHook of ['onTestModuleEnd', 'onTestRunEnd']) {
  it(`lets a worker exit green while ${blockingHook} blocks the main thread past the deadline`, async () => {
    const result = await runFixture(`import { it } from 'vitest'
      it('passed before a busy main thread', () => {})`, undefined, false, 1000, blockingHook)
    expect(result.killed).toBe(false)
    expect(result.output).not.toContain('unfinished')
    expect(result.output).toContain('1 passed')
    expect(result.code).toBe(0)
  }, 15_000)
}

it('never reports a warning or failure before the full monotonic deadline across sub-millisecond phase boundaries', async () => {
  const directory = await mkdtemp(path.join(webRoot, '.tmp-vitest-stall-'))
  directories.push(directory)
  await writeFile(path.join(directory, 'environment.mjs'), `export default {
    name: 'stalled-environment', viteEnvironment: 'ssr',
    setup() { return { teardown() { return new Promise(() => {}) } } }
  }`)
  const sampleCount = 20
  for (let index = 0; index < sampleCount; index += 1) {
    await writeFile(path.join(directory, `stalled-${String(index).padStart(2, '0')}.test.ts`), `import { it } from 'vitest'
      it('passed before teardown', () => {})`)
  }
  await writeFile(path.join(directory, 'vitest.config.mts'), `
    import { ChildProcess } from 'node:child_process'
    import webConfig from ${JSON.stringify(path.join(webRoot, 'vitest.config.ts'))}
    import { createStallDiagnostics } from ${JSON.stringify(path.join(webRoot, 'vitest/stall-diagnostics.ts'))}
    setInterval(() => {}, 1).unref()
    let finishedCount = 0
    const originalEmit = ChildProcess.prototype.emit
    ChildProcess.prototype.emit = function submillisecondAlignedEmit(event: string, message: unknown, ...rest: unknown[]) {
      if (event === 'message' && typeof message === 'object' && message !== null && 'type' in message && message.type === 'testfileFinished') {
        const fraction = ((finishedCount % ${sampleCount}) + 0.5) / ${sampleCount}
        finishedCount += 1
        let target = Math.floor(performance.now()) + fraction
        if (target <= performance.now()) target += 1
        while (performance.now() < target) {}
      }
      return originalEmit.call(this, event, message, ...rest)
    }
    const diagnostics = createStallDiagnostics(2000)
    export default {
      ...webConfig,
      test: {
        ...webConfig.test, root: ${JSON.stringify(directory)}, projects: undefined,
        name: 'chromium', include: ['*.test.ts'], setupFiles: [], maxWorkers: 4,
        environment: './environment.mjs', teardownTimeout: 1200,
        testTimeout: 5000, hookTimeout: 5000, ...diagnostics,
      }
    }
  `)
  const failure = await execute(process.execPath, [
    path.join(repositoryRoot, 'node_modules/vitest/vitest.mjs'),
    'run', '--config', path.join(directory, 'vitest.config.mts'),
  ], { cwd: directory, timeout: 25_000, maxBuffer: 1024 * 1024 }).then(
    (result) => ({ code: 0 as number | string, output: `${result.stdout}\n${result.stderr}` }),
    (cause: Error & { code: number | string; stdout: string; stderr: string }) => ({ code: cause.code, output: `${cause.stdout}\n${cause.stderr}` }),
  )
  expect(failure.code).toBe(1)
  const lines = failure.output.split(/\r?\n/)
  const stillRunning = lines.filter((line) => line.startsWith('[vitest phase] still running:'))
  const unfinished = lines.filter((line) => line.startsWith('[vitest phase] unfinished after 1200ms:'))
  expect(stillRunning).toHaveLength(sampleCount)
  expect(unfinished).toHaveLength(sampleCount)
  for (const line of stillRunning) {
    expect(line).toMatch(/still running: .* > teardown \(\d{4,}ms elapsed\)/)
    const elapsedMs = Number(/\((\d+)ms elapsed\)/.exec(line)?.[1])
    expect(elapsedMs).toBeGreaterThanOrEqual(1000)
  }
  for (const line of unfinished) {
    expect(line).toMatch(/unfinished after 1200ms: .* > teardown \(\d{4,}ms elapsed\)/)
    const elapsedMs = Number(/\((\d+)ms elapsed\)/.exec(line)?.[1])
    expect(elapsedMs).toBeGreaterThanOrEqual(1200)
  }
}, 30_000)
