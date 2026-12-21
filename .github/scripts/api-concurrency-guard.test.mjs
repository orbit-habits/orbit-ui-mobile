import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const api = resolve(process.env.ORBIT_API ?? join(root, "..", "api"))
const guard = join(api, ".github/scripts/main-push-concurrency.test.mjs")
const missing = existsSync(guard) ? false : "the api checkout is not next to this one"

/** Copies the workflows and the real guard of the API to a scratch folder, lets `edit` change a workflow, and runs the guard there. */
function runGuard(edit = {}) {
  const scratch = mkdtempSync(join(tmpdir(), "api-concurrency-guard-"))
  try {
    mkdirSync(join(scratch, ".github/scripts"), { recursive: true })
    cpSync(join(api, ".github/workflows"), join(scratch, ".github/workflows"), { recursive: true })
    cpSync(guard, join(scratch, ".github/scripts/main-push-concurrency.test.mjs"))
    for (const [file, change] of Object.entries(edit)) {
      const path = join(scratch, ".github/workflows", file)
      writeFileSync(path, change(readFileSync(path, "utf8")))
    }
    const { NODE_TEST_CONTEXT, ...env } = process.env
    const result = spawnSync("node", ["--test", join(scratch, ".github/scripts/main-push-concurrency.test.mjs")], { encoding: "utf8", env })
    return { ok: result.status === 0, output: `${result.stdout}\n${result.stderr}` }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const withoutQueue = (text) => {
  assert.match(text, /\n  queue: max/)
  return text.replace(/\n  queue: max/, "")
}

test("the nine workflows of the API pass the concurrency guard", { skip: missing }, () => {
  const result = runGuard()
  assert.ok(result.ok, result.output)
})

test("a dispatch run and a scheduled run of production-plan.yml with no queue: max fail the guard and name both run kinds", { skip: missing }, () => {
  const result = runGuard({ "production-plan.yml": withoutQueue })
  assert.equal(result.ok, false)
  assert.match(result.output, /production-plan\.yml: workflow_dispatch and schedule share concurrency group "production-infrastructure-plan" without queue: max/)
})

test("release.yml with no queue: max fails the guard because it shares api-release-staging with two other files", { skip: missing }, () => {
  const result = runGuard({ "release.yml": withoutQueue })
  assert.equal(result.ok, false)
  assert.match(result.output, /release\.yml and staging-reseed\.yml share concurrency group "api-release-staging" without queue: max/)
})
