import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { pathToFileURL } from "node:url"
import { webVitest } from "./web-vitest.mjs"

const CASE_NAME =
  "never reports a warning or failure before the full monotonic deadline across sub-millisecond phase boundaries"

test("Web jsdom 1 stall-diagnostics deadline test counts each timed-out worker once when an earlier worker fails teardown before the run ends", () => {
  const vitest = webVitest()
  const listed = vitest(["list", "--filesOnly", "--project=jsdom", "--shard=1/2"], {
    ...process.env,
    CI: "true",
    GITHUB_ACTIONS: "true",
    FORCE_COLOR: "0",
  })
  assert.equal(listed.status, 0, listed.output)
  assert.match(listed.output, /\[jsdom\] __tests__\/harness\/stall-diagnostics\.test\.ts\b/)

  const scratch = mkdtempSync(join(tmpdir(), "orbit-jsdom1-stall-guard-"))
  try {
    const firstWorkerMarker = join(scratch, "first-worker")
    const preload = join(scratch, "stagger-fixture-workers.mjs")
    writeFileSync(
      preload,
      `import { openSync, closeSync } from "node:fs"
if (process.send && process.cwd().includes(".tmp-vitest-stall-")) {
  let delayMs = 260
  try {
    closeSync(openSync(${JSON.stringify(firstWorkerMarker)}, "wx"))
    delayMs = 0
  } catch {
    // WHY: every worker after the first waits so wave 1 worker 1 hits its 1200 ms teardown failure before wave 5 finishes, matching GitHub Actions run 51036484117. https://github.com/orbit-habits/orbit-tickets/issues/3062
  }
  if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs))
}\n`,
    )
    const { NODE_TEST_CONTEXT: _ignored, ...baseEnv } = process.env
    const nodeOptions = [baseEnv.NODE_OPTIONS, `--import=${pathToFileURL(preload).href}`].filter(Boolean).join(" ")
    const result = vitest(["run", "--project=jsdom", "__tests__/harness/stall-diagnostics.test.ts", "-t", CASE_NAME], {
      ...baseEnv,
      CI: "true",
      GITHUB_ACTIONS: "true",
      FORCE_COLOR: "1",
      NODE_OPTIONS: nodeOptions,
    })
    assert.equal(result.status, 0, result.output)
    assert.match(result.output, /\bTests\s+1 passed\b/)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})
