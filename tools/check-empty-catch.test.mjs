import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const repository = join(dirname(fileURLToPath(import.meta.url)), "..")
const check = join(repository, "tools", "check-empty-catch.mjs")
const scan = (root) => spawnSync(process.execPath, [check, "--root", root], { encoding: "utf8" })

test("this repository drops no error without a comment that says why", () => {
  const result = scan(repository)
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
})

test("the check fails on the instance of the class that Pullfrog named", () => {
  const root = mkdtempSync(join(tmpdir(), "empty-catch-"))
  try {
    execFileSync("git", ["init", "-q"], { cwd: root })
    mkdirSync(join(root, "tools", "lib"), { recursive: true })
    writeFileSync(join(root, "tools", "lib", "store-capture-devices.mjs"), `${"\n".repeat(7)}const attempt = (action) => {\n  try {\n    action()\n  } catch {}\n}\n`)
    execFileSync("git", ["add", "-A"], { cwd: root })
    const result = scan(root)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /^tools\/lib\/store-capture-devices\.mjs:11: an empty catch block drops an error/m)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
