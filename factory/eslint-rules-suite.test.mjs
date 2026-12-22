import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

// Ticket 3065: the test.yml step "turbo run test --filter=@orbit/eslint-rules" went red on main.
// This runs that package's real test command and keeps the failure output in the message.
test("the @orbit/eslint-rules test command passes", { timeout: 5 * 60 * 1000 }, () => {
  const run = spawnSync("npm", ["run", "test", "-w", "@orbit/eslint-rules"], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, CI: "true", VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" },
  })
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`.slice(-4000))
})
