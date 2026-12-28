import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

const factory = dirname(fileURLToPath(import.meta.url))
// The global git settings of the machine (hooks, signing) stay out of the copies.
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "f", GIT_AUTHOR_EMAIL: "f@x", GIT_COMMITTER_NAME: "f", GIT_COMMITTER_EMAIL: "f@x" }
delete env.ORBIT_PROOF_WORKS
const folders = []
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })))

const git = (cwd, ...args) => {
  const result = spawnSync("git", args, { cwd, env, encoding: "utf8" })
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`)
  return result.stdout
}

/** A run folder with a `ui` checkout that holds this factory and a `api` checkout, each on a ticket branch with one committed change. */
function runFolder() {
  // The real path, because proof.mjs runs its main part only when its path matches its own module path, and the temporary folder of macOS is a link.
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "proof-dirty-")))
  folders.push(folder)
  for (const name of ["ui", "api"]) {
    const cwd = join(folder, name)
    mkdirSync(cwd)
    git(cwd, "init", "-q", "-b", "main")
    if (name === "ui") cpSync(factory, join(cwd, "factory"), { recursive: true })
    writeFileSync(join(cwd, "notes.md"), "old\n")
    git(cwd, "add", "-A")
    git(cwd, "commit", "-q", "-m", "base")
    git(cwd, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(cwd, "switch", "-q", "-c", "feature/ticket-1")
  }
  const ui = join(folder, "ui")
  writeFileSync(join(ui, "factory", "guard.test.mjs"), 'import { test } from "node:test"\ntest("guard", () => {})\n')
  git(ui, "add", "-A")
  git(ui, "commit", "-q", "-m", "the flow of the ticket")
  return folder
}

const proof = (folder, extra = {}) =>
  spawnSync("node", [join(folder, "ui", "factory", "proof.mjs")], { cwd: folder, env: { ...env, ORBIT_API: join(folder, "api"), ...extra }, encoding: "utf8", timeout: 600_000 })

test("the proof refuses a tree with staged, unstaged and new files, and keeps each of them", () => {
  const folder = runFolder()
  const ui = join(folder, "ui")
  writeFileSync(join(ui, "notes.md"), "staged edit\n")
  writeFileSync(join(ui, "staged.md"), "a staged new file\n")
  git(ui, "add", "-A")
  writeFileSync(join(ui, "notes.md"), "unstaged edit\n")
  writeFileSync(join(ui, "untracked.md"), "a new file\n")
  const before = git(ui, "status", "--porcelain")

  const result = proof(folder)
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stdout, /not committed/)
  assert.doesNotMatch(result.stdout, /flows prove the change|passes on the old code/)
  assert.equal(readFileSync(join(ui, "notes.md"), "utf8"), "unstaged edit\n")
  assert.equal(git(ui, "show", ":notes.md"), "staged edit\n")
  assert.equal(readFileSync(join(ui, "staged.md"), "utf8"), "a staged new file\n")
  assert.equal(readFileSync(join(ui, "untracked.md"), "utf8"), "a new file\n")
  assert.equal(git(ui, "status", "--porcelain"), before)
  assert.equal(git(ui, "branch", "--show-current").trim(), "feature/ticket-1")
  assert.equal(existsSync(join(folder, "old-code.json")), false)
})

test("the proof refuses an uncommitted change in the API checkout too", () => {
  const folder = runFolder()
  const api = join(folder, "api")
  writeFileSync(join(api, "notes.md"), "api edit\n")
  git(api, "add", "-A")

  const result = proof(folder)

  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stdout, /api.*not committed/)
  assert.equal(git(api, "show", ":notes.md"), "api edit\n")
})

test("the proof refuses an already-works close on a dirty tree, and runs it on a clean tree", () => {
  const folder = runFolder()
  const ui = join(folder, "ui")
  writeFileSync(join(ui, "untracked.md"), "a new file\n")

  const dirty = proof(folder, { ORBIT_PROOF_WORKS: "1" })
  assert.notEqual(dirty.status, 0, dirty.stdout)
  assert.match(dirty.stdout, /not committed/)
  assert.equal(readFileSync(join(ui, "untracked.md"), "utf8"), "a new file\n")

  git(ui, "add", "-A")
  git(ui, "commit", "-q", "-m", "the rest")
  const clean = proof(folder, { ORBIT_PROOF_WORKS: "1" })
  assert.equal(clean.status, 0, `${clean.stdout}\n${clean.stderr}`)
  assert.match(clean.stdout, /already works/)
})
