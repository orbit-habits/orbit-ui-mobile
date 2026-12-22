import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const repository = join(dirname(fileURLToPath(import.meta.url)), "..")
const web = join(repository, "apps", "web")
const vitest = join(repository, "node_modules", "vitest", "vitest.mjs")
const SAMPLE_COUNT = 20

test("Vitest stall diagnostics wait the full monotonic phase and teardown deadlines across sub-millisecond boundaries", () => {
  const directory = mkdtempSync(join(web, ".tmp-vitest-stall-"))
  try {
    writeFileSync(
      join(directory, "environment.mjs"),
      `export default {
        name: "stalled-environment",
        viteEnvironment: "ssr",
        setup() { return { teardown() { return new Promise(() => {}) } } }
      }\n`,
    )
    for (let index = 0; index < SAMPLE_COUNT; index += 1) {
      writeFileSync(
        join(directory, `stalled-${String(index).padStart(2, "0")}.test.ts`),
        `import { it } from "vitest"\nit("passed before teardown", () => {})\n`,
      )
    }
    writeFileSync(
      join(directory, "vitest.config.mts"),
      `import { ChildProcess } from "node:child_process"
import webConfig from ${JSON.stringify(join(web, "vitest.config.ts"))}
import { createStallDiagnostics } from ${JSON.stringify(join(web, "vitest", "stall-diagnostics.ts"))}

setInterval(() => {}, 1).unref()
let finishedCount = 0
const originalEmit = ChildProcess.prototype.emit
ChildProcess.prototype.emit = function submillisecondAlignedEmit(event, message, ...rest) {
  if (event === "message" && message && typeof message === "object" && message.type === "testfileFinished") {
    const fraction = ((finishedCount % ${SAMPLE_COUNT}) + 0.5) / ${SAMPLE_COUNT}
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
    ...webConfig.test,
    root: ${JSON.stringify(directory)},
    projects: undefined,
    name: "chromium",
    include: ["*.test.ts"],
    setupFiles: [],
    maxWorkers: 4,
    environment: "./environment.mjs",
    teardownTimeout: 1200,
    testTimeout: 5000,
    hookTimeout: 5000,
    ...diagnostics,
  },
}\n`,
    )
    const result = spawnSync(process.execPath, [vitest, "run", "--config", join(directory, "vitest.config.mts")], {
      cwd: directory,
      encoding: "utf8",
      timeout: 30_000,
    })
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`)
    const lines = `${result.stdout}\n${result.stderr}`.split("\n")
    const stillRunning = lines.filter((line) => line.includes("[vitest phase] still running:"))
    const unfinished = lines.filter((line) => line.includes("[vitest phase] unfinished after 1200ms:"))
    assert.equal(stillRunning.length, SAMPLE_COUNT, lines.join("\n"))
    assert.equal(unfinished.length, SAMPLE_COUNT, lines.join("\n"))
    for (const line of stillRunning) {
      assert.match(line, /still running: .* > teardown \(\d{4,}ms elapsed\)/)
      const elapsedMs = Number(/\((\d+)ms elapsed\)/.exec(line)?.[1])
      assert.ok(elapsedMs >= 1000, `warning fired before 1000ms monotonic elapsed: ${line}`)
    }
    for (const line of unfinished) {
      const elapsedMs = Number(/\((\d+)ms elapsed\)/.exec(line)?.[1])
      assert.ok(elapsedMs >= 1200, `teardown timeout fired before 1200ms monotonic elapsed: ${line}`)
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
