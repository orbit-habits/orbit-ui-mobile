#!/usr/bin/env node
/**
 * Runs the Vitest files that a pull request adds or changes against the source of its merge base, in a temporary worktree.
 * usage: red-check.mjs <repository> <base sha> <head sha> [<worktree>]
 * Prints one JSON line (`redOutcome`) and exits 0. Exits 2 with the reason on stderr when git or Vitest gave no answer.
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { runBounded } from "./lib/bounded-process.mjs"
import { workspaceDirectories } from "./lib/git-worktrees.mjs"
import { RED_CLEANUP_MS, RED_DEADLINE_MS, isTestPath, redOutcome } from "./lib/red-check.mjs"

const WORKSPACE = /^(apps\/[^/]+|packages\/[^/]+)\//
const REPORTER = fileURLToPath(new URL("./lib/red-check.mjs", import.meta.url))
/** One deadline for every git and Vitest call, so the runner's own kill reaches each child group and the cleanup runs before the driver's kill. */
const deadline = Date.now() + (Number(process.env.RED_CHECK_DEADLINE_MS) || RED_DEADLINE_MS)

const git = async (cwd, args, timeoutMs = deadline - Date.now()) => {
  const run = await runBounded("git", args, { cwd, timeoutMs })
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${run.stderr.trim() || run.error?.message}`)
  return run.stdout
}

/** Links each entry of `from` into `to`. A symlink keeps its own target text, so a workspace link (`@orbit/shared`) resolves inside the new tree. */
const linkModules = (from, to) => {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    const source = join(from, name)
    if (lstatSync(source).isSymbolicLink()) symlinkSync(readlinkSync(source), join(to, name))
    else if (name.startsWith("@")) linkModules(source, join(to, name))
    else symlinkSync(source, join(to, name))
  }
}

const sameLock = (source, target) => {
  try { return readFileSync(join(source, "package-lock.json")).equals(readFileSync(join(target, "package-lock.json"))) } catch { return false }
}

const pickModulesSource = (repository, worktree, tree) => {
  if (worktree && (!existsSync(join(tree, "package-lock.json")) || sameLock(worktree, tree))) return worktree
  if (sameLock(repository, tree)) return repository
  throw new Error(`package-lock.json of ${worktree ? "the branch worktree and " : ""}the main checkout differs from the merge base`)
}

const check = async (repository, base, head, worktree, temporary) => {
  const mergeBase = (await git(repository, ["merge-base", base, head])).trim()
  const added = (await git(repository, ["diff", "--name-only", "--no-renames", "--diff-filter=AM", "-z", mergeBase, head])).split("\0").filter(isTestPath)
  const tests = added.filter((path) => /\.test\.[cm]?[jt]sx?$/.test(path))
  if (tests.length === 0) return redOutcome({ testResults: [] })
  const tree = join(temporary, "tree")
  await git(repository, ["worktree", "add", "--detach", tree, mergeBase])
  await git(tree, ["checkout", head, "--", ...added])
  const source = pickModulesSource(repository, worktree, tree)
  if (!existsSync(join(source, "node_modules"))) throw new Error(`${source} has no node_modules`)
  for (const directory of workspaceDirectories(tree)) {
    if (existsSync(join(source, directory, "node_modules"))) linkModules(join(source, directory, "node_modules"), join(tree, directory, "node_modules"))
  }
  const results = []
  for (const workspace of new Set(tests.map((path) => WORKSPACE.exec(path)[1]))) {
    const output = join(temporary, `${results.length}.json`)
    const files = tests.filter((path) => path.startsWith(`${workspace}/`)).map((path) => path.slice(workspace.length + 1))
    const run = await runBounded(join(tree, "node_modules", ".bin", "vitest"), ["run", "--reporter=json", `--reporter=${REPORTER}`, `--outputFile=${output}`, ...files], { cwd: join(tree, workspace), env: { ...process.env, CI: "1" }, timeoutMs: deadline - Date.now() })
    if (run.timedOut || run.error || !existsSync(output)) throw new Error(`vitest in ${workspace} ${run.timedOut ? "timed out" : `gave no report: ${run.stderr.slice(-400)}`}`)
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
  await git(repository, ["worktree", "remove", "--force", join(temporary, "tree")], RED_CLEANUP_MS).catch(() => {})
  rmSync(temporary, { recursive: true, force: true })
  await git(repository, ["worktree", "prune"], RED_CLEANUP_MS).catch(() => {})
}
