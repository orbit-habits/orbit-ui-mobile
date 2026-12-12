#!/usr/bin/env node
/**
 * Runs the Vitest files that a pull request adds or changes against the source of its merge base, in a temporary worktree.
 * usage: red-check.mjs <repository> <base sha> <head sha> [<worktree of the pull request>]
 * Prints one JSON line (`redOutcome`) and exits 0. Exits 2 with the reason on stderr when git or Vitest gave no answer.
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { runBounded } from "./lib/bounded-process.mjs"
import { workerEnvironment } from "./lib/config.mjs"
import { workspaceDirectories } from "./lib/git-worktrees.mjs"
import { RED_CLEANUP_MS, RED_DEADLINE_MS, isTestPath, redOutcome } from "./lib/red-check.mjs"

const WORKSPACE = /^(apps\/[^/]+|packages\/[^/]+)\//
const VITEST_FILE = /\.test\.[cm]?[jt]sx?$/
const CACHE_ENTRIES = new Set([".vite", ".vitest", ".cache"])
const REPORTER = fileURLToPath(new URL("./lib/red-check.mjs", import.meta.url))
/** One deadline for every git and Vitest call, so the runner's own kill reaches each child group and the cleanup runs before the driver's kill. */
const deadline = Date.now() + (Number(process.env.RED_CHECK_DEADLINE_MS) || RED_DEADLINE_MS)

const git = async (cwd, args, timeoutMs = deadline - Date.now()) => {
  const run = await runBounded("git", args, { cwd, timeoutMs })
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${run.stderr.trim() || run.error?.message || "timeout"}`)
  return run.stdout
}

/** Links each entry of `from` into `to`. A symlink keeps its own target text, so a workspace link (`@orbit/shared`) resolves inside the new tree. */
const linkModules = (from, to) => {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    const source = join(from, name)
    if (CACHE_ENTRIES.has(name)) continue
    if (lstatSync(source).isSymbolicLink()) symlinkSync(readlinkSync(source), join(to, name))
    else if (name.startsWith("@")) linkModules(source, join(to, name))
    else symlinkSync(source, join(to, name))
  }
}

const sameLock = (source, target) => {
  try { return readFileSync(join(source, "package-lock.json")).equals(readFileSync(join(target, "package-lock.json"))) } catch { return false }
}

/** The checkout whose `node_modules` hold the packages of the merge base: the pull request worktree, else the main checkout. */
const modulesSource = (repository, worktree, tree) => {
  const source = [worktree, repository].find((path) => path && existsSync(join(path, "node_modules")) && sameLock(path, tree))
  if (!source) throw new Error(`no node_modules for the package-lock.json of the merge base in ${[worktree, repository].filter(Boolean).join(" or ")}`)
  return source
}

const check = async (repository, base, head, worktree, temporary) => {
  const mergeBase = (await git(repository, ["merge-base", base, head])).trim()
  const changed = (await git(repository, ["diff", "--name-only", "--no-renames", "--diff-filter=AM", "-z", mergeBase, head])).split("\0").filter(isTestPath)
  const tests = changed.filter((path) => VITEST_FILE.test(path))
  if (tests.length === 0) return redOutcome({ testResults: [] })
  const tree = join(temporary, "tree")
  await git(repository, ["worktree", "add", "--detach", tree, mergeBase])
  await git(tree, ["--literal-pathspecs", "checkout", head, "--", ...changed])
  const source = modulesSource(repository, worktree, tree)
  for (const directory of workspaceDirectories(tree)) {
    if (existsSync(join(source, directory, "node_modules"))) linkModules(join(source, directory, "node_modules"), join(tree, directory, "node_modules"))
  }
  const results = []
  for (const workspace of new Set(tests.map((path) => WORKSPACE.exec(path)[1]))) {
    const output = join(temporary, `report-${results.length}.json`)
    const files = tests.filter((path) => path.startsWith(`${workspace}/`)).map((path) => path.slice(workspace.length + 1))
    const run = await runBounded(join(tree, "node_modules", ".bin", "vitest"), ["run", "--reporter=json", `--reporter=${REPORTER}`, `--outputFile=${output}`, ...files], { cwd: join(tree, workspace), env: { ...workerEnvironment(process.env), CI: "1" }, timeoutMs: deadline - Date.now() })
    if (run.timedOut || run.error || !existsSync(output)) throw new Error(`vitest in ${workspace} ${run.timedOut ? "timed out" : `gave no report (exit ${run.status}): ${run.stderr.slice(-400)}`}`)
    results.push(...JSON.parse(readFileSync(output, "utf8")).testResults)
  }
  return redOutcome({ testResults: results })
}

const [repository, base, head, worktree] = process.argv.slice(2)
const temporary = mkdtempSync(join(tmpdir(), "red-check-"))
try {
  console.log(JSON.stringify(await check(repository, base, head, worktree, temporary)))
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
} finally {
  await git(repository, ["worktree", "remove", "--force", join(temporary, "tree")], RED_CLEANUP_MS).catch(() => { /* No tree exists when the check failed before it added one. The next two lines remove what is left. */ })
  rmSync(temporary, { recursive: true, force: true })
  await git(repository, ["worktree", "prune"], RED_CLEANUP_MS).catch(() => { /* A failed prune leaves only a stale entry that git gc removes later. It must not replace the result of the check. */ })
}
