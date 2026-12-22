import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const scripts = dirname(fileURLToPath(import.meta.url))
const web = resolve(scripts, "../../apps/web")

// A machine that runs other Vitest suites at once starts each Vitest a long time late. The old guard stopped `vitest list`
// at 30 s and `vitest run` at 60 s, so it failed there with a healthy stall-diagnostics result. https://github.com/orbit-habits/orbit-tickets/issues/3069
const LATE_START_MS = { list: 31_000, run: 61_000 }

test("the stall-diagnostics deadline guard passes when each of its Vitest runs starts later than a fixed limit", () => {
  const scratch = mkdtempSync(join(tmpdir(), "orbit-loaded-vitest-"))
  try {
    const preload = join(scratch, "late-vitest-start.mjs")
    writeFileSync(
      preload,
      `import { isMainThread } from "node:worker_threads"
const command = ["list", "run"].find((name) => process.argv.slice(2).includes(name))
if (isMainThread && !process.send && command && /vitest/.test(process.argv[1] ?? "") && process.cwd() === ${JSON.stringify(web)}) {
  const late = ${JSON.stringify(LATE_START_MS)}[command]
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, late)
}\n`,
    )
    const { NODE_TEST_CONTEXT: _ignored, ...baseEnv } = process.env
    const nodeOptions = [baseEnv.NODE_OPTIONS, `--import=${pathToFileURL(preload).href}`].filter(Boolean).join(" ")
    const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", join(scripts, "web-stall-diagnostics-deadline.test.mjs")], {
      cwd: resolve(scripts, "../.."),
      encoding: "utf8",
      maxBuffer: 1 << 28,
      env: { ...baseEnv, NODE_OPTIONS: nodeOptions },
    })
    const output = `${result.stdout}\n${result.stderr}`
    assert.equal(result.status, 0, output)
    assert.match(output, /^# pass 1$/m)
    assert.match(output, /^# fail 0$/m)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})
