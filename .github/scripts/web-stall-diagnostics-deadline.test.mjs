import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { stripVTControlCharacters } from "node:util"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const web = join(root, "apps", "web")
const vitest = join(root, "node_modules", ".bin", "vitest")
const CASE_NAME =
  "never reports a warning or failure before the full monotonic deadline across sub-millisecond phase boundaries"

test("Web jsdom 1 stall-diagnostics deadline test counts each timed-out worker once when an earlier worker fails teardown before the run ends", () => {
  const listed = spawnSync(vitest, ["list", "--filesOnly", "--project=jsdom", "--shard=1/2"], {
    cwd: web,
    encoding: "utf8",
    timeout: 30_000,
    env: { ...process.env, CI: "true", GITHUB_ACTIONS: "true", FORCE_COLOR: "0" },
  })
  assert.equal(listed.status, 0, `${listed.stdout}\n${listed.stderr}`)
  assert.match(listed.stdout, /\[jsdom\] __tests__\/harness\/stall-diagnostics\.test\.ts\b/)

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
    const result = spawnSync(
      vitest,
      ["run", "--project=jsdom", "__tests__/harness/stall-diagnostics.test.ts", "-t", CASE_NAME],
      {
        cwd: web,
        encoding: "utf8",
        timeout: 60_000,
        env: {
          ...baseEnv,
          CI: "true",
          GITHUB_ACTIONS: "true",
          FORCE_COLOR: "1",
          NODE_OPTIONS: nodeOptions,
        },
      },
    )
    const combined = stripVTControlCharacters(`${result.stdout}\n${result.stderr}`)
    assert.equal(result.status, 0, combined)
    assert.match(combined, /\bTests\s+1 passed\b/)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})
