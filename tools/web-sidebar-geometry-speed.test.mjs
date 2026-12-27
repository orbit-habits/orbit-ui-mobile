import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const web = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "web")
const FILE = "__tests__/components/shell/sidebar-brand-account-expanded-geometry.test.tsx"
const CASE_TIMEOUT_MS = 15_000

/* WHY: ticket 3141. Each case of this file walked 11 sidebar controls in three states and spent 10.5 to 12.5 s of its 15 s limit, so a busy
   computer timed out a different set of cases on each run. A case that uses at most half of the limit still passes on a computer twice as slow. */
test("each sidebar brand and account geometry case passes within half of its time limit", { timeout: 10 * 60 * 1000 }, () => {
  const folder = mkdtempSync(join(tmpdir(), "orbit-sidebar-geometry-"))
  try {
    const report = join(folder, "report.json")
    const run = spawnSync(join("..", "..", "node_modules", ".bin", "vitest"), ["run", "--project=chromium", FILE, "--reporter=json", `--outputFile=${report}`], {
      cwd: web,
      encoding: "utf8",
      env: { ...process.env, NO_COLOR: "1", VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" },
    })
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`.slice(-4000))
    const cases = JSON.parse(readFileSync(report, "utf8")).testResults.flatMap(({ assertionResults }) => assertionResults)
    assert.equal(cases.length, 19)
    const slow = cases.filter(({ duration }) => duration > CASE_TIMEOUT_MS / 2).map(({ title, duration }) => `${Math.round(duration)} ms: ${title}`)
    assert.deepEqual(slow, [], `cases over ${CASE_TIMEOUT_MS / 2} ms`)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
