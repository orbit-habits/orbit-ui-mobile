import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { context, stop } from "./app.mjs"

// Ticket 3079: on a loaded machine the local Sentry took more than 30 s to answer, `up` stopped with
// "The local Sentry did not start in 30 s." and left the API half started. The real `fake-sentry.mjs` runs here, and a
// preload holds its start as a loaded machine does, or ends it at its start.
const here = dirname(fileURLToPath(import.meta.url))
const ui = join(here, "..")
const target = context()
const { ports } = target

const missing = !existsSync(join(target.api, "src", "Orbit.Api"))
  ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error || spawnSync("docker", ["--version"]).error
    ? "dotnet or docker is not installed, so the API cannot start"
    : false

const folder = mkdtempSync(join(tmpdir(), "orbit-slow-sentry-"))
const preload = join(folder, "slow-start.mjs")
writeFileSync(
  preload,
  `if (process.argv[1]?.endsWith("fake-sentry.mjs")) {
  const seconds = Number(process.env.ORBIT_TEST_SENTRY_START)
  if (seconds < 0) process.exit(1)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000)
}
`,
)

/** `up web` where the local Sentry answers after `seconds`, or ends at its start when `seconds` is negative. */
const up = (seconds) =>
  spawnSync("node", [join(here, "app.mjs"), "up", "web"], {
    cwd: ui,
    encoding: "utf8",
    env: {
      ...process.env,
      ORBIT_TEST_SENTRY_START: String(seconds),
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${pathToFileURL(preload)}`.trim(),
    },
  })

const answers = async (url) => (await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null))?.ok === true

after(() => {
  rmSync(folder, { recursive: true, force: true })
  if (missing) return
  // Leaves a working app for the next flow, also when the test failed.
  stop(target, "sentry")
  spawnSync("node", [join(here, "app.mjs"), "up", "web"], { cwd: ui, encoding: "utf8" })
})

test("up waits for a local Sentry that needs more than 30 s to start", { skip: missing, timeout: 900_000 }, async () => {
  stop(target, "sentry")
  const result = up(45)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(await answers(`http://localhost:${ports.sentry}/transactions`), true, "the local Sentry answers after up")
  assert.equal(await answers(`http://localhost:${ports.api}/health`), true, "the API answers after up")
})

test("up that stops on the local Sentry first finishes the API that it was building", { skip: missing, timeout: 900_000 }, async () => {
  stop(target, "api")
  stop(target, "sentry")
  const result = up(-1)
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /The local Sentry stopped at its start/)
  assert.equal(await answers(`http://localhost:${ports.api}/health`), true, `the API answers after the failed up:\n${result.stderr}`)
})
