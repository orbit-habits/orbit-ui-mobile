import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { scriptTestsOf } from "./proof.mjs"

const ui = join(dirname(fileURLToPath(import.meta.url)), "..")
const ci = parse(readFileSync(join(ui, ".github", "workflows", "ci.yml"), "utf8")).jobs.check
const scriptTests = readdirSync(join(ui, ".github", "scripts")).filter((file) => file.endsWith(".test.mjs")).map((file) => `.github/scripts/${file}`)

const git = (cwd, ...args) => {
  const result = spawnSync("git", ["-c", "user.name=Orbit", "-c", "user.email=orbit@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" })
  assert.equal(result.status, 0, result.stderr)
}

const chromium = ci.steps.find((step) => step.uses === "./.github/actions/install-playwright-chromium")
const browser = ci.strategy.matrix.include.find((part) => chromium?.if === "matrix.chromium" && part.chromium && part.only.includes("github scripts"))

const write = (root, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  git(root, "add", ".")
}

/**
 * A pull request in a scratch repository: main holds this check.mjs and `base`, and the branch commits `change`.
 * The part of ci.yml that installs Chromium runs `node factory/check.mjs` there, as the check job does.
 */
function browserPart(base, change) {
  const scratch = mkdtempSync(join(tmpdir(), "github-scripts-ci-"))
  try {
    const root = join(scratch, "ui")
    mkdirSync(join(root, "factory"), { recursive: true })
    copyFileSync(join(ui, "factory", "check.mjs"), join(root, "factory", "check.mjs"))
    git(root, "init", "-q", "-b", "main")
    write(root, { "README.md": "main\n", ...base })
    git(root, "commit", "-q", "-m", "main")
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(root, "checkout", "-q", "-b", "fix/change")
    write(root, change)
    git(root, "commit", "-q", "-m", "change")
    const env = { ...process.env, ORBIT_API: join(scratch, "no-api") }
    delete env.NODE_TEST_CONTEXT
    const result = spawnSync("node", ["factory/check.mjs", "--only", browser.only], { cwd: root, env, encoding: "utf8" })
    return { ok: result.status === 0, output: result.stdout + result.stderr }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const BROKEN = { ".github/scripts/web-stall-diagnostics-deadline.test.mjs": 'import test from "node:test"\ntest("the deadline holds", () => { throw new Error("the deadline broke") })\n' }

test("the proof accepts the tests of .github/scripts/ as flows", () => {
  assert.ok(scriptTests.length > 0)
  assert.deepEqual(scriptTestsOf(scriptTests), scriptTests)
})

test("a pull request that breaks a test of .github/scripts/ fails the check part that installs Chromium", () => {
  assert.ok(browser, "one check part installs Chromium")
  const result = browserPart({}, BROKEN)
  assert.equal(result.ok, false, result.output)
  assert.match(result.output, /the deadline broke/)
})

test("a pull request that changes the Vitest harness that a test of .github/scripts/ runs gets that test", () => {
  const result = browserPart(BROKEN, { "apps/web/vitest/stall-diagnostics.ts": "export {}\n" })
  assert.equal(result.ok, false, result.output)
  assert.match(result.output, /the deadline broke/)
})

test("a pull request that changes no input of .github/scripts/ skips those tests", () => {
  const result = browserPart(BROKEN, { "README.md": "changed\n" })
  assert.equal(result.ok, true, result.output)
})
