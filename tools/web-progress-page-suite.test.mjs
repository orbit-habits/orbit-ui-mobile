import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const web = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "web")

// Ticket 3092: the test.yml job "Web chromium 7" went red on main. It runs this file with the CI command and keeps the failure output in the message.
test("the web Progress page tests pass in the chromium project", { timeout: 5 * 60 * 1000 }, () => {
  const run = spawnSync(join("..", "..", "node_modules", ".bin", "vitest"), ["run", "--project=chromium", "__tests__/pages/progress.test.tsx"], {
    cwd: web,
    encoding: "utf8",
    env: { ...process.env, CI: "true", NO_COLOR: "1", VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" },
  })
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`.slice(-4000))
})
