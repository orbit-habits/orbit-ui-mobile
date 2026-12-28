import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const bin = (name) => join(root, "node_modules", ".bin", name)
const environment = { ...process.env, CI: "true", NO_COLOR: "1", API_BASE: "http://127.0.0.1:5099", NEXT_PUBLIC_EVENT_API_BASE: "http://127.0.0.1:5099" }
const tail = (run) => `${run.stdout}\n${run.stderr}`.slice(-4000)

async function healthy(url) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(url)).ok) return } catch { /* the mock API is still starting */ }
    await new Promise((done) => setTimeout(done, 1000))
  }
  throw new Error(`${url} never answered`)
}

/* WHY: the step "The speed budget of Today" of test.yml failed on main because the median script of Today was 948549 bytes, over its budget of
   820000. This runs the steps of CI: the hermetic build, the mock API and the real Lighthouse gate. It reads the script line only, because
   the blocking time of a shared computer depends on its load. Parts that only a later action needs stay out of the scripts of Today, so the
   budget keeps its room. https://github.com/GoogleChrome/lighthouse/blob/main/docs/performance-budgets.md */
/** A text that only one later part of the app holds, so a script that holds it carries that part. */
const LATER_PARTS = {
  "the rows of the Profile menu": "profile-settings-groups",
  "the drill of a parent habit": "data-habit-drill-header",
  "the title bar of the desktop app": "data-desktop-window-bar-content",
  // WHY: the id prefix of the screen reader text of @dnd-kit/core. The empty Today and its dial show no row to drag. https://github.com/orbit-habits/orbit-tickets/issues/3230
  "the drag engine of the habit list": "DndDescribedBy",
}

/** The built files of every script that Lighthouse saw Today download, its prefetches included. */
function scriptsOfToday() {
  const reports = join(root, ".lighthouseci")
  const files = new Set()
  for (const name of readdirSync(reports).filter((file) => /^lhr-.*\.json$/.test(file))) {
    const report = JSON.parse(readFileSync(join(reports, name), "utf8"))
    for (const { url, resourceType, transferSize } of report.audits["network-requests"].details.items) {
      if (resourceType === "Script" && transferSize > 0 && url.includes("/_next/static/")) files.add(join(root, "apps/web/.next", decodeURIComponent(new URL(url).pathname.replace(/^\/_next/, ""))))
    }
  }
  assert.ok(files.size > 0, "Lighthouse saw no script of Today")
  return [...files]
}

const inGitHubActions = process.env.GITHUB_ACTIONS === "true"
const sameStepInCi = "the step \"The speed budget of Today\" of test.yml runs this gate on the build of its own job"

test("the script of Today stays within its budget, without the parts of later actions", { timeout: 110 * 60 * 1000, skip: inGitHubActions && sameStepInCi }, async () => {
  const build = spawnSync("npm", ["run", "build:hermetic", "-w", "apps/web"], { cwd: root, encoding: "utf8", env: environment })
  assert.equal(build.status, 0, `the hermetic build fails:\n${tail(build)}`)
  const api = spawn(bin("tsx"), ["apps/web/test-support/hermetic/mock-api/server.ts"], { cwd: root, env: environment, stdio: "ignore" })
  try {
    await healthy("http://127.0.0.1:5099/health")
    const gate = spawnSync(process.execPath, ["apps/web/perf/run-lighthouse.mjs"], { cwd: root, encoding: "utf8", env: environment, maxBuffer: 64 * 1024 * 1024 })
    const script = /resource-summary:script:size median: (\d+(?:\.\d+)?); budget: (\d+)/.exec(gate.stdout)
    assert.ok(script, `the gate printed no script size:\n${tail(gate)}`)
    const [, median, budget] = script.map(Number)
    assert.ok(median <= budget, `the median script of Today is ${median} bytes, over its budget of ${budget}`)
    const downloaded = scriptsOfToday()
    for (const [part, marker] of Object.entries(LATER_PARTS)) {
      assert.deepEqual(downloaded.filter((file) => readFileSync(file, "utf8").includes(marker)), [], `Today downloads ${part} before a person asks for it`)
    }
  } finally {
    api.kill()
  }
})
