/**
 * What a worktree removal can take: the registered worktrees, from the one reader of `git worktree list --porcelain`,
 * and every repository or worktree with a `.git` entry under a directory; a bare repository is not found.
 * A removal deletes each path that a `.gitignore` ignores, with all it holds. Also the git arguments of a clean check,
 * the listing of each change that `git status` cannot show, and the trash that takes a removed worktree. The full walk, which
 * reads `node_modules`, runs only in the detached process that empties the trash, never in a sweep.
 */

import { spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { runBounded } from "./bounded-process.mjs"

/** A worktree with installed dependencies holds several hundred thousand files. */
const WALK_TIMEOUT_MS = 120_000

/**
 * `git status` arguments that turn off each setting that hides a change, whatever any config file says:
 * `status.showUntrackedFiles=no`, `core.excludesFile` or its default `$XDG_CONFIG_HOME/git/ignore` (an empty value names
 * no file and turns the default off), a `core.fsmonitor` that misses an edit, and `diff.ignoreSubmodules` or
 * `submodule.<name>.ignore`. No setting turns off an index flag or `info/exclude`: a clean check reads both below.
 */
export const CLEAN_STATUS_ARGUMENTS = ["-c", "core.excludesFile=", "-c", "core.fsmonitor=false", "status", "--porcelain", "--untracked-files=all",
  "--ignore-submodules=none"]

/**
 * `git ls-files` arguments that tag each tracked path and list each untracked path that no `.gitignore` of the tree
 * ignores. `--exclude-per-directory=.gitignore` without `--exclude-standard` reads no other exclude source: not
 * `core.excludesFile`, not its default and not `info/exclude`.
 */
export const HIDDEN_CHANGE_ARGUMENTS = ["ls-files", "-v", "--cached", "--others", "--exclude-per-directory=.gitignore"]

/**
 * The lines of a `HIDDEN_CHANGE_ARGUMENTS` listing whose change `git status` cannot show. With `-v`, git prints a
 * lowercase tag for an assume-unchanged path, which `core.ignoreStat` sets on each file git checks out or adds, and `S`
 * for a skip-worktree path; `git status` never compares either with the file. `?` is an untracked path that no
 * `.gitignore` ignores.
 */
export const hiddenChangesOf = (listing) => listing.split("\n").filter((line) => /^(?:[a-z]|S|\?) /.test(line))

/**
 * Renames a linked worktree into `trash`, so its removal does not wait for its files. Throws, and moves nothing, for a path
 * whose `.git` is not a link file (a primary checkout or a clone) and for a trash on another volume. The caller makes the
 * clean check immediately before, and prunes the registry after.
 */
export const moveToTrash = (trash, path) => {
  if (!lstatSync(join(path, ".git")).isFile()) throw new Error(`${path} is not a linked worktree`)
  mkdirSync(trash, { recursive: true })
  renameSync(path, join(trash, `${basename(path)}-${randomUUID()}`))
}

const deleting = new Set()

/** Holds a trash entry that the settle process kept, with a `<name>.reason` file beside it. */
const KEPT_DIRECTORY = ".kept"
const LIBRARY_DIRECTORY = dirname(fileURLToPath(import.meta.url))

const exists = (path) => { try { lstatSync(path); return true } catch { return false } }

/**
 * Settles one trash entry, in the detached process: the full walk of the entry reads `node_modules`, and it runs here so no
 * sweep waits for it. A `.git` entry below the entry, or a walk that fails, moves the entry to `.kept` in its trash and writes
 * the reason beside it: the entry is not deleted, and no later call walks or deletes it again. Any other entry is deleted.
 * An entry that is gone (another process settled it) needs nothing. Returns `"deleted"`, `"stays"` (the deletion failed), `"kept"` or `"gone"`.
 */
export const settleTrashEntry = (entry, { walk = findRepositories, remove = (path) => spawnSync("rm", ["-rf", "--", path]).status === 0 } = {}) => {
  if (!exists(entry)) return "gone"
  const found = walk(entry)
  const nested = found === null ? null : found.filter((directory) => resolve(directory) !== resolve(entry))
  if (nested !== null && nested.length === 0) return remove(entry) ? "deleted" : "stays"
  if (!exists(entry)) return "gone"
  const reason = nested === null ? "the repositories inside it are unreadable" : `it holds a repository or worktree: ${nested.join(", ")}`
  const kept = join(dirname(entry), KEPT_DIRECTORY)
  mkdirSync(kept, { recursive: true })
  const target = join(kept, basename(entry))
  renameSync(entry, target)
  writeFileSync(`${target}.reason`, `${reason}\n`)
  return "kept"
}

/** Calls `onKept(path, reason)` once for each entry that the settle process kept, and marks its reason file as reported. */
const reportKept = (trash, onKept) => {
  const kept = join(trash, KEPT_DIRECTORY)
  if (!existsSync(kept)) return
  for (const name of readdirSync(kept).filter((candidate) => candidate.endsWith(".reason"))) {
    const file = join(kept, name)
    try {
      onKept(join(kept, name.slice(0, -".reason".length)), readFileSync(file, "utf8").trim())
      renameSync(file, `${file.slice(0, -".reason".length)}.reported`)
    } catch { /* A reason that stays unreported is reported by the next call. */ }
  }
}

/**
 * Starts one detached process for the entries of `trash` that no process of this driver holds, and does not wait for it. The
 * process walks each entry with the full walk, then deletes it (`settleTrashEntry`). The child outlives the driver. A process
 * that fails or stops leaves its entries, and a later call starts it again. An entry that the process kept sits in `.kept`,
 * which no call reads again, and `onKept(path, reason)` runs once for it.
 */
export const emptyTrash = (trash, { start = spawn, onKept = () => {} } = {}) => {
  if (!existsSync(trash)) return
  reportKept(trash, onKept)
  const paths = readdirSync(trash).filter((name) => !name.startsWith(".")).map((name) => join(trash, name)).filter((path) => !deleting.has(path))
  if (paths.length === 0) return
  for (const path of paths) deleting.add(path)
  const release = () => { for (const path of paths) deleting.delete(path) }
  start(process.execPath, [join(LIBRARY_DIRECTORY, "settle-trash.mjs"), ...paths], { detached: true, stdio: "ignore" }).on("error", release).on("exit", release).unref()
}

/**
 * `{ path, branch, locked, prunable }` for each record of `git worktree list --porcelain`, the primary checkout first.
 * A record is one `worktree <path>` line and its attribute lines, and an empty line ends it: `HEAD <commit>`,
 * `branch refs/heads/<name>` or `detached`, `locked [<reason>]`, `prunable [<reason>]`. `branch` is the short name,
 * null for a detached HEAD or a bare repository.
 */
export const parseWorktreeList = (porcelain) => porcelain.split(/\r?\n(?:\r?\n)+/).filter((record) => record.trim() !== "").map((record) => {
  const fields = new Map(record.split(/\r?\n/).map((line) => {
    const separator = line.indexOf(" ")
    return separator === -1 ? [line, ""] : [line.slice(0, separator), line.slice(separator + 1)]
  }))
  return { path: fields.get("worktree"), branch: fields.get("branch")?.replace(/^refs\/heads\//, "") ?? null, locked: fields.has("locked"), prunable: fields.has("prunable") }
})

/**
 * The directory of each `.git` entry under `path`, the path itself included; null when the walk fails or runs out of time.
 * The walk reads each `node_modules` directory, unless `skipDependencies` is true: that walk is fast, and it cannot see a
 * repository inside a dependency folder. A bare repository has no `.git` entry, so it is not found. A symbolic link is
 * never followed, as neither `rm` nor `git worktree remove` follows one.
 */
export const findRepositories = (path, { skipDependencies = false } = {}) => {
  const result = spawnSync("find", [path, ...(skipDependencies ? ["-name", "node_modules", "-prune", "-o"] : []), "-name", ".git", "-print0", "-prune"], { encoding: "utf8", timeout: WALK_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 })
  return result.status === 0 ? result.stdout.split("\0").filter(Boolean).map((entry) => dirname(entry)) : null
}

const CLONE_TIMEOUT_MS = 10 * 60 * 1000
const INSTALL_TIMEOUT_MS = 15 * 60 * 1000

/** The directories that can hold a `node_modules`, relative to `root`: the root itself (an empty string) and each npm workspace that its `package.json` names. A pattern `<directory>/*` names each subdirectory. */
export const workspaceDirectories = (root) => {
  const declared = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).workspaces ?? []
  const patterns = Array.isArray(declared) ? declared : declared.packages ?? []
  const directories = [""]
  for (const pattern of patterns) {
    if (!pattern.endsWith("/*")) { directories.push(pattern); continue }
    const parent = pattern.slice(0, -2)
    if (!existsSync(join(root, parent))) continue
    for (const entry of readdirSync(join(root, parent), { withFileTypes: true })) if (entry.isDirectory()) directories.push(`${parent}/${entry.name}`)
  }
  return directories
}

const sameLock = (source, target) => {
  try { return readFileSync(join(source, "package-lock.json")).equals(readFileSync(join(target, "package-lock.json"))) } catch { return false }
}

/**
 * Gives a new worktree its dependencies before a worker starts. The worktree is a checkout of a branch, so it holds no `node_modules`.
 * When its `package-lock.json` equals the lock of `source` (the main checkout) and `source` has installed dependencies, each
 * `node_modules` of the root and of the workspaces is cloned with `cp -c -R` (APFS clonefile: copy-on-write, so the clone adds no
 * disk), and only macOS clones. Any other case runs `npm ci` once in `target`. A checkout with no lock file needs no install.
 * Never throws. Resolves `{ action, ms, directories, reason }`: `action` is `clone`, `install`, `failed` or `none`.
 */
export const installDependencies = async (source, target, { run = runBounded, platform = process.platform, now = () => Date.now() } = {}) => {
  const startedAt = now()
  const done = (action, directories = [], reason = null) => ({ action, ms: now() - startedAt, directories, reason })
  try {
    if (!existsSync(join(source, "package-lock.json")) || !existsSync(join(target, "package-lock.json"))) return done("none", [], "no lock file")
    let reason = null
    if (platform !== "darwin") reason = "this platform has no clonefile"
    else if (!existsSync(join(source, "node_modules"))) reason = "the main checkout has no node_modules"
    else if (!sameLock(source, target)) reason = "the lock file differs from the main checkout"
    if (reason === null) {
      const cloned = []
      for (const directory of workspaceDirectories(source)) {
        const from = join(source, directory, "node_modules")
        const to = join(target, directory, "node_modules")
        // A workspace that the new tree lacks, or a tree that already has dependencies, keeps what it has.
        if (!existsSync(from) || !existsSync(join(target, directory)) || existsSync(to)) continue
        const copied = await run("cp", ["-c", "-R", from, to], { timeoutMs: CLONE_TIMEOUT_MS })
        if (copied.status !== 0) {
          rmSync(to, { recursive: true, force: true })
          reason = `cp failed for ${directory || "the root"}: ${String(copied.stderr ?? "").trim()}`
          break
        }
        cloned.push(directory)
      }
      if (reason === null) return cloned.length > 0 ? done("clone", cloned) : done("none", [], "no node_modules to clone")
      for (const directory of cloned) rmSync(join(target, directory, "node_modules"), { recursive: true, force: true })
    }
    const installed = await run("npm", ["ci"], { cwd: target, timeoutMs: INSTALL_TIMEOUT_MS })
    return installed.status === 0 ? done("install", [""], reason) : done("failed", [], `npm ci exit ${installed.status}: ${String(installed.stderr ?? "").trim().split("\n").at(-1)}`)
  } catch (error) {
    return done("failed", [], error.message)
  }
}
